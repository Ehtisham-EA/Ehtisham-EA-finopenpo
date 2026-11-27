import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { listStockMovements, locationMap, productMap, recordStockMovement } from "@/lib/es";
import { assertLocation, moduleProcedure, router, scopeOf } from "../init";

const reasonSchema = z.enum([
	"initial",
	"receive",
	"sale",
	"wholesale",
	"transfer_out",
	"transfer_in",
	"adjust",
	"return",
]);

const movementSchema = z.object({
	id: z.number(),
	reason: reasonSchema,
	lines: z.array(
		z.object({
			product_id: z.number(),
			location_id: z.number(),
			qty: z.number(),
			unit_cost: z.number().optional(),
		}),
	),
	ref: z.object({ type: z.string(), id: z.number() }).optional(),
	note: z.string().optional(),
	actor_id: z.string().optional(),
	occurred_at: z.date(),
});

export const stockRouter = router({
	movements: moduleProcedure("inventory")
		.meta({ openapi: { method: "GET", path: "/stock/movements", tags: ["Stock"], summary: "Stock movement history, newest first" } })
		.input(
			z.object({
				productId: z.number().optional(),
				locationId: z.number().optional(),
				limit: z.number().int().min(1).max(500).default(100),
			}),
		)
		.output(z.array(movementSchema))
		.query(async ({ ctx, input }) => {
			if (input.locationId !== undefined) assertLocation(ctx, input.locationId);
			const scope = scopeOf(ctx);
			const list = await listStockMovements(ctx.user.id, input);
			if (!scope) return list;
			return list
				.map((m) => ({ ...m, lines: m.lines.filter((l) => scope.has(l.location_id)) }))
				.filter((m) => m.lines.length > 0);
		}),

	/** Set the counted quantity of products at a location; records the difference. */
	adjust: moduleProcedure("inventory")
		.meta({ openapi: { method: "POST", path: "/stock/adjust", tags: ["Stock"], summary: "Correct stock to a counted quantity" } })
		.input(
			z.object({
				locationId: z.number(),
				items: z
					.array(z.object({ productId: z.number(), countedQty: z.number().int().min(0) }))
					.min(1),
				note: z.string().optional(),
			}),
		)
		.output(z.object({ changed: z.number() }))
		.mutation(async ({ ctx, input }) => {
			const [products, locations] = await Promise.all([
				productMap(ctx.user.id),
				locationMap(ctx.user.id),
			]);
			assertLocation(ctx, input.locationId);
			if (!locations.has(input.locationId)) {
				throw new TRPCError({ code: "NOT_FOUND", message: "Unknown location" });
			}
			const lines = input.items.map((item) => {
				const p = products.get(item.productId);
				if (!p) throw new TRPCError({ code: "NOT_FOUND", message: `Unknown product ${item.productId}` });
				const current = p.stock_by_location[input.locationId] ?? 0;
				return { product_id: p.id, location_id: input.locationId, qty: item.countedQty - current };
			});
			const moved = await recordStockMovement(ctx.user.id, {
				reason: "adjust",
				lines,
				note: input.note,
				actor_id: ctx.actor?.id,
			});
			return { changed: moved?.lines.length ?? 0 };
		}),
});
