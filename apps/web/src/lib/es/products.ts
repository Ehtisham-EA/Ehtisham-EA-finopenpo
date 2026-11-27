import type { DomainEvent, StoredEvent } from "@finopenpos/event-sourcing";
import { foldStream, foldStreams } from "@finopenpos/event-sourcing";
import { getStockLevels, recordStockMovement, type StockLevels } from "./stock";
import { eventStore, STREAM } from "./store";

// ── Eventos ─────────────────────────────────────────────────────────────────
export interface ProductCreatedData {
	name: string;
	description?: string;
	/** Retail price in cents. */
	price: number;
	/**
	 * Legacy opening stock (before per-location stock existed). New products
	 * record opening stock in the stock ledger instead and leave this at 0.
	 */
	in_stock: number;
	barcode?: string;
	sku?: string;
	brand?: string;
	/** Purchase cost per unit in cents. */
	cost_price?: number;
	/** Default wholesale price per unit in cents. */
	wholesale_price?: number;
	/** Stock level at which the product counts as low. */
	reorder_level?: number;
	category?: string;
	ncm?: string;
	cfop?: string;
	icms_cst?: string;
	pis_cst?: string;
	cofins_cst?: string;
	unit_of_measure?: string;
}

export type ProductUpdatedData = Partial<ProductCreatedData>;

export type ProductEvent =
	| DomainEvent<"ProductCreated", ProductCreatedData>
	| DomainEvent<"ProductUpdated", ProductUpdatedData>
	| DomainEvent<"ProductDeleted", Record<string, never>>;

// ── Estado (mesma forma do contrato da API) ─────────────────────────────────
export interface Product {
	id: number;
	name: string;
	description: string | null;
	price: number;
	/** Total stock across all locations (from the stock ledger). */
	in_stock: number;
	/** Stock per location id (from the stock ledger). */
	stock_by_location: Record<number, number>;
	barcode: string | null;
	sku: string | null;
	brand: string | null;
	cost_price: number | null;
	wholesale_price: number | null;
	reorder_level: number | null;
	category: string | null;
	user_uid: string;
	ncm: string | null;
	cfop: string | null;
	icms_cst: string | null;
	pis_cst: string | null;
	cofins_cst: string | null;
	unit_of_measure: string | null;
	created_at: Date;
}

function definedOnly<T extends object>(data: T): Partial<T> {
	return Object.fromEntries(
		Object.entries(data).filter(([, v]) => v !== undefined),
	) as Partial<T>;
}

export function productReducer(
	state: Product | undefined,
	event: StoredEvent<ProductEvent>,
): Product | undefined {
	switch (event.type) {
		case "ProductCreated": {
			const d = event.data as ProductCreatedData;
			return {
				id: event.streamId,
				name: d.name,
				description: d.description ?? null,
				price: d.price,
				in_stock: d.in_stock ?? 0,
				stock_by_location: {},
				barcode: d.barcode ?? null,
				sku: d.sku ?? null,
				brand: d.brand ?? null,
				cost_price: d.cost_price ?? null,
				wholesale_price: d.wholesale_price ?? null,
				reorder_level: d.reorder_level ?? null,
				category: d.category ?? null,
				user_uid: event.userUid,
				ncm: d.ncm ?? null,
				cfop: d.cfop ?? null,
				icms_cst: d.icms_cst ?? null,
				pis_cst: d.pis_cst ?? null,
				cofins_cst: d.cofins_cst ?? null,
				unit_of_measure: d.unit_of_measure ?? "UN",
				created_at: event.occurredAt,
			};
		}
		case "ProductUpdated":
			return state
				? { ...state, ...definedOnly(event.data as ProductUpdatedData) }
				: state;
		case "ProductDeleted":
			return undefined;
		default:
			return state;
	}
}

// ── Projeções (estado sempre reconstruído dos eventos) ──────────────────────
function withStock(product: Product, levels: StockLevels): Product {
	const byLoc = levels.get(product.id);
	// Not yet in the ledger (no locations set up): keep the legacy stock count.
	if (!byLoc) return { ...product, stock_by_location: {} };
	const stock_by_location: Record<number, number> = {};
	let total = 0;
	for (const [loc, qty] of byLoc ?? []) {
		stock_by_location[loc] = qty;
		total += qty;
	}
	return { ...product, in_stock: total, stock_by_location };
}

export async function listProducts(userUid: string): Promise<Product[]> {
	return [...(await productMap(userUid)).values()];
}

/** Products with stock levels taken from the stock ledger. */
export async function productMap(
	userUid: string,
): Promise<Map<number, Product>> {
	const [events, levels] = await Promise.all([
		eventStore.readAll<ProductEvent>([STREAM.product], { userUid }),
		getStockLevels(userUid),
	]);
	const map = foldStreams(events, productReducer);
	for (const [id, p] of map) map.set(id, withStock(p, levels));
	return map;
}

/** Products as recorded in their own events (legacy in_stock, no ledger). */
export async function productMapRaw(
	userUid: string,
): Promise<Map<number, Product>> {
	const events = await eventStore.readAll<ProductEvent>([STREAM.product], {
		userUid,
	});
	return foldStreams(events, productReducer);
}

export async function findProductByBarcode(
	userUid: string,
	barcode: string,
): Promise<Product | undefined> {
	const code = barcode.trim();
	if (!code) return undefined;
	for (const p of (await productMap(userUid)).values()) {
		if (p.barcode === code || p.sku === code) return p;
	}
	return undefined;
}

export async function loadProduct(
	id: number,
): Promise<{ state: Product | undefined; version: number }> {
	const events = await eventStore.readStream<ProductEvent>(STREAM.product, id);
	return foldStream(events, productReducer);
}

// ── Comandos ────────────────────────────────────────────────────────────────
export async function createProduct(
	userUid: string,
	data: ProductCreatedData,
	opening?: { locationId: number; actorId?: string },
): Promise<Product> {
	if (data.barcode) {
		const existing = await findProductByBarcode(userUid, data.barcode);
		if (existing) {
			throw new Error(`Barcode ${data.barcode} is already used by "${existing.name}".`);
		}
	}
	const openingQty = opening ? data.in_stock : 0;
	if (opening) data = { ...data, in_stock: 0 };
	const id = await eventStore.nextStreamId(STREAM.product);
	const [stored] = await eventStore.append<ProductEvent>({
		streamType: STREAM.product,
		streamId: id,
		expectedVersion: 0,
		userUid,
		events: [
			{ type: "ProductCreated", data: definedOnly(data) as ProductCreatedData },
		],
	});
	const state = productReducer(undefined, stored as StoredEvent<ProductEvent>);
	if (!state) throw new Error("unreachable: create produced no state");
	if (opening && openingQty > 0) {
		await recordStockMovement(userUid, {
			reason: "initial",
			lines: [
				{
					product_id: id,
					location_id: opening.locationId,
					qty: openingQty,
					unit_cost: data.cost_price,
				},
			],
			ref: { type: "product", id },
			actor_id: opening.actorId,
		});
		return { ...state, in_stock: openingQty, stock_by_location: { [opening.locationId]: openingQty } };
	}
	return state;
}

export async function updateProduct(
	userUid: string,
	id: number,
	data: ProductUpdatedData,
): Promise<Product | undefined> {
	const { state, version } = await loadProduct(id);
	if (!state || state.user_uid !== userUid) return undefined;

	// Stock is changed only through the stock ledger (adjustments, sales, ...).
	const { in_stock: _ignored, ...rest } = data;
	const changes = definedOnly(rest);
	if (changes.barcode) {
		const other = await findProductByBarcode(userUid, changes.barcode);
		if (other && other.id !== id) {
			throw new Error(`Barcode ${changes.barcode} is already used by "${other.name}".`);
		}
	}
	const [stored] = await eventStore.append<ProductEvent>({
		streamType: STREAM.product,
		streamId: id,
		expectedVersion: version,
		userUid,
		events: [{ type: "ProductUpdated", data: changes }],
	});
	const next = productReducer(state, stored as StoredEvent<ProductEvent>);
	return next ? withStock(next, await getStockLevels(userUid)) : next;
}

export async function deleteProduct(
	userUid: string,
	id: number,
): Promise<void> {
	const { state, version } = await loadProduct(id);
	if (!state || state.user_uid !== userUid) return;

	await eventStore.append<ProductEvent>({
		streamType: STREAM.product,
		streamId: id,
		expectedVersion: version,
		userUid,
		events: [{ type: "ProductDeleted", data: {} }],
	});
}
