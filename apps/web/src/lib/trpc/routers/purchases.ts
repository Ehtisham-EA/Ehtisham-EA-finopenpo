import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import {
	listPayables,
	listPurchases,
	loadPurchase,
	payableStatus,
	receivePurchase,
	recordPurchasePayment,
} from "@/lib/es";
import { assertLocation, moduleProcedure, router, scopeOf } from "../init";

const lineSchema = z.object({
	product_id: z.number(),
	quantity: z.number().int().positive(),
	unit_cost: z.number().int().min(0),
});

const purchaseSchema = z.object({
	id: z.number(),
	supplier_id: z.number(),
	location_id: z.number(),
	lines: z.array(lineSchema),
	total: z.number(),
	terms: z.enum(["paid", "credit"]),
	due_date: z.string().nullable(),
	reference: z.string().nullable(),
	note: z.string().nullable(),
	created_at: z.date(),
	amount_paid: z.number(),
	status: z.enum(["paid", "unpaid", "partly_paid", "overdue"]),
});

function withStatus<T extends { terms: "paid" | "credit"; amount_paid: number; due_date: string | null; total: number }>(
	p: T,
) {
	return { ...p, status: payableStatus(p as never) };
}

export const purchasesRouter = router({
	list: moduleProcedure("inventory", "payables")
		.meta({ openapi: { method: "GET", path: "/purchases", tags: ["Purchases"], summary: "List goods received from suppliers" } })
		.input(z.void())
		.output(z.array(purchaseSchema))
		.query(async ({ ctx }) => {
			const scope = scopeOf(ctx);
			const list = await listPurchases(ctx.user.id);
			return list.filter((p) => !scope || scope.has(p.location_id)).map(withStatus);
		}),

	/** Unpaid or overdue amounts owed to suppliers — the Payables view. */
	payables: moduleProcedure("payables")
		.meta({ openapi: { method: "GET", path: "/payables", tags: ["Purchases"], summary: "What is owed to suppliers" } })
		.input(z.void())
		.output(z.array(purchaseSchema))
		.query(async ({ ctx }) => {
			const list = await listPayables(ctx.user.id);
			return list.map(withStatus);
		}),

	/** Records goods received: adds stock at the location and updates product cost. */
	receive: moduleProcedure("inventory")
		.meta({ openapi: { method: "POST", path: "/purchases", tags: ["Purchases"], summary: "Record goods received from a supplier" } })
		.input(
			z.object({
				supplier_id: z.number(),
				location_id: z.number(),
				lines: z.array(lineSchema).min(1),
				terms: z.enum(["paid", "credit"]),
				due_date: z.string().optional(),
				reference: z.string().optional(),
				note: z.string().optional(),
			}),
		)
		.output(purchaseSchema)
		.mutation(async ({ ctx, input }) => {
			assertLocation(ctx, input.location_id);
			if (input.terms === "credit" && !input.due_date) {
				throw new TRPCError({ code: "BAD_REQUEST", message: "Goods bought on credit need a due date." });
			}
			const p = await receivePurchase(ctx.user.id, { ...input, actor_id: ctx.actor?.id });
			return withStatus(p);
		}),

	/** Marks part or all of a credit purchase as paid. */
	recordPayment: moduleProcedure("payables")
		.meta({ openapi: { method: "POST", path: "/purchases/{id}/payments", tags: ["Purchases"], summary: "Record a payment to a supplier" } })
		.input(z.object({ id: z.number(), amount: z.number().int().positive() }))
		.output(purchaseSchema)
		.mutation(async ({ ctx, input }) => {
			const { state } = await loadPurchase(input.id);
			if (!state) throw new TRPCError({ code: "NOT_FOUND" });
			if (state.amount_paid + input.amount > state.total) {
				throw new TRPCError({ code: "BAD_REQUEST", message: "That is more than what's still owed." });
			}
			const updated = await recordPurchasePayment(ctx.user.id, input.id, input.amount, ctx.actor?.id);
			return withStatus(updated!);
		}),
});
