import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { members, user } from "@/lib/db/schema";

import { type Access, type Module, resolveAccess } from "@/lib/permissions";

export interface Membership extends Access {
	userId: string;
	/** uid all business data is stored under (the owner's user id). */
	businessUid: string;
}

function parseJson<T>(text: string | null): T | null {
	if (!text) return null;
	try {
		return JSON.parse(text) as T;
	} catch {
		return null;
	}
}

/**
 * Ensures the business has an owner: the earliest account becomes owner the
 * first time anyone signs in. Idempotent.
 */
async function ensureOwner(): Promise<string | null> {
	const [owner] = await db
		.select({ user_id: members.user_id })
		.from(members)
		.where(eq(members.role, "owner"))
		.limit(1);
	if (owner) return owner.user_id;

	const [first] = await db
		.select({ id: user.id })
		.from(user)
		.orderBy(asc(user.createdAt))
		.limit(1);
	if (!first) return null;
	await db
		.insert(members)
		.values({ user_id: first.id, role: "owner" })
		.onConflictDoUpdate({ target: members.user_id, set: { role: "owner", active: 1 } });
	return first.id;
}

/** Membership of a signed-in user, or null when they are not (or no longer) a member. */
export async function getMembership(userId: string): Promise<Membership | null> {
	const ownerId = await ensureOwner();
	if (!ownerId) return null;
	const [m] = await db
		.select()
		.from(members)
		.where(eq(members.user_id, userId))
		.limit(1);
	if (!m || m.active !== 1) return null;
	const access = resolveAccess(
		m.role,
		parseJson<Module[]>(m.modules),
		parseJson<number[]>(m.location_ids) ?? (m.location_id !== null ? [m.location_id] : null),
	);
	return { userId, businessUid: ownerId, ...access };
}

/** True when no account exists yet: only then is public sign-up allowed (it creates the owner). */
export async function isFirstSignup(): Promise<boolean> {
	const [row] = await db.select({ n: sql<number>`count(*)` }).from(user);
	return Number(row?.n ?? 0) === 0;
}

/** The business uid (owner's user id), or null before anyone has signed up. */
export async function getBusinessUid(): Promise<string | null> {
	return ensureOwner();
}
