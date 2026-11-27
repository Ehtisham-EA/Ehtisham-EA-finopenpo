import type { DomainEvent, StoredEvent } from "@finopenpos/event-sourcing";
import { foldStream, foldStreams } from "@finopenpos/event-sourcing";
import { eventStore, STREAM } from "./store";

export interface PurchaseLine {
	product_id: number;
	quantity: number;
	/** Unit cost in cents, as paid this time (updates the product's cost price). */
	unit_cost: number;
}

export interface PurchaseReceivedData {
	supplier_id: number;
	location_id: number;
	lines: PurchaseLine[];
	/** "paid" settles immediately; "credit" creates a payable due on due_date. */
	terms: "paid" | "credit";
	due_date?: string; // ISO date, credit only
	reference?: string; // supplier invoice/delivery note number
	note?: string;
	actor_id?: string;
}

export interface PurchasePaymentRecordedData {
	amount: number;
	paid_at?: string;
	actor_id?: string;
}

export type PurchaseEvent =
	| DomainEvent<"PurchaseReceived", PurchaseReceivedData>
	| DomainEvent<"PurchasePaymentRecorded", PurchasePaymentRecordedData>;

export interface Purchase {
	id: number;
	supplier_id: number;
	location_id: number;
	lines: PurchaseLine[];
	total: number;
	terms: "paid" | "credit";
	due_date: string | null;
	reference: string | null;
	note: string | null;
	created_at: Date;
	amount_paid: number;
}

export function purchaseReducer(state: Purchase | undefined, e: StoredEvent<PurchaseEvent>): Purchase | undefined {
	if (e.type === "PurchaseReceived") {
		const d = e.data as PurchaseReceivedData;
		return {
			id: e.streamId,
			supplier_id: d.supplier_id,
			location_id: d.location_id,
			lines: d.lines,
			total: d.lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0),
			terms: d.terms,
			due_date: d.due_date ?? null,
			reference: d.reference ?? null,
			note: d.note ?? null,
			created_at: e.occurredAt,
			amount_paid: d.terms === "paid" ? d.lines.reduce((s, l) => s + l.quantity * l.unit_cost, 0) : 0,
		};
	}
	if (e.type === "PurchasePaymentRecorded" && state) {
		return { ...state, amount_paid: state.amount_paid + (e.data as PurchasePaymentRecordedData).amount };
	}
	return state;
}

export type PayableStatus = "paid" | "unpaid" | "partly_paid" | "overdue";

export function payableStatus(p: Purchase): PayableStatus {
	if (p.terms === "paid" || p.amount_paid >= p.total) return "paid";
	if (p.due_date && new Date(p.due_date) < new Date()) return "overdue";
	return p.amount_paid > 0 ? "partly_paid" : "unpaid";
}

export async function purchaseMap(uid: string): Promise<Map<number, Purchase>> {
	return foldStreams(await eventStore.readAll<PurchaseEvent>([STREAM.purchase], { userUid: uid }), purchaseReducer);
}

export async function listPurchases(uid: string): Promise<Purchase[]> {
	return [...(await purchaseMap(uid)).values()].sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
}

/** Unpaid or partly-paid credit purchases — what is owed to suppliers. */
export async function listPayables(uid: string): Promise<Purchase[]> {
	return (await listPurchases(uid)).filter((p) => p.terms === "credit" && payableStatus(p) !== "paid");
}

/**
 * Records a delivery from a supplier: adds stock to the receiving location
 * and, if bought on credit, opens a payable. Also updates each product's
 * cost price to what was actually paid this time.
 */
export async function receivePurchase(
	uid: string,
	data: PurchaseReceivedData,
): Promise<Purchase> {
	const id = await eventStore.nextStreamId(STREAM.purchase);
	const [stored] = await eventStore.append<PurchaseEvent>({
		streamType: STREAM.purchase,
		streamId: id,
		expectedVersion: 0,
		userUid: uid,
		events: [{ type: "PurchaseReceived", data }],
	});
	const { recordStockMovement } = await import("./stock");
	await recordStockMovement(uid, {
		reason: "receive",
		lines: data.lines.map((l) => ({ product_id: l.product_id, location_id: data.location_id, qty: l.quantity, unit_cost: l.unit_cost })),
		ref: { type: "purchase", id },
		actor_id: data.actor_id,
	});
	const { updateProduct } = await import("./products");
	for (const l of data.lines) {
		await updateProduct(uid, l.product_id, { cost_price: l.unit_cost }).catch(() => undefined);
	}
	return purchaseReducer(undefined, stored as StoredEvent<PurchaseEvent>)!;
}

export async function loadPurchase(id: number): Promise<{ state: Purchase | undefined; version: number }> {
	return foldStream(await eventStore.readStream<PurchaseEvent>(STREAM.purchase, id), purchaseReducer);
}

export async function recordPurchasePayment(
	uid: string,
	id: number,
	amount: number,
	actorId?: string,
): Promise<Purchase | undefined> {
	const { state, version } = await loadPurchase(id);
	if (!state) return undefined;
	const [stored] = await eventStore.append<PurchaseEvent>({
		streamType: STREAM.purchase,
		streamId: id,
		expectedVersion: version,
		userUid: uid,
		events: [{ type: "PurchasePaymentRecorded", data: { amount, actor_id: actorId } }],
	});
	return purchaseReducer(state, stored as StoredEvent<PurchaseEvent>);
}
