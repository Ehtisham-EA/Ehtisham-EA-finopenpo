import type { DomainEvent, StoredEvent } from "@finopenpos/event-sourcing";
import { foldStream, foldStreams } from "@finopenpos/event-sourcing";
import { eventStore, STREAM } from "./store";

export interface SupplierData {
	name: string;
	contact_name?: string;
	phone?: string;
	email?: string;
	/** Default days to pay goods bought on credit. */
	payment_terms_days?: number;
	notes?: string;
}

export type SupplierEvent =
	| DomainEvent<"SupplierCreated", SupplierData>
	| DomainEvent<"SupplierUpdated", Partial<SupplierData> & { active?: boolean }>;

export interface Supplier {
	id: number;
	name: string;
	contact_name: string | null;
	phone: string | null;
	email: string | null;
	payment_terms_days: number | null;
	notes: string | null;
	active: boolean;
	created_at: Date;
}

export function supplierReducer(state: Supplier | undefined, e: StoredEvent<SupplierEvent>): Supplier | undefined {
	if (e.type === "SupplierCreated") {
		const d = e.data as SupplierData;
		return {
			id: e.streamId,
			name: d.name,
			contact_name: d.contact_name ?? null,
			phone: d.phone ?? null,
			email: d.email ?? null,
			payment_terms_days: d.payment_terms_days ?? null,
			notes: d.notes ?? null,
			active: true,
			created_at: e.occurredAt,
		};
	}
	if (e.type === "SupplierUpdated" && state) {
		const d = Object.fromEntries(Object.entries(e.data).filter(([, v]) => v !== undefined));
		return { ...state, ...d } as Supplier;
	}
	return state;
}

export async function supplierMap(uid: string): Promise<Map<number, Supplier>> {
	return foldStreams(await eventStore.readAll<SupplierEvent>([STREAM.supplier], { userUid: uid }), supplierReducer);
}

export async function listSuppliers(uid: string): Promise<Supplier[]> {
	return [...(await supplierMap(uid)).values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function createSupplier(uid: string, data: SupplierData): Promise<Supplier> {
	const id = await eventStore.nextStreamId(STREAM.supplier);
	const [stored] = await eventStore.append<SupplierEvent>({
		streamType: STREAM.supplier,
		streamId: id,
		expectedVersion: 0,
		userUid: uid,
		events: [{ type: "SupplierCreated", data }],
	});
	return supplierReducer(undefined, stored as StoredEvent<SupplierEvent>)!;
}

export async function updateSupplier(
	uid: string,
	id: number,
	data: Partial<SupplierData> & { active?: boolean },
): Promise<Supplier | undefined> {
	const events = await eventStore.readStream<SupplierEvent>(STREAM.supplier, id);
	const { state, version } = foldStream(events, supplierReducer);
	if (!state || events[0]?.userUid !== uid) return undefined;
	const [stored] = await eventStore.append<SupplierEvent>({
		streamType: STREAM.supplier,
		streamId: id,
		expectedVersion: version,
		userUid: uid,
		events: [{ type: "SupplierUpdated", data }],
	});
	return supplierReducer(state, stored as StoredEvent<SupplierEvent>);
}
