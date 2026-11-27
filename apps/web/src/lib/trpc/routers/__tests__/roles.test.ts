import { mock, describe, it, expect, beforeAll, afterAll } from "bun:test";
import { createTestDb, makeUser, SCHEMA_DDL } from "./helpers";

const { pg, db } = createTestDb();
mock.module("@/lib/db", () => ({ db, pglite: pg }));

const { appRouter } = await import("../../router");
const { createCallerFactory } = await import("../../init");
const { ROLE_MODULES, resolveAccess } = await import("@/lib/permissions");

const BIZ = "biz-roles";
const system = createCallerFactory(appRouter)({ user: makeUser(BIZ) });
function as(role: "owner" | "admin" | "finance" | "operations" | "cashier", locationIds: number[] | null, modules?: string[]) {
	const access = resolveAccess(role, (modules ?? null) as never, locationIds);
	return createCallerFactory(appRouter)({
		user: makeUser(BIZ),
		actor: { id: `${role}-1`, name: role, email: `${role}@x`, role, modules: access.modules, locationIds: access.locationIds },
	});
}

let wh: number, shopA: number, shopB: number, productId: number, cash: number;

beforeAll(async () => {
	await pg.exec(SCHEMA_DDL);
	wh = (await system.locations.create({ name: "WH", kind: "warehouse" })).id;
	shopA = (await system.locations.create({ name: "Shop A", kind: "shop" })).id;
	shopB = (await system.locations.create({ name: "Shop B", kind: "shop" })).id;
	cash = (await system.paymentMethods.create({ name: "Cash" })).id;
	productId = (await system.products.create({ name: "Rice 5kg", price: 900, cost_price: 600, reorder_level: 5, in_stock: 20, locationId: shopA })).id;
	await system.stock.adjust({ locationId: shopB, items: [{ productId, countedQty: 10 }] });
	await system.stock.adjust({ locationId: wh, items: [{ productId, countedQty: 100 }] });
	await system.orders.create({ paymentMethodId: cash, locationId: shopA, products: [{ id: productId, quantity: 2, price: 900 }] });
	await system.orders.create({ paymentMethodId: cash, locationId: shopB, products: [{ id: productId, quantity: 1, price: 900 }] });
});
afterAll(async () => { await pg.close(); });

describe("role presets", () => {
	it("owner never gets the till; cashier gets only the till", () => {
		expect(ROLE_MODULES.owner).not.toContain("pos");
		expect(ROLE_MODULES.cashier).toEqual(["pos"]);
	});
	it("admins cannot be granted the till; a cashier is limited to one shop", () => {
		expect(resolveAccess("admin", ["pos", "sales"], null).modules).toEqual(["sales"]);
		expect(resolveAccess("cashier", null, [1, 2]).locationIds).toEqual([1]);
	});
});

describe("cashier", () => {
	const cashier = () => as("cashier", [shopA]);
	it("can sell at their shop, not at another", async () => {
		await cashier().orders.create({ paymentMethodId: cash, products: [{ id: productId, quantity: 1, price: 900 }] });
		await expect(cashier().orders.create({ paymentMethodId: cash, locationId: shopB, products: [{ id: productId, quantity: 1, price: 900 }] })).rejects.toThrow(/outside your access/);
	});
	it("sees only their shop's stock and no cost prices", async () => {
		const [p] = await cashier().products.list();
		expect(Object.keys(p.stock_by_location)).toEqual([String(shopA)]);
		expect(p.cost_price).toBeNull();
	});
	it("sees no financials, sales lists, stock history or team", async () => {
		await expect(cashier().transactions.list()).rejects.toThrow();
		await expect(cashier().orders.list()).rejects.toThrow();
		await expect(cashier().stock.movements({})).rejects.toThrow();
		await expect(cashier().staff.list()).rejects.toThrow();
		const o = await cashier().overview.get({ days: 30 });
		expect([o.sales, o.profitAndLoss, o.stock, o.receivables]).toEqual([null, null, null, null]);
	});
});

describe("owner", () => {
	it("sees combined and per-shop sales, P&L and stock, but cannot use the till", async () => {
		const owner = as("owner", null);
		const o = await owner.overview.get({ days: 30 });
		expect(o.sales?.perLocation.map((r) => [r.name, r.orders])).toEqual([["Shop A", 2], ["Shop B", 1]]);
		expect(o.sales?.total.revenue).toBe(3600);
		expect(o.profitAndLoss?.cogs).toBe(2400);
		expect(o.stock?.perLocation.find((r) => r.locationId === wh)?.units).toBe(100);
		expect(o.receivables).toEqual({ available: false });
		await expect(owner.orders.create({ paymentMethodId: cash, locationId: shopA, products: [{ id: productId, quantity: 1, price: 900 }] })).rejects.toThrow();
	});
});

describe("operations", () => {
	it("sees stock everywhere but no money", async () => {
		const ops = as("operations", null);
		const o = await ops.overview.get({ days: 30 });
		expect(o.stock?.perLocation.length).toBe(3);
		expect(o.sales).toBeNull();
		expect(o.profitAndLoss).toBeNull();
		await expect(ops.transactions.list()).rejects.toThrow();
		await ops.stock.adjust({ locationId: wh, items: [{ productId, countedQty: 99 }] });
	});
});

describe("finance", () => {
	it("sees money owed, expenses, sales and P&L, but cannot change stock", async () => {
		const fin = as("finance", null);
		const o = await fin.overview.get({ days: 30 });
		expect(o.profitAndLoss).not.toBeNull();
		expect(o.payables).toEqual({ available: true, totalOwed: 0, overdueCount: 0, overdueAmount: 0 });
		expect(o.stock).toBeNull();
		await expect(fin.stock.adjust({ locationId: wh, items: [{ productId, countedQty: 0 }] })).rejects.toThrow();
	});
});

describe("admin with a configured slice", () => {
	it("sales for Shop B only: sees only Shop B, cannot see other shops or manage the team", async () => {
		const admin = as("admin", [shopB], ["sales"]);
		const o = await admin.overview.get({ days: 30 });
		expect(o.sales?.perLocation.map((r) => r.name)).toEqual(["Shop B"]);
		expect(o.stock).toBeNull();
		const orders = await admin.orders.list();
		expect(orders.every((x) => x.location_id === shopB)).toBe(true);
		expect((await admin.locations.list()).map((l) => l.name)).toEqual(["Shop B"]);
		await expect(admin.staff.list()).rejects.toThrow();
		await expect(admin.stock.adjust({ locationId: shopB, items: [{ productId, countedQty: 1 }] })).rejects.toThrow();
	});
});
