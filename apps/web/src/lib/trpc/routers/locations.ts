import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { createLocation, listLocations, updateLocation } from "@/lib/es";
import { moduleProcedure, protectedProcedure, router, scopeOf } from "../init";

const locationSchema = z.object({
	id: z.number(),
	name: z.string(),
	kind: z.enum(["warehouse", "shop"]),
	address: z.string().nullable(),
	active: z.boolean(),
	created_at: z.date(),
});

export const locationsRouter = router({
	list: protectedProcedure
		.meta({ openapi: { method: "GET", path: "/locations", tags: ["Locations"], summary: "List warehouses and shops" } })
		.input(z.void())
		.output(z.array(locationSchema))
		.query(async ({ ctx }) => {
			const scope = scopeOf(ctx);
			const all = await listLocations(ctx.user.id);
			return scope ? all.filter((l) => scope.has(l.id)) : all;
		}),

	create: moduleProcedure("settings")
		.meta({ openapi: { method: "POST", path: "/locations", tags: ["Locations"], summary: "Add a warehouse or shop" } })
		.input(
			z.object({
				name: z.string().trim().min(1),
				kind: z.enum(["warehouse", "shop"]),
				address: z.string().optional(),
			}),
		)
		.output(locationSchema)
		.mutation(({ ctx, input }) => createLocation(ctx.user.id, input)),

	update: moduleProcedure("settings")
		.meta({ openapi: { method: "PATCH", path: "/locations/{id}", tags: ["Locations"], summary: "Rename, move or deactivate a location" } })
		.input(
			z.object({
				id: z.number(),
				name: z.string().trim().min(1).optional(),
				kind: z.enum(["warehouse", "shop"]).optional(),
				address: z.string().optional(),
				active: z.boolean().optional(),
			}),
		)
		.output(locationSchema)
		.mutation(async ({ ctx, input }) => {
			const { id, ...data } = input;
			const updated = await updateLocation(ctx.user.id, id, data);
			if (!updated) throw new TRPCError({ code: "NOT_FOUND" });
			return updated;
		}),
});
