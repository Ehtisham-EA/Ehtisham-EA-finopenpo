import { listLocations, createLocation } from "./locations";
import { type OrderEvent, orderMap } from "./orders";
import { productMapRaw } from "./products";
import { eventStore, STREAM } from "./store";
import { getStockLevels, recordStockMovement } from "./stock";

/**
 * One-time, idempotent setup for per-location stock:
 *  1. if the business has no locations, create "Main Warehouse" and "Main Shop";
 *  2. move each product's legacy single stock number (from before locations
 *     existed) into the stock ledger as opening stock at the first shop,
 *     unless the product already has ledger movements.
 */
export async function ensureLocationSetup(businessUid: string): Promise<void> {
	let locations = await listLocations(businessUid);
	if (locations.length === 0) {
		await createLocation(businessUid, { name: "Main Warehouse", kind: "warehouse" });
		await createLocation(businessUid, { name: "Main Shop", kind: "shop" });
		locations = await listLocations(businessUid);
		console.log("[setup] created Main Warehouse and Main Shop");
	}
	const shop = locations.find((l) => l.kind === "shop") ?? locations[0];

	const [products, levels] = await Promise.all([
		productMapRaw(businessUid),
		getStockLevels(businessUid),
	]);
	const lines = [...products.values()]
		.filter((p) => p.in_stock > 0 && !levels.has(p.id))
		.map((p) => ({
			product_id: p.id,
			location_id: shop.id,
			qty: p.in_stock,
			unit_cost: p.cost_price ?? undefined,
		}));
	if (lines.length > 0) {
		await recordStockMovement(businessUid, {
			reason: "initial",
			lines,
			note: "Opening stock moved from the single stock count",
		});
		console.log(`[setup] opening stock for ${lines.length} products at ${shop.name}`);
	}

	// Sales made before locations existed belonged to the one shop.
	const orders = await orderMap(businessUid);
	let assigned = 0;
	for (const o of orders.values()) {
		if (o.location_id !== null) continue;
		const events = await eventStore.readStream<OrderEvent>(STREAM.order, o.id);
		await eventStore.append<OrderEvent>({
			streamType: STREAM.order,
			streamId: o.id,
			expectedVersion: events[events.length - 1]?.version ?? 0,
			userUid: businessUid,
			events: [{ type: "OrderUpdated", data: { location_id: shop.id } }],
		});
		assigned++;
	}
	if (assigned > 0) console.log(`[setup] ${assigned} earlier sales assigned to ${shop.name}`);

	// Expenses recorded in the cash book before per-shop expenses existed
	// belonged to the one shop: copy each once into the expenses ledger.
	const { listTransactions } = await import("./transactions");
	const { createExpense, listExpenses, EXPENSE_CATEGORIES } = await import("./expenses");
	const moved = new Set((await listExpenses(businessUid)).map((e) => e.legacy_transaction_id).filter((x) => x !== null));
	let copied = 0;
	for (const t of await listTransactions(businessUid)) {
		if (t.type !== "expense" || t.status === "cancelled" || moved.has(t.id)) continue;
		const cat = (EXPENSE_CATEGORIES as readonly string[]).includes(t.category ?? "") ? (t.category as (typeof EXPENSE_CATEGORIES)[number]) : "other";
		await createExpense(
			businessUid,
			{ location_id: shop.id, category: cat, amount: t.amount, description: t.description ?? undefined, date: t.created_at.toISOString().slice(0, 10), legacy_transaction_id: t.id },
			t.created_at,
		);
		copied++;
	}
	if (copied > 0) console.log(`[setup] ${copied} cash-book expenses moved to ${shop.name}`);
}

/**
 * Demo installs only (the seeded demo owner exists and DEMO_ACCOUNTS is not
 * "0"): one login per role, password "test1234", so every dashboard can be
 * tried. Idempotent.
 */
export async function ensureDemoTeam(businessUid: string): Promise<void> {
	if (process.env.DEMO_ACCOUNTS === "0") return;
	const { db } = await import("@/lib/db");
	const { members, user } = await import("@/lib/db/schema");
	const { eq } = await import("drizzle-orm");
	const { auth } = await import("@/lib/auth");

	const [owner] = await db.select({ email: user.email }).from(user).where(eq(user.id, businessUid)).limit(1);
	if (owner?.email !== "test@example.com") return;

	const locations = await listLocations(businessUid);
	const shop = locations.find((l) => l.kind === "shop");
	if (!shop) return;
	const team: { email: string; name: string; role: string; modules?: string[]; locations: number[] | null }[] = [
		{ email: "admin@example.com", name: "Alex Admin", role: "admin", modules: ["sales", "inventory"], locations: [shop.id] },
		{ email: "finance@example.com", name: "Farah Finance", role: "finance", locations: null },
		{ email: "ops@example.com", name: "Omar Operations", role: "operations", locations: null },
		{ email: "cashier@example.com", name: "Cara Cashier", role: "cashier", locations: [shop.id] },
	];
	const ctx = await auth.$context;
	for (const m of team) {
		if (await ctx.internalAdapter.findUserByEmail(m.email)) continue;
		const created = await ctx.internalAdapter.createUser({ email: m.email, name: m.name, emailVerified: false }, { method: "admin" });
		await ctx.internalAdapter.linkAccount({ userId: created.id, providerId: "credential", accountId: created.id, password: await ctx.password.hash("test1234") });
		await db.insert(members).values({
			user_id: created.id,
			role: m.role,
			modules: m.modules ? JSON.stringify(m.modules) : null,
			location_ids: m.locations ? JSON.stringify(m.locations) : null,
		});
	}
	console.log("[setup] demo team ready (admin, finance, ops, cashier @example.com)");
}
