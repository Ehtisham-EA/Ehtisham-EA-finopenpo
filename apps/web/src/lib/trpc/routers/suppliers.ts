import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { createSupplier, listSuppliers, updateSupplier } from "@/lib/es";
import { moduleProcedure, router } from "../init";

const supplierSchema = z.object({
	id: z.number(),
	name: z.string(),
	contact_name: z.string().nullable(),
	phone: z.string().nullable(),
	email: z.string().nullable(),
	payment_terms_days: z.number().nullable(),
	notes: z.string().nullable(),
	active: z.boolean(),
	created_at: z.date(),
});

export const suppliersRouter = router({
	list: moduleProcedure("inventory", "payables")
		.meta({ openapi: { method: "GET", path: "/suppliers", tags: ["Suppliers"], summary: "List suppliers" } })
		.input(z.void())
		.output(z.array(supplierSchema))
		.query(({ ctx }) => listSuppliers(ctx.user.id)),

	create: moduleProcedure("inventory")
		.meta({ openapi: { method: "POST", path: "/suppliers", tags: ["Suppliers"], summary: "Add a supplier" } })
		.input(
			z.object({
				name: z.string().trim().min(1),
				contact_name: z.string().optional(),
				phone: z.string().optional(),
				email: z.string().optional(),
				payment_terms_days: z.number().int().min(0).optional(),
				notes: z.string().optional(),
			}),
		)
		.output(supplierSchema)
		.mutation(({ ctx, input }) => createSupplier(ctx.user.id, input)),

	update: moduleProcedure("inventory")
		.meta({ openapi: { method: "PATCH", path: "/suppliers/{id}", tags: ["Suppliers"], summary: "Edit a supplier" } })
		.input(
			z.object({
				id: z.number(),
				name: z.string().trim().min(1).optional(),
				contact_name: z.string().optional(),
				phone: z.string().optional(),
				email: z.string().optional(),
				payment_terms_days: z.number().int().min(0).optional(),
				notes: z.string().optional(),
				active: z.boolean().optional(),
			}),
		)
		.output(supplierSchema)
		.mutation(async ({ ctx, input }) => {
			const { id, ...data } = input;
			const updated = await updateSupplier(ctx.user.id, id, data);
			if (!updated) throw new TRPCError({ code: "NOT_FOUND" });
			return updated;
		}),
});
