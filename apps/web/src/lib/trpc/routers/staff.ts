import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod/v4";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { members, user } from "@/lib/db/schema";
import { ownerProcedure, protectedProcedure, router } from "../init";

const roleSchema = z.enum(["owner", "manager", "staff"]);

const memberSchema = z.object({
	userId: z.string(),
	name: z.string(),
	email: z.string(),
	role: roleSchema,
	locationId: z.number().nullable(),
	active: z.boolean(),
});

async function listMembers() {
	const rows = await db
		.select({
			userId: members.user_id,
			name: user.name,
			email: user.email,
			role: members.role,
			locationId: members.location_id,
			active: members.active,
		})
		.from(members)
		.innerJoin(user, eq(user.id, members.user_id));
	return rows.map((r) => ({
		...r,
		role: r.role as z.infer<typeof roleSchema>,
		active: r.active === 1,
	}));
}

export const staffRouter = router({
	/** The signed-in person: name, role and home location. */
	me: protectedProcedure
		.meta({ openapi: { method: "GET", path: "/me", tags: ["Staff"], summary: "Who is signed in" } })
		.input(z.void())
		.output(
			z.object({
				id: z.string(),
				name: z.string(),
				email: z.string(),
				role: roleSchema,
				locationId: z.number().nullable(),
			}),
		)
		.query(({ ctx }) => {
			const a = ctx.actor;
			if (!a) return { ...ctx.user, role: "owner" as const, locationId: null };
			return { id: a.id, name: a.name, email: a.email, role: a.role, locationId: a.locationId };
		}),

	list: ownerProcedure
		.meta({ openapi: { method: "GET", path: "/staff", tags: ["Staff"], summary: "List staff accounts" } })
		.input(z.void())
		.output(z.array(memberSchema))
		.query(() => listMembers()),

	/** Creates a login for a staff member (sign-up is closed to the public). */
	create: ownerProcedure
		.meta({ openapi: { method: "POST", path: "/staff", tags: ["Staff"], summary: "Create a staff login" } })
		.input(
			z.object({
				name: z.string().trim().min(1),
				email: z.email().transform((e) => e.toLowerCase()),
				password: z.string().min(8),
				role: z.enum(["manager", "staff"]),
				locationId: z.number().nullable(),
			}),
		)
		.output(memberSchema)
		.mutation(async ({ input }) => {
			const authCtx = await auth.$context;
			const existing = await authCtx.internalAdapter.findUserByEmail(input.email);
			if (existing) throw new TRPCError({ code: "CONFLICT", message: "An account with this email already exists." });
			const created = await authCtx.internalAdapter.createUser({
				email: input.email,
				name: input.name,
				emailVerified: false,
			}, { method: "admin" });
			await authCtx.internalAdapter.linkAccount({
				userId: created.id,
				providerId: "credential",
				accountId: created.id,
				password: await authCtx.password.hash(input.password),
			});
			await db.insert(members).values({
				user_id: created.id,
				role: input.role,
				location_id: input.locationId,
			});
			return {
				userId: created.id,
				name: created.name,
				email: created.email,
				role: input.role,
				locationId: input.locationId,
				active: true,
			};
		}),

	update: ownerProcedure
		.meta({ openapi: { method: "PATCH", path: "/staff/{userId}", tags: ["Staff"], summary: "Change a staff member's role, location or access" } })
		.input(
			z.object({
				userId: z.string(),
				role: z.enum(["manager", "staff"]).optional(),
				locationId: z.number().nullable().optional(),
				active: z.boolean().optional(),
			}),
		)
		.output(z.object({ success: z.boolean() }))
		.mutation(async ({ ctx, input }) => {
			if (input.userId === (ctx.actor?.id ?? ctx.user.id)) {
				throw new TRPCError({ code: "BAD_REQUEST", message: "You cannot change your own owner account." });
			}
			const [target] = await db.select().from(members).where(eq(members.user_id, input.userId)).limit(1);
			if (!target) throw new TRPCError({ code: "NOT_FOUND" });
			if (target.role === "owner") throw new TRPCError({ code: "BAD_REQUEST", message: "The owner account cannot be changed here." });
			await db
				.update(members)
				.set({
					...(input.role !== undefined ? { role: input.role } : {}),
					...(input.locationId !== undefined ? { location_id: input.locationId } : {}),
					...(input.active !== undefined ? { active: input.active ? 1 : 0 } : {}),
				})
				.where(eq(members.user_id, input.userId));
			return { success: true };
		}),
});
