import type { DomainEvent, StoredEvent } from "@finopenpos/event-sourcing";
import { eventStore, STREAM } from "./store";

/**
 * The stock ledger: an append-only log of every stock change. Stock levels,
 * per product and per location, are always derived from it, never stored.
 */
export type StockReason =
	| "initial" // opening balance when a product or location is set up
	| "receive" // goods received from a supplier
	| "sale" // retail sale at a POS
	| "wholesale" // wholesale order delivered
	| "transfer_out" // sent to another location
	| "transfer_in" // received from another location
	| "adjust" // manual correction (count, damage, loss)
	| "return"; // goods returned by a customer

export interface StockLine {
	product_id: number;
	location_id: number;
	/** Signed quantity: positive adds stock, negative removes it. */
	qty: number;
	/** Cost per unit in cents, when known (receiving). */
	unit_cost?: number;
}

export interface StockMovedData {
	reason: StockReason;
	lines: StockLine[];
	/** What caused it, e.g. { type: "order", id: 12 }. */
	ref?: { type: string; id: number };
	note?: string;
	/** Who did it (user id of the signed-in person). */
	actor_id?: string;
}

export type StockEvent = DomainEvent<"StockMoved", StockMovedData>;

export interface StockMovement extends StockMovedData {
	id: number;
	occurred_at: Date;
}

async function readStock(businessUid: string): Promise<StoredEvent<StockEvent>[]> {
	return eventStore.readAll<StockEvent>([STREAM.stock], { userUid: businessUid });
}

/** Records one stock movement (one or more lines). Lines with qty 0 are dropped. */
export async function recordStockMovement(
	businessUid: string,
	data: StockMovedData,
	occurredAt?: Date,
): Promise<StockMovement | null> {
	const lines = data.lines.filter((l) => l.qty !== 0);
	if (lines.length === 0) return null;
	const id = await eventStore.nextStreamId(STREAM.stock);
	const [stored] = await eventStore.append<StockEvent>({
		streamType: STREAM.stock,
		streamId: id,
		expectedVersion: 0,
		userUid: businessUid,
		occurredAt,
		events: [{ type: "StockMoved", data: { ...data, lines } }],
	});
	return { id, ...(stored.data as StockMovedData), occurred_at: stored.occurredAt };
}

/** Stock on hand: product id → location id → quantity. */
export type StockLevels = Map<number, Map<number, number>>;

export function foldStockLevels(events: StoredEvent<StockEvent>[]): StockLevels {
	const levels: StockLevels = new Map();
	for (const e of events) {
		for (const l of (e.data as StockMovedData).lines) {
			let byLoc = levels.get(l.product_id);
			if (!byLoc) {
				byLoc = new Map();
				levels.set(l.product_id, byLoc);
			}
			byLoc.set(l.location_id, (byLoc.get(l.location_id) ?? 0) + l.qty);
		}
	}
	return levels;
}

export async function getStockLevels(businessUid: string): Promise<StockLevels> {
	return foldStockLevels(await readStock(businessUid));
}

export function totalStock(levels: StockLevels, productId: number): number {
	let sum = 0;
	for (const q of levels.get(productId)?.values() ?? []) sum += q;
	return sum;
}

export function stockAt(
	levels: StockLevels,
	productId: number,
	locationId: number,
): number {
	return levels.get(productId)?.get(locationId) ?? 0;
}

/** Movement history, newest first; optionally for one product and/or location. */
export async function listStockMovements(
	businessUid: string,
	filter: { productId?: number; locationId?: number; limit?: number } = {},
): Promise<StockMovement[]> {
	const events = await readStock(businessUid);
	const out: StockMovement[] = [];
	for (let i = events.length - 1; i >= 0; i--) {
		const e = events[i];
		const d = e.data as StockMovedData;
		const lines = d.lines.filter(
			(l) =>
				(filter.productId === undefined || l.product_id === filter.productId) &&
				(filter.locationId === undefined || l.location_id === filter.locationId),
		);
		if (lines.length === 0) continue;
		out.push({ id: e.streamId, ...d, lines, occurred_at: e.occurredAt });
		if (filter.limit && out.length >= filter.limit) break;
	}
	return out;
}
