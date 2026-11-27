import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod/v4";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { members, user } from "@/lib/db/schema";
import { listLocations } from "@/lib/es";
import { ADMIN_GRANTABLE, MODULES, type Module, resolveAccess, ROLES } from "@/lib/permissions";
import { accessOf, moduleProcedure, protectedProcedure, router, type TRPCContext } from "../init";

const roleSchema = z.enum(ROLES);
const assignableRole = z.enum(["admin", "finance", "operations", "cashier"]);
const moduleSchema = z.enum(MODULES);

const memberSchema = z.object({
	userId: z.string(),
	name: z.string(),
	email: z.string(),
	role: roleSchema,
	modules: z.array(moduleSchema),
	locationIds: z.array(z.number()).nullable(),
	active: z.boolean(),
});

function parse<T>(t: string | null): T | null {
	try {
		return t ? (JSON.parse(t) as T) : null;
	} catch {
		return null;
	}
}

async function listMembers() {
	const rows = await db
		.select({
			userId: members.user_id,
			name: user.name,
			email: user.email,
			role: members.role,
			modules: members.modules,
			locationIds: members.location_ids,
			legacyLocation: members.location_id,
			active: members.active,
		})
		.from(members)
		.innerJoin(user, eq(user.id, members.user_id));
	return rows.map((r) => {
		const access = resolveAccess(
			r.role,
			parse<Module[]>(r.modules),
			parse<number[]>(r.locationIds) ?? (r.legacyLocation !== null ? [r.legacyLocation] : null),
		);
		return { userId: r.userId, name: r.name, email: r.email, ...access, active: r.active === 1 };
	});
}

/** Only the owner may create or change admins; others with "users" manage the remaining roles. */
function assertMayAssign(ctx: TRPCContext, role: string) {
	if (role === "admin" && accessOf(ctx).role !== "owner") {
		throw new TRPCError({ code: "FORBIDDEN", message: "Only the owner can add or change admins." });
	}
}

/** Validates access for a role and returns the values to store. */
async function accessFor(
	ctx: TRPCContext,
	role: z.infer<typeof assignableRole>,
	modules: Module[] | undefined,
	locationIds: number[] | null | undefined,
) {
	const locations = await listLocations(ctx.user!.id);
	const known = new Set(locations.map((l) => l.id));
	const ids = locationIds === undefined ? null : locationIds;
	if (ids) for (const id of ids) if (!known.has(id)) throw new TRPCError({ code: "BAD_REQUEST", message: `Unknown location ${id}` });
	if (role === "cashier") {
		const shop = locations.find((l) => l.id === ids?.[0]);
		if (!ids || ids.length !== 1 || shop?.kind !== "shop") {
			throw new TRPCError({ code: "BAD_REQUEST", message: "A cashier must be assigned to exactly one shop." });
		}
	}
	const granted = role === "admin" ? (modules ?? []).filter((m) => ADMIN_GRANTABLE.includes(m)) : null;
	return {
		modules: granted ? JSON.stringify(granted) : null,
		location_ids: ids === null ? null : JSON.stringify(ids),
	};
}

export const staffRouter = router({
	/** The signed-in person and what they may do. */
	me: protectedProcedure
		.meta({ openapi: { method: "GET", path: "/me", tags: ["Staff"], summary: "Who is signed in and their access" } })
		.input(z.void())
		.output(
			z.object({
				id: z.string(),
				name: z.string(),
				email: z.string(),
				role: roleSchema,
				modules: z.array(moduleSchema),
				locationIds: z.array(z.number()).nullable(),
			}),
		)
		.query(({ ctx }) => {
			const a = ctx.actor;
			if (!a) return { ...ctx.user, role: "owner" as const, modules: [...MODULES], locationIds: null };
			return { id: a.id, name: a.name, email: a.email, role: a.role, modules: a.modules as Module[], locationIds: a.locationIds };
		}),

	list: moduleProcedure("users")
		.meta({ openapi: { method: "GET", path: "/staff", tags: ["Staff"], summary: "List logins and their access" } })
		.input(z.void())
		.output(z.array(memberSchema))
		.query(() => listMembers()),

	/** Creates a login (sign-up is closed to the public). */
	create: moduleProcedure("users")
		.meta({ openapi: { method: "POST", path: "/staff", tags: ["Staff"], summary: "Create a login" } })
		.input(
			z.object({
				name: z.string().trim().min(1),
				email: z.email().transform((e) => e.toLowerCase()),
				password: z.string().min(8),
				role: assignableRole,
				/** Admins only: the modules granted. */
				modules: z.array(moduleSchema).optional(),
				/** null = all locations (not allowed for cashiers). */
				locationIds: z.array(z.number()).nullable(),
			}),
		)
		.output(memberSchema)
		.mutation(async ({ ctx, input }) => {
			assertMayAssign(ctx, input.role);
			const stored = await accessFor(ctx, input.role, input.modules, input.locationIds);
			const authCtx = await auth.$context;
			if (await authCtx.internalAdapter.findUserByEmail(input.email)) {
				throw new TRPCError({ code: "CONFLICT", message: "An account with this email already exists." });
			}
			const created = await authCtx.internalAdapter.createUser(
				{ email: input.email, name: input.name, emailVerified: false },
				{ method: "admin" },
			);
			await authCtx.internalAdapter.linkAccount({
				userId: created.id,
				providerId: "credential",
				accountId: created.id,
				password: await authCtx.password.hash(input.password),
			});
			await db.insert(members).values({ user_id: created.id, role: input.role, ...stored });
			const access = resolveAccess(input.role, parse<Module[]>(stored.modules), parse<number[]>(stored.location_ids));
			return { userId: created.id, name: created.name, email: created.email, ...access, active: true };
		}),

	update: moduleProcedure("users")
		.meta({ openapi: { method: "PATCH", path: "/staff/{userId}", tags: ["Staff"], summary: "Change a login's role, modules, locations or access" } })
		.input(
			z.object({
				userId: z.string(),
				role: assignableRole,
				modules: z.array(moduleSchema).optional(),
				locationIds: z.array(z.number()).nullable(),
				active: z.boolean(),
			}),
		)
		.output(z.object({ success: z.boolean() }))
		.mutation(async ({ ctx, input }) => {
			if (input.userId === ctx.actor?.id) {
				throw new TRPCError({ code: "BAD_REQUEST", message: "You cannot change your own access." });
			}
			const [target] = await db.select().from(members).where(eq(members.user_id, input.userId)).limit(1);
			if (!target) throw new TRPCError({ code: "NOT_FOUND" });
			if (target.role === "owner") throw new TRPCError({ code: "BAD_REQUEST", message: "The owner's access cannot be changed." });
			assertMayAssign(ctx, target.role);
			assertMayAssign(ctx, input.role);
			const stored = await accessFor(ctx, input.role, input.modules, input.locationIds);
			await db
				.update(members)
				.set({ role: input.role, ...stored, location_id: null, active: input.active ? 1 : 0 })
				.where(eq(members.user_id, input.userId));
			return { success: true };
		}),
});
