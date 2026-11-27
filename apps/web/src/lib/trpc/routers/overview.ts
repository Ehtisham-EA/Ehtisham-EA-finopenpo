import { z } from "zod/v4";
import {
	listExpenses,
	listLocations,
	listPayables,
	listStockMovements,
	orderMap,
	payableStatus,
	productMap,
} from "@/lib/es";
import { accessOf, protectedProcedure, router, scopeOf } from "../init";

const money = z.number();

const locationSales = z.object({
	locationId: z.number().nullable(),
	name: z.string(),
	kind: z.enum(["shop", "warehouse", "unassigned"]),
	orders: z.number(),
	revenue: money,
	cogs: money,
	grossProfit: money,
});

const overviewSchema = z.object({
	role: z.string(),
	periodDays: z.number(),
	locations: z.array(z.object({ id: z.number(), name: z.string(), kind: z.enum(["shop", "warehouse"]) })),
	sales: z
		.object({
			perLocation: z.array(locationSales),
			total: locationSales.omit({ locationId: true, name: true, kind: true }),
			daily: z.array(z.object({ date: z.string(), revenue: money })),
		})
		.nullable(),
	profitAndLoss: z
		.object({
			revenue: money,
			cogs: money,
			grossProfit: money,
			expenses: money,
			netProfit: money,
		})
		.nullable(),
	expenses: z
		.array(z.object({ id: z.number(), date: z.string(), description: z.string().nullable(), category: z.string(), amount: money, locationName: z.string() }))
		.nullable(),
	pendingPaidOuts: z.number().nullable(),
	stock: z
		.object({
			perLocation: z.array(z.object({ locationId: z.number(), name: z.string(), kind: z.enum(["shop", "warehouse"]), units: z.number(), valueAtCost: money, lowStockItems: z.number() })),
			lowStock: z.array(z.object({ productId: z.number(), name: z.string(), locationId: z.number(), locationName: z.string(), qty: z.number(), reorderLevel: z.number() })),
			recentMovements: z.array(z.object({ id: z.number(), reason: z.string(), date: z.date(), units: z.number(), locations: z.array(z.string()), note: z.string().nullable() })),
		})
		.nullable(),
	/** Present (as "not built yet") when the caller has these modules. */
	receivables: z.object({ available: z.boolean() }).nullable(),
	payables: z
		.object({
			available: z.boolean(),
			totalOwed: money,
			overdueCount: z.number(),
			overdueAmount: money,
		})
		.nullable(),
});

export const overviewRouter = router({
	/** Everything the signed-in person's dashboard shows, limited to their modules and locations. */
	get: protectedProcedure
		.meta({ openapi: { method: "GET", path: "/overview", tags: ["Overview"], summary: "Role-scoped dashboard data" } })
		.input(z.object({ days: z.number().int().min(1).max(366).default(30) }))
		.output(overviewSchema)
		.query(async ({ ctx, input }) => {
			const uid = ctx.user.id;
			const access = accessOf(ctx);
			const has = (m: string) => access.modules.includes(m as never);
			const scope = scopeOf(ctx);
			const since = new Date(Date.now() - input.days * 86_400_000);

			const allLocations = await listLocations(uid);
			const locations = allLocations.filter((l) => !scope || scope.has(l.id));
			const products = await productMap(uid);

			// ── Sales (per location + combined), gross profit at current cost price ──
			let sales: z.infer<typeof overviewSchema>["sales"] = null;
			let pnlBase: { revenue: number; cogs: number } | null = null;
			if (has("sales") || has("financials")) {
				const orders = [...(await orderMap(uid)).values()].filter(
					(o) => o.created_at >= since && o.status !== "cancelled" && (!scope || (o.location_id !== null && scope.has(o.location_id))),
				);
				const rows = new Map<number | null, z.infer<typeof locationSales>>();
				for (const l of locations) {
					if (l.kind === "shop") rows.set(l.id, { locationId: l.id, name: l.name, kind: l.kind, orders: 0, revenue: 0, cogs: 0, grossProfit: 0 });
				}
				const daily = new Map<string, number>();
				for (const o of orders) {
					let row = rows.get(o.location_id);
					if (!row) {
						const loc = allLocations.find((l) => l.id === o.location_id);
						row = loc
							? { locationId: loc.id, name: loc.name, kind: loc.kind, orders: 0, revenue: 0, cogs: 0, grossProfit: 0 }
							: { locationId: null, name: "Before locations", kind: "unassigned", orders: 0, revenue: 0, cogs: 0, grossProfit: 0 };
						rows.set(o.location_id, row);
					}
					const cogs = o.items.reduce((s, i) => s + i.quantity * (products.get(i.product_id)?.cost_price ?? 0), 0);
					row.orders += 1;
					row.revenue += o.total_amount;
					row.cogs += cogs;
					row.grossProfit = row.revenue - row.cogs;
					const day = o.created_at.toISOString().slice(0, 10);
					daily.set(day, (daily.get(day) ?? 0) + o.total_amount);
				}
				const perLocation = [...rows.values()];
				const total = perLocation.reduce(
					(t, r) => ({ orders: t.orders + r.orders, revenue: t.revenue + r.revenue, cogs: t.cogs + r.cogs, grossProfit: t.grossProfit + r.grossProfit }),
					{ orders: 0, revenue: 0, cogs: 0, grossProfit: 0 },
				);
				pnlBase = { revenue: total.revenue, cogs: total.cogs };
				if (has("sales")) {
					sales = {
						perLocation,
						total,
						daily: [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, revenue]) => ({ date, revenue })),
					};
				}
			}

			// ── Per-shop expenses + P&L ──
			let expenses: z.infer<typeof overviewSchema>["expenses"] = null;
			let profitAndLoss: z.infer<typeof overviewSchema>["profitAndLoss"] = null;
			let pendingPaidOuts: number | null = null;
			if (has("financials")) {
				const names = new Map(allLocations.map((l) => [l.id, l.name]));
				const approved = await listExpenses(uid, {
					locationIds: scope ? [...scope] : undefined,
					status: "approved",
					since,
				});
				const expensesTotal = approved.reduce((s, e) => s + e.amount, 0);
				expenses = approved
					.slice(0, 20)
					.map((e) => ({ id: e.id, date: e.date, description: e.description, category: e.category, amount: e.amount, locationName: names.get(e.location_id) ?? "—" }));
				const pending = await listExpenses(uid, { locationIds: scope ? [...scope] : undefined, status: "pending" });
				pendingPaidOuts = pending.length;
				const base = pnlBase ?? { revenue: 0, cogs: 0 };
				profitAndLoss = {
					revenue: base.revenue,
					cogs: base.cogs,
					grossProfit: base.revenue - base.cogs,
					expenses: expensesTotal,
					netProfit: base.revenue - base.cogs - expensesTotal,
				};
			}

			// ── Stock ──
			let stock: z.infer<typeof overviewSchema>["stock"] = null;
			if (has("inventory")) {
				const perLocation = locations.map((l) => ({ locationId: l.id, name: l.name, kind: l.kind, units: 0, valueAtCost: 0, lowStockItems: 0 }));
				const lowStock: NonNullable<z.infer<typeof overviewSchema>["stock"]>["lowStock"] = [];
				for (const p of products.values()) {
					for (const row of perLocation) {
						const qty = p.stock_by_location[row.locationId] ?? 0;
						row.units += qty;
						row.valueAtCost += qty * (p.cost_price ?? 0);
						if (p.reorder_level !== null && qty <= p.reorder_level) {
							row.lowStockItems += 1;
							lowStock.push({ productId: p.id, name: p.name, locationId: row.locationId, locationName: row.name, qty, reorderLevel: p.reorder_level });
						}
					}
				}
				lowStock.sort((a, b) => a.qty - b.qty);
				const names = new Map(allLocations.map((l) => [l.id, l.name]));
				const movements = await listStockMovements(uid, { limit: 200 });
				const recentMovements = movements
					.map((m) => ({ ...m, lines: m.lines.filter((ln) => !scope || scope.has(ln.location_id)) }))
					.filter((m) => m.lines.length > 0)
					.slice(0, 15)
					.map((m) => ({
						id: m.id,
						reason: m.reason,
						date: m.occurred_at,
						units: m.lines.reduce((s, ln) => s + ln.qty, 0),
						locations: [...new Set(m.lines.map((ln) => names.get(ln.location_id) ?? `#${ln.location_id}`))],
						note: m.note ?? null,
					}));
				stock = { perLocation, lowStock: lowStock.slice(0, 30), recentMovements };
			}

			return {
				role: access.role,
				periodDays: input.days,
				locations: locations.map((l) => ({ id: l.id, name: l.name, kind: l.kind })),
				sales,
				profitAndLoss,
				stock,
				expenses,
				pendingPaidOuts,
				receivables: has("receivables") ? { available: false } : null,
				payables: has("payables")
					? await (async () => {
							const owed = await listPayables(uid);
							const scoped = scope ? owed.filter((p) => scope.has(p.location_id)) : owed;
							const overdue = scoped.filter((p) => payableStatus(p) === "overdue");
							return {
								available: true,
								totalOwed: scoped.reduce((s, p) => s + (p.total - p.amount_paid), 0),
								overdueCount: overdue.length,
								overdueAmount: overdue.reduce((s, p) => s + (p.total - p.amount_paid), 0),
							};
						})()
					: null,
			};
		}),
});
