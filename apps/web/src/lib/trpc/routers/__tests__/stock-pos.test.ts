import { mock, describe, it, expect, beforeAll, afterAll } from "bun:test";
import { createTestDb, makeUser, SCHEMA_DDL } from "./helpers";

const { pg, db } = createTestDb();
mock.module("@/lib/db", () => ({ db, pglite: pg }));

const { appRouter } = await import("../../router");
const { createCallerFactory } = await import("../../init");

const owner = createCallerFactory(appRouter)({ user: makeUser("biz-1") });
const staffAt = (locationId: number) =>
	createCallerFactory(appRouter)({
		user: makeUser("biz-1"),
		actor: { id: "staff-1", name: "Sara", email: "s@x", role: "cashier", modules: ["pos"], locationIds: [locationId] },
	});

beforeAll(async () => { await pg.exec(SCHEMA_DDL); });
afterAll(async () => { await pg.close(); });

describe("locations + stock ledger + POS", () => {
	let warehouse: number;
	let shop: number;
	let productId: number;
	let cash: number;

	it("creates a warehouse and a shop", async () => {
		warehouse = (await owner.locations.create({ name: "WH", kind: "warehouse" })).id;
		shop = (await owner.locations.create({ name: "Shop A", kind: "shop" })).id;
		const list = await owner.locations.list();
		expect(list.map((l) => l.kind)).toEqual(["warehouse", "shop"]);
		cash = (await owner.paymentMethods.create({ name: "Cash" })).id;
	});

	it("records opening stock at the chosen location, with barcode and prices", async () => {
		const p = await owner.products.create({
			name: "Cola 1L", price: 199, in_stock: 50, locationId: shop,
			barcode: "5449000000996", cost_price: 90, wholesale_price: 150,
		});
		productId = p.id;
		expect(p.in_stock).toBe(50);
		expect(p.stock_by_location[String(shop)]).toBe(50);
		const found = await owner.products.byBarcode({ code: "5449000000996" });
		expect(found?.id).toBe(productId);
	});

	it("refuses a duplicate barcode", async () => {
		await expect(
			owner.products.create({ name: "Dup", price: 1, in_stock: 0, barcode: "5449000000996" }),
		).rejects.toThrow(/already used/);
	});

	it("a POS sale deducts stock at the sale location only, and totals server-side", async () => {
		const order = await owner.orders.create({
			paymentMethodId: cash, locationId: shop, amountTendered: 1000,
			products: [{ id: productId, quantity: 3, price: 199 }],
			total: 1, // ignored: the server sums the lines
		});
		expect(order.total_amount).toBe(597);
		expect(order.customer_id).toBeNull();
		const [p] = (await owner.products.list()).filter((x) => x.id === productId);
		expect(p.stock_by_location[String(shop)]).toBe(47);
		expect(p.stock_by_location[String(warehouse)] ?? 0).toBe(0);
	});

	it("staff sell from their home location by default and cannot adjust stock", async () => {
		const staff = staffAt(shop);
		await staff.orders.create({ paymentMethodId: cash, products: [{ id: productId, quantity: 2, price: 199 }] });
		const [p] = (await owner.products.list()).filter((x) => x.id === productId);
		expect(p.stock_by_location[String(shop)]).toBe(45);
		await expect(staff.stock.adjust({ locationId: shop, items: [{ productId, countedQty: 0 }] })).rejects.toThrow();
	});

	it("rejects cash given below the total", async () => {
		await expect(
			owner.orders.create({ paymentMethodId: cash, locationId: shop, amountTendered: 100, products: [{ id: productId, quantity: 1, price: 199 }] }),
		).rejects.toThrow(/less than the total/);
	});

	it("a stock count records only the difference, and the history explains every change", async () => {
		await owner.stock.adjust({ locationId: shop, items: [{ productId, countedQty: 40 }], note: "count" });
		const [p] = (await owner.products.list()).filter((x) => x.id === productId);
		expect(p.stock_by_location[String(shop)]).toBe(40);
		const history = await owner.stock.movements({ productId, limit: 10 });
		expect(history.map((m) => [m.reason, m.lines[0].qty])).toEqual([
			["adjust", -5], ["sale", -2], ["sale", -3], ["initial", 50],
		]);
	});
});
