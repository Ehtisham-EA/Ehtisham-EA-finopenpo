import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import {
	deleteOrder,
	getOrderDetail,
	listOrders,
	placeOrder,
	updateOrder,
} from "@/lib/es";
import { protectedProcedure, router } from "../init";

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
	get: protectedProcedure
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
			return getOrderDetail(ctx.user.id, input.id);
		}),

	list: protectedProcedure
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
			return listOrders(ctx.user.id);
		}),

	create: protectedProcedure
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
			const locationId = input.locationId ?? ctx.actor?.locationId ?? undefined;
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

	update: protectedProcedure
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
			const updated = await updateOrder(ctx.user.id, id, data);
			if (!updated) throw new TRPCError({ code: "NOT_FOUND" });
			return updated;
		}),

	delete: protectedProcedure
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
			await deleteOrder(ctx.user.id, input.id);
			return { success: true };
		}),
});
