import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import {
	createProduct,
	deleteProduct,
	findProductByBarcode,
	listLocations,
	listProducts,
	updateProduct,
} from "@/lib/es";
import { managerProcedure, protectedProcedure, router } from "../init";

const productSchema = z.object({
	id: z.number(),
	name: z.string(),
	description: z.string().nullable(),
	price: z.number(),
	in_stock: z.number(),
	stock_by_location: z.record(z.string(), z.number()),
	barcode: z.string().nullable(),
	sku: z.string().nullable(),
	brand: z.string().nullable(),
	cost_price: z.number().nullable(),
	wholesale_price: z.number().nullable(),
	reorder_level: z.number().nullable(),
	category: z.string().nullable(),
	user_uid: z.string(),
	ncm: z.string().nullable(),
	cfop: z.string().nullable(),
	icms_cst: z.string().nullable(),
	pis_cst: z.string().nullable(),
	cofins_cst: z.string().nullable(),
	unit_of_measure: z.string().nullable(),
	created_at: z.date().nullable(),
});

export const productsRouter = router({
	list: protectedProcedure
		.meta({
			openapi: {
				method: "GET",
				path: "/products",
				tags: ["Products"],
				summary: "List all products",
			},
		})
		.input(z.void())
		.output(z.array(productSchema))
		.query(async ({ ctx }) => {
			return listProducts(ctx.user.id);
		}),

	create: protectedProcedure
		.meta({
			openapi: {
				method: "POST",
				path: "/products",
				tags: ["Products"],
				summary: "Create a product",
			},
		})
		.input(
			z.object({
				name: z.string().min(1),
				description: z.string().optional(),
				price: z.number().int(),
				in_stock: z.number().int().min(0),
				/** Where the opening stock is; defaults to the first shop. */
				locationId: z.number().optional(),
				barcode: z.string().trim().max(64).optional(),
				sku: z.string().trim().max(64).optional(),
				brand: z.string().max(120).optional(),
				cost_price: z.number().int().min(0).optional(),
				wholesale_price: z.number().int().min(0).optional(),
				reorder_level: z.number().int().min(0).optional(),
				category: z.string().optional(),
				ncm: z.string().max(8).optional(),
				cfop: z.string().max(4).optional(),
				icms_cst: z.string().max(3).optional(),
				pis_cst: z.string().max(2).optional(),
				cofins_cst: z.string().max(2).optional(),
				unit_of_measure: z.string().max(6).optional(),
			}),
		)
		.output(productSchema)
		.mutation(async ({ ctx, input }) => {
			const { locationId, ...data } = input;
			const locations = await listLocations(ctx.user.id);
			const target =
				locations.find((l) => l.id === locationId) ??
				locations.find((l) => l.id === ctx.actor?.locationId) ??
				locations.find((l) => l.kind === "shop") ??
				locations[0];
			try {
				return await createProduct(
					ctx.user.id,
					data,
					target ? { locationId: target.id, actorId: ctx.actor?.id } : undefined,
				);
			} catch (err) {
				throw new TRPCError({ code: "CONFLICT", message: (err as Error).message });
			}
		}),

	byBarcode: protectedProcedure
		.meta({
			openapi: {
				method: "GET",
				path: "/products/by-barcode/{code}",
				tags: ["Products"],
				summary: "Find a product by barcode or SKU",
			},
		})
		.input(z.object({ code: z.string().min(1) }))
		.output(productSchema.nullable())
		.query(async ({ ctx, input }) => {
			return (await findProductByBarcode(ctx.user.id, input.code)) ?? null;
		}),

	update: protectedProcedure
		.meta({
			openapi: {
				method: "PATCH",
				path: "/products/{id}",
				tags: ["Products"],
				summary: "Update a product",
			},
		})
		.input(
			z.object({
				id: z.number(),
				name: z.string().min(1).optional(),
				description: z.string().optional(),
				price: z.number().int().optional(),
				barcode: z.string().trim().max(64).optional(),
				sku: z.string().trim().max(64).optional(),
				brand: z.string().max(120).optional(),
				cost_price: z.number().int().min(0).optional(),
				wholesale_price: z.number().int().min(0).optional(),
				reorder_level: z.number().int().min(0).optional(),
				category: z.string().optional(),
				ncm: z.string().max(8).optional(),
				cfop: z.string().max(4).optional(),
				icms_cst: z.string().max(3).optional(),
				pis_cst: z.string().max(2).optional(),
				cofins_cst: z.string().max(2).optional(),
				unit_of_measure: z.string().max(6).optional(),
			}),
		)
		.output(productSchema)
		.mutation(async ({ ctx, input }) => {
			const { id, ...data } = input;
			let updated;
			try {
				updated = await updateProduct(ctx.user.id, id, data);
			} catch (err) {
				throw new TRPCError({ code: "CONFLICT", message: (err as Error).message });
			}
			if (!updated) throw new TRPCError({ code: "NOT_FOUND" });
			return updated;
		}),

	delete: managerProcedure
		.meta({
			openapi: {
				method: "DELETE",
				path: "/products/{id}",
				tags: ["Products"],
				summary: "Delete a product",
			},
		})
		.input(z.object({ id: z.number() }))
		.output(z.object({ success: z.boolean() }))
		.mutation(async ({ ctx, input }) => {
			await deleteProduct(ctx.user.id, input.id);
			return { success: true };
		}),
});
