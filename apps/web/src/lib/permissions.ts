/**
 * Who can do what, and where.
 *
 * Access = a role + a set of modules + a location scope. The fixed roles are
 * presets; an Admin's modules and locations are chosen by the Owner. Shared by
 * the server (enforcement) and the browser (what to show).
 */
export const ROLES = ["owner", "admin", "finance", "operations", "cashier"] as const;
export type Role = (typeof ROLES)[number];

export const MODULES = [
	"pos", // ring up sales at the till
	"sales", // sales figures, orders, sales per shop
	"financials", // P&L, cash book, expenses
	"receivables", // what wholesale customers owe
	"payables", // what is owed to suppliers
	"inventory", // products, stock per location, receiving, transfers, corrections
	"customers", // customer accounts
	"settings", // locations, payment methods
	"users", // add/remove staff and admins, set their access
] as const;
export type Module = (typeof MODULES)[number];

/** Modules each fixed role gets. Admin's list is chosen per person by the Owner. */
export const ROLE_MODULES: Record<Exclude<Role, "admin">, Module[]> = {
	owner: ["sales", "financials", "receivables", "payables", "inventory", "customers", "settings", "users"],
	finance: ["sales", "financials", "receivables", "payables", "customers"],
	operations: ["inventory"],
	cashier: ["pos"],
};

/** Modules an Owner may grant an Admin (never the till: admins don't ring up sales). */
export const ADMIN_GRANTABLE: Module[] = ROLE_MODULES.owner;

export interface Access {
	role: Role;
	modules: Module[];
	/** null = every location. */
	locationIds: number[] | null;
}

/** Normalises stored values into effective access for a role. */
export function resolveAccess(
	role: string,
	storedModules: Module[] | null,
	storedLocations: number[] | null,
): Access {
	const r = (ROLES as readonly string[]).includes(role) ? (role as Role) : "cashier";
	if (r === "owner") return { role: r, modules: ROLE_MODULES.owner, locationIds: null };
	if (r === "admin") {
		const modules = (storedModules ?? []).filter((m) => ADMIN_GRANTABLE.includes(m));
		return { role: r, modules, locationIds: storedLocations };
	}
	if (r === "cashier") {
		// a cashier works at exactly one shop
		return { role: r, modules: ROLE_MODULES.cashier, locationIds: storedLocations?.slice(0, 1) ?? [] };
	}
	return { role: r, modules: ROLE_MODULES[r], locationIds: storedLocations };
}

export function can(access: Pick<Access, "modules"> | null | undefined, ...anyOf: Module[]): boolean {
	return !!access && anyOf.some((m) => access.modules.includes(m));
}

export function inScope(access: Pick<Access, "locationIds">, locationId: number | null | undefined): boolean {
	if (access.locationIds === null) return true;
	return locationId !== null && locationId !== undefined && access.locationIds.includes(locationId);
}

/** Operating-expense categories for per-shop expenses (client-safe constant). */
export const EXPENSE_CATEGORIES = [
	"rent",
	"payroll",
	"utilities",
	"supplies",
	"transport",
	"maintenance",
	"marketing",
	"other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
