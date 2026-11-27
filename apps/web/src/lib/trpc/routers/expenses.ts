import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { createExpense, decideExpense, EXPENSE_CATEGORIES, listExpenses } from "@/lib/es";
import { accessOf, assertLocation, moduleProcedure, router, scopeOf } from "../init";

const categorySchema = z.enum(EXPENSE_CATEGORIES);

const expenseSchema = z.object({
	id: z.number(),
	location_id: z.number(),
	category: categorySchema,
	amount: z.number(),
	description: z.string().nullable(),
	date: z.string(),
	recurring: z.boolean(),
	status: z.enum(["approved", "pending", "rejected"]),
	submitted_by: z.string().nullable(),
	created_at: z.date(),
});

export const expensesRouter = router({
	list: moduleProcedure("financials")
		.meta({ openapi: { method: "GET", path: "/expenses", tags: ["Expenses"], summary: "List shop expenses" } })
		.input(z.object({ status: z.enum(["approved", "pending", "rejected"]).optional() }).optional())
		.output(z.array(expenseSchema))
		.query(async ({ ctx, input }) => {
			const scope = scopeOf(ctx);
			return listExpenses(ctx.user.id, { locationIds: scope ? [...scope] : undefined, status: input?.status });
		}),

	create: moduleProcedure("financials")
		.meta({ openapi: { method: "POST", path: "/expenses", tags: ["Expenses"], summary: "Log an expense for a shop" } })
		.input(
			z.object({
				location_id: z.number(),
				category: categorySchema,
				amount: z.number().int().positive(),
				description: z.string().optional(),
				date: z.string().optional(),
				recurring: z.boolean().optional(),
			}),
		)
		.output(expenseSchema)
		.mutation(async ({ ctx, input }) => {
			assertLocation(ctx, input.location_id);
			return createExpense(ctx.user.id, { ...input, status: "approved" });
		}),

	/**
	 * A cashier paying cash out of the till drawer (e.g. buying cleaning
	 * supplies). Always created "pending": it does not count toward the P&L
	 * or reduce stated cash until an owner/finance login approves it.
	 */
	submitPaidOut: moduleProcedure("pos")
		.meta({ openapi: { method: "POST", path: "/expenses/paid-out", tags: ["Expenses"], summary: "Submit a till paid-out for approval" } })
		.input(
			z.object({
				location_id: z.number(),
				amount: z.number().int().positive(),
				description: z.string().min(1),
			}),
		)
		.output(expenseSchema)
		.mutation(async ({ ctx, input }) => {
			assertLocation(ctx, input.location_id);
			return createExpense(ctx.user.id, {
				...input,
				category: "other",
				status: "pending",
				submitted_by: ctx.actor?.id,
			});
		}),

	/** Pending till paid-outs awaiting approval. */
	pendingPaidOuts: moduleProcedure("financials")
		.meta({ openapi: { method: "GET", path: "/expenses/pending", tags: ["Expenses"], summary: "Till paid-outs awaiting approval" } })
		.input(z.void())
		.output(z.array(expenseSchema))
		.query(async ({ ctx }) => {
			const scope = scopeOf(ctx);
			return listExpenses(ctx.user.id, { locationIds: scope ? [...scope] : undefined, status: "pending" });
		}),

	decide: moduleProcedure("financials")
		.meta({ openapi: { method: "POST", path: "/expenses/{id}/decide", tags: ["Expenses"], summary: "Approve or reject a submitted expense" } })
		.input(z.object({ id: z.number(), approve: z.boolean() }))
		.output(expenseSchema)
		.mutation(async ({ ctx, input }) => {
			const actorId = ctx.actor?.id ?? ctx.user.id;
			const updated = await decideExpense(ctx.user.id, input.id, input.approve ? "approved" : "rejected", actorId);
			if (!updated) throw new TRPCError({ code: "NOT_FOUND" });
			return updated;
		}),
});
