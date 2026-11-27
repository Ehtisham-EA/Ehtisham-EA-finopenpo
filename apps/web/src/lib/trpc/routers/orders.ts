import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import {
	deleteOrder,
	getOrderDetail,
	listOrders,
	loadOrder,
	placeOrder,
	updateOrder,
} from "@/lib/es";
import { assertLocation, moduleProcedure, router, scopeOf, type TRPCContext } from "../init";

/** Orders at locations outside the caller's scope are invisible to them. */
function visible(ctx: TRPCContext, locationId: number | null): boolean {
	const scope = scopeOf(ctx);
	return !scope || (locationId !== null && scope.has(locationId));
}

const orderWithCustomerSchema = z.object({
	id: z.number(),
	customer_id: z.number().nullable(),
	total_amount: z.number(),
	status: z.string().nullable(),
	user_uid: z.string(),
	created_at: z.date().nullable(),
	customer: z.object({ name: z.string() }).nullable(),
	location_id: z.number().nullable(),
	channel: z.enum(["retail", "wholesale"]),
	payment_method_id: z.number().nullable(),
	amount_tendered: z.number().nullable(),
	cashier_name: z.string().nullable(),
});

const orderDetailSchema = z.object({
	id: z.number(),
	customer_id: z.number().nullable(),
	total_amount: z.number(),
	status: z.string().nullable(),
	user_uid: z.string(),
	created_at: z.date().nullable(),
	customer: z.object({ name: z.string() }).nullable(),
	location_id: z.number().nullable(),
	channel: z.enum(["retail", "wholesale"]),
	payment_method_id: z.number().nullable(),
	amount_tendered: z.number().nullable(),
	cashier_name: z.string().nullable(),
	orderItems: z.array(
		z.object({
			id: z.number(),
			product_id: z.number().nullable(),
			quantity: z.number(),
			price: z.number(),
			product: z
				.object({ name: z.string(), category: z.string().nullable() })
				.nullable(),
		}),
	),
});

export const ordersRouter = router({
	get: moduleProcedure("sales")
		.meta({
			openapi: {
				method: "GET",
				path: "/orders/{id}",
				tags: ["Orders"],
				summary: "Get order details",
			},
		})
		.input(z.object({ id: z.number() }))
		.output(orderDetailSchema.nullable())
		.query(async ({ ctx, input }) => {
			const order = await getOrderDetail(ctx.user.id, input.id);
			return order && visible(ctx, order.location_id) ? order : null;
		}),

	list: moduleProcedure("sales")
		.meta({
			openapi: {
				method: "GET",
				path: "/orders",
				tags: ["Orders"],
				summary: "List all orders",
			},
		})
		.input(z.void())
		.output(z.array(orderWithCustomerSchema))
		.query(async ({ ctx }) => {
			return (await listOrders(ctx.user.id)).filter((o) => visible(ctx, o.location_id));
		}),

	create: moduleProcedure("pos")
		.meta({
			openapi: {
				method: "POST",
				path: "/orders",
				tags: ["Orders"],
				summary: "Create an order with items",
			},
		})
		.input(
			z.object({
				/** null or omitted = walk-in customer. */
				customerId: z.number().nullable().optional(),
				paymentMethodId: z.number(),
				/** Location to sell from (defaults to the cashier's home location). */
				locationId: z.number().optional(),
				amountTendered: z.number().int().min(0).optional(),
				products: z.array(
					z.object({
						id: z.number(),
						quantity: z.number().int().positive(),
						price: z.number().int(),
					}),
				),
				total: z.number().int().optional(),
			}),
		)
		.output(orderWithCustomerSchema)
		.mutation(async ({ ctx, input }) => {
			const locationId = input.locationId ?? ctx.actor?.locationIds?.[0] ?? undefined;
			if (ctx.actor && locationId === undefined) {
				throw new TRPCError({ code: "BAD_REQUEST", message: "No shop is assigned to your login." });
			}
			if (locationId !== undefined) assertLocation(ctx, locationId);
			const products = input.products.map((p) => ({
				product_id: p.id,
				quantity: p.quantity,
				price: p.price,
			}));
			// The total is always the sum of the lines, never trusted from the client.
			const total = products.reduce((sum, p) => sum + p.price * p.quantity, 0);
			if (input.amountTendered !== undefined && input.amountTendered < total) {
				throw new TRPCError({ code: "BAD_REQUEST", message: "Cash given is less than the total." });
			}
			return placeOrder(ctx.user.id, {
				customerId: input.customerId ?? null,
				paymentMethodId: input.paymentMethodId,
				products,
				total,
				locationId,
				amountTendered: input.amountTendered,
				cashier: ctx.actor ? { id: ctx.actor.id, name: ctx.actor.name } : undefined,
			});
		}),

	update: moduleProcedure("sales")
		.meta({
			openapi: {
				method: "PATCH",
				path: "/orders/{id}",
				tags: ["Orders"],
				summary: "Update an order",
			},
		})
		.input(
			z.object({
				id: z.number(),
				total_amount: z.number().int().optional(),
				status: z.enum(["completed", "pending", "cancelled"]).optional(),
			}),
		)
		.output(orderWithCustomerSchema)
		.mutation(async ({ ctx, input }) => {
			const { id, ...data } = input;
			const { state } = await loadOrder(id);
			if (!state || !visible(ctx, state.location_id)) throw new TRPCError({ code: "NOT_FOUND" });
			const updated = await updateOrder(ctx.user.id, id, data);
			if (!updated) throw new TRPCError({ code: "NOT_FOUND" });
			return updated;
		}),

	delete: moduleProcedure("sales")
		.meta({
			openapi: {
				method: "DELETE",
				path: "/orders/{id}",
				tags: ["Orders"],
				summary: "Delete an order and its items",
			},
		})
		.input(z.object({ id: z.number() }))
		.output(z.object({ success: z.boolean() }))
		.mutation(async ({ ctx, input }) => {
			const { state } = await loadOrder(input.id);
			if (state && visible(ctx, state.location_id)) await deleteOrder(ctx.user.id, input.id);
			return { success: true };
		}),
});
