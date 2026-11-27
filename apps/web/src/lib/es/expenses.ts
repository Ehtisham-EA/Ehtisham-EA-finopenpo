import type { DomainEvent, StoredEvent } from "@finopenpos/event-sourcing";
import { foldStream, foldStreams } from "@finopenpos/event-sourcing";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/permissions";
import { eventStore, STREAM } from "./store";

export { EXPENSE_CATEGORIES, type ExpenseCategory };

export interface ExpenseCreatedData {
	location_id: number;
	category: ExpenseCategory;
	amount: number;
	description?: string;
	/** The date the cost applies to (ISO date); defaults to today. */
	date?: string;
	/** Monthly recurring charge (rent, payroll, ...). */
	recurring?: boolean;
	/**
	 * Till paid-out, submitted by a cashier: created "pending" and excluded
	 * from the P&L until an owner/finance login approves it.
	 */
	status?: "approved" | "pending";
	submitted_by?: string;
	/** Cash-book transaction this was moved from (one-time migration). */
	legacy_transaction_id?: number;
}

export interface ExpenseDecidedData {
	status: "approved" | "rejected";
	decided_by: string;
}

export type ExpenseEvent =
	| DomainEvent<"ExpenseCreated", ExpenseCreatedData>
	| DomainEvent<"ExpenseDecided", ExpenseDecidedData>;

export interface Expense {
	id: number;
	location_id: number;
	category: ExpenseCategory;
	amount: number;
	description: string | null;
	date: string;
	recurring: boolean;
	status: "approved" | "pending" | "rejected";
	submitted_by: string | null;
	legacy_transaction_id: number | null;
	created_at: Date;
}

export function expenseReducer(state: Expense | undefined, e: StoredEvent<ExpenseEvent>): Expense | undefined {
	if (e.type === "ExpenseCreated") {
		const d = e.data as ExpenseCreatedData;
		return {
			id: e.streamId,
			location_id: d.location_id,
			category: d.category,
			amount: d.amount,
			description: d.description ?? null,
			date: d.date ?? e.occurredAt.toISOString().slice(0, 10),
			recurring: d.recurring ?? false,
			status: d.status ?? "approved",
			submitted_by: d.submitted_by ?? null,
			legacy_transaction_id: d.legacy_transaction_id ?? null,
			created_at: e.occurredAt,
		};
	}
	if (e.type === "ExpenseDecided" && state) {
		return { ...state, status: (e.data as ExpenseDecidedData).status };
	}
	return state;
}

export async function listExpenses(
	uid: string,
	filter: { locationIds?: number[]; status?: Expense["status"]; since?: Date } = {},
): Promise<Expense[]> {
	const events = await eventStore.readAll<ExpenseEvent>([STREAM.expense], { userUid: uid });
	const map = foldStreams(events, expenseReducer);
	let list = [...map.values()];
	if (filter.locationIds) list = list.filter((e) => filter.locationIds!.includes(e.location_id));
	if (filter.status) list = list.filter((e) => e.status === filter.status);
	if (filter.since) list = list.filter((e) => e.created_at >= filter.since!);
	return list.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
}

export async function createExpense(uid: string, data: ExpenseCreatedData, occurredAt?: Date): Promise<Expense> {
	const id = await eventStore.nextStreamId(STREAM.expense);
	const [stored] = await eventStore.append<ExpenseEvent>({
		streamType: STREAM.expense,
		streamId: id,
		expectedVersion: 0,
		userUid: uid,
		occurredAt,
		events: [{ type: "ExpenseCreated", data }],
	});
	return expenseReducer(undefined, stored as StoredEvent<ExpenseEvent>)!;
}

export async function decideExpense(
	uid: string,
	id: number,
	status: "approved" | "rejected",
	decidedBy: string,
): Promise<Expense | undefined> {
	const { state, version } = foldStream(await eventStore.readStream<ExpenseEvent>(STREAM.expense, id), expenseReducer);
	if (!state || state.status !== "pending") return state;
	const [stored] = await eventStore.append<ExpenseEvent>({
		streamType: STREAM.expense,
		streamId: id,
		expectedVersion: version,
		userUid: uid,
		events: [{ type: "ExpenseDecided", data: { status, decided_by: decidedBy } }],
	});
	return expenseReducer(state, stored as StoredEvent<ExpenseEvent>);
}

/**
 * Creates this month's instance of every recurring expense (rent, payroll,
 * ...) that doesn't have one yet, by matching on location+category+amount+
 * description for the current month. Called once at boot; idempotent.
 */
export async function materialiseRecurringExpenses(uid: string): Promise<number> {
	const all = await listExpenses(uid);
	const recurringTemplates = new Map<string, Expense>();
	for (const e of all) {
		if (!e.recurring) continue;
		const key = `${e.location_id}|${e.category}|${e.description ?? ""}`;
		const existing = recurringTemplates.get(key);
		if (!existing || e.created_at > existing.created_at) recurringTemplates.set(key, e);
	}
	const thisMonth = new Date().toISOString().slice(0, 7);
	let created = 0;
	for (const tmpl of recurringTemplates.values()) {
		if (tmpl.date.slice(0, 7) === thisMonth) continue; // already has this month's instance
		await createExpense(uid, {
			location_id: tmpl.location_id,
			category: tmpl.category,
			amount: tmpl.amount,
			description: tmpl.description ?? undefined,
			date: `${thisMonth}-01`,
			recurring: true,
		});
		created++;
	}
	return created;
}
