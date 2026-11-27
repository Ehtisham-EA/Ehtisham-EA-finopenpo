import type { DomainEvent, StoredEvent } from "@finopenpos/event-sourcing";
import { foldStream, foldStreams } from "@finopenpos/event-sourcing";
import { eventStore, STREAM } from "./store";

/** A stock-holding place: a warehouse or a shop. */
export type LocationKind = "warehouse" | "shop";

export interface LocationCreatedData {
	name: string;
	kind: LocationKind;
	address?: string;
}
export type LocationUpdatedData = Partial<LocationCreatedData> & {
	active?: boolean;
};

export type LocationEvent =
	| DomainEvent<"LocationCreated", LocationCreatedData>
	| DomainEvent<"LocationUpdated", LocationUpdatedData>;

export interface Location {
	id: number;
	name: string;
	kind: LocationKind;
	address: string | null;
	active: boolean;
	created_at: Date;
}

export function locationReducer(
	state: Location | undefined,
	event: StoredEvent<LocationEvent>,
): Location | undefined {
	switch (event.type) {
		case "LocationCreated": {
			const d = event.data as LocationCreatedData;
			return {
				id: event.streamId,
				name: d.name,
				kind: d.kind,
				address: d.address ?? null,
				active: true,
				created_at: event.occurredAt,
			};
		}
		case "LocationUpdated": {
			if (!state) return state;
			const d = event.data as LocationUpdatedData;
			return {
				...state,
				...(d.name !== undefined ? { name: d.name } : {}),
				...(d.kind !== undefined ? { kind: d.kind } : {}),
				...(d.address !== undefined ? { address: d.address } : {}),
				...(d.active !== undefined ? { active: d.active } : {}),
			};
		}
		default:
			return state;
	}
}

export async function locationMap(
	businessUid: string,
): Promise<Map<number, Location>> {
	const events = await eventStore.readAll<LocationEvent>([STREAM.location], {
		userUid: businessUid,
	});
	return foldStreams(events, locationReducer);
}

/** Locations sorted warehouses first, then shops, by name. */
export async function listLocations(businessUid: string): Promise<Location[]> {
	const all = [...(await locationMap(businessUid)).values()];
	return all.sort(
		(a, b) =>
			(a.kind === b.kind ? 0 : a.kind === "warehouse" ? -1 : 1) ||
			a.name.localeCompare(b.name),
	);
}

export async function createLocation(
	businessUid: string,
	data: LocationCreatedData,
): Promise<Location> {
	const id = await eventStore.nextStreamId(STREAM.location);
	const [stored] = await eventStore.append<LocationEvent>({
		streamType: STREAM.location,
		streamId: id,
		expectedVersion: 0,
		userUid: businessUid,
		events: [{ type: "LocationCreated", data }],
	});
	const state = locationReducer(undefined, stored as StoredEvent<LocationEvent>);
	if (!state) throw new Error("unreachable: create produced no state");
	return state;
}

export async function updateLocation(
	businessUid: string,
	id: number,
	data: LocationUpdatedData,
): Promise<Location | undefined> {
	const events = await eventStore.readStream<LocationEvent>(STREAM.location, id);
	const { state, version } = foldStream(events, locationReducer);
	if (!state || events[0]?.userUid !== businessUid) return undefined;
	const changes = Object.fromEntries(
		Object.entries(data).filter(([, v]) => v !== undefined),
	) as LocationUpdatedData;
	const [stored] = await eventStore.append<LocationEvent>({
		streamType: STREAM.location,
		streamId: id,
		expectedVersion: version,
		userUid: businessUid,
		events: [{ type: "LocationUpdated", data: changes }],
	});
	return locationReducer(state, stored as StoredEvent<LocationEvent>);
}
