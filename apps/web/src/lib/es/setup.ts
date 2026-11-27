import { listLocations, createLocation } from "./locations";
import { productMapRaw } from "./products";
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
}
