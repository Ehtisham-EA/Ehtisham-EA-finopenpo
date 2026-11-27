import { mock, describe, it, expect, beforeAll, afterAll } from "bun:test";
import { createTestDb, makeUser, SCHEMA_DDL } from "./helpers";

const { pg, db } = createTestDb();
mock.module("@/lib/db", () => ({ db, pglite: pg }));

const { appRouter } = await import("../../router");
const { createCallerFactory } = await import("../../init");
const { resolveAccess } = await import("@/lib/permissions");

const BIZ = "biz-purchases";
const owner = createCallerFactory(appRouter)({ user: makeUser(BIZ) });
function as(role: "owner" | "admin" | "finance" | "operations" | "cashier", locationIds: number[] | null, modules?: string[]) {
	const access = resolveAccess(role, (modules ?? null) as never, locationIds);
	return createCallerFactory(appRouter)({
		user: makeUser(BIZ),
		actor: { id: `${role}-1`, name: role, email: `${role}@x`, role, modules: access.modules, locationIds: access.locationIds },
	});
}

let wh: number, shopA: number, supplierId: number, productId: number;

beforeAll(async () => {
	await pg.exec(SCHEMA_DDL);
	wh = (await owner.locations.create({ name: "WH", kind: "warehouse" })).id;
	shopA = (await owner.locations.create({ name: "Shop A", kind: "shop" })).id;
	supplierId = (await owner.suppliers.create({ name: "Acme Foods", payment_terms_days: 30 })).id;
	productId = (await owner.products.create({ name: "Flour 25kg", price: 2500, in_stock: 0 })).id;
});
afterAll(async () => { await pg.close(); });

describe("purchases (receiving from a supplier)", () => {
	it("a paid purchase adds stock and updates cost, with nothing owed", async () => {
		const p = await as("operations", null).purchases.receive({
			supplier_id: supplierId,
			location_id: wh,
			lines: [{ product_id: productId, quantity: 40, unit_cost: 1200 }],
			terms: "paid",
		});
		expect(p.status).toBe("paid");
		expect(p.total).toBe(48000);
		const [product] = (await owner.products.list()).filter((x) => x.id === productId);
		expect(product.stock_by_location[String(wh)]).toBe(40);
		expect(product.cost_price).toBe(1200);
	});

	it("a credit purchase without a due date is refused", async () => {
		await expect(
			as("operations", null).purchases.receive({
				supplier_id: supplierId,
				location_id: wh,
				lines: [{ product_id: productId, quantity: 10, unit_cost: 1200 }],
				terms: "credit",
			}),
		).rejects.toThrow(/due date/);
	});

	it("a credit purchase opens a payable; paying it off clears it", async () => {
		const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
		const p = await as("operations", null).purchases.receive({
			supplier_id: supplierId,
			location_id: wh,
			lines: [{ product_id: productId, quantity: 10, unit_cost: 1300 }],
			terms: "credit",
			due_date: due,
		});
		expect(p.status).toBe("unpaid");
		let payables = await as("finance", null).purchases.payables();
		expect(payables.find((x) => x.id === p.id)?.status).toBe("unpaid");

		const finance = as("finance", null);
		const partial = await finance.purchases.recordPayment({ id: p.id, amount: 5000 });
		expect(partial.status).toBe("partly_paid");
		const full = await finance.purchases.recordPayment({ id: p.id, amount: 8000 });
		expect(full.status).toBe("paid");

		payables = await finance.purchases.payables();
		expect(payables.find((x) => x.id === p.id)).toBeUndefined();
	});

	it("overpaying a payable is refused", async () => {
		const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
		const p = await as("operations", null).purchases.receive({
			supplier_id: supplierId,
			location_id: wh,
			lines: [{ product_id: productId, quantity: 1, unit_cost: 1000 }],
			terms: "credit",
			due_date: due,
		});
		await expect(as("finance", null).purchases.recordPayment({ id: p.id, amount: 5000 })).rejects.toThrow(/owed/);
	});

	it("operations cannot see or record payments (no payables module)", async () => {
		const ops = as("operations", null);
		// @ts-expect-error purchases.payables / recordPayment require the payables module
		await expect(ops.purchases.payables()).rejects.toThrow();
	});
});

describe("expenses", () => {
	it("owner/finance can log an approved expense directly", async () => {
		const e = await owner.expenses.create({ location_id: shopA, category: "rent", amount: 90000, description: "June rent" });
		expect(e.status).toBe("approved");
		const list = await owner.expenses.list();
		expect(list.some((x) => x.id === e.id)).toBe(true);
	});

	it("a cashier's till paid-out is pending and excluded from the P&L until approved", async () => {
		const cashier = as("cashier", [shopA]);
		const po = await cashier.expenses.submitPaidOut({ location_id: shopA, amount: 1500, description: "Cleaning supplies" });
		expect(po.status).toBe("pending");

		const before = await as("finance", null).overview.get({ days: 365 });
		const pendingBefore = before.pendingPaidOuts;
		expect(pendingBefore).toBeGreaterThan(0);
		expect(before.expenses?.some((x) => x.id === po.id)).toBe(false);

		await owner.expenses.decide({ id: po.id, approve: true });
		const after = await as("finance", null).overview.get({ days: 365 });
		expect(after.pendingPaidOuts).toBe((pendingBefore ?? 1) - 1);
		expect(after.expenses?.some((x) => x.id === po.id)).toBe(true);
	});

	it("a cashier cannot submit a paid-out for a shop outside their own", async () => {
		const otherShop = (await owner.locations.create({ name: "Shop B", kind: "shop" })).id;
		const cashier = as("cashier", [shopA]);
		await expect(cashier.expenses.submitPaidOut({ location_id: otherShop, amount: 100, description: "x" })).rejects.toThrow(/outside your access/);
	});

	it("a cashier cannot approve expenses or list them", async () => {
		const cashier = as("cashier", [shopA]);
		await expect(cashier.expenses.list()).rejects.toThrow();
		await expect(cashier.expenses.decide({ id: 1, approve: true })).rejects.toThrow();
	});
});
