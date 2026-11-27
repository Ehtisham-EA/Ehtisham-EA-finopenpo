"use client";

import { Badge } from "@finopenpos/ui/components/badge";
import { Button } from "@finopenpos/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@finopenpos/ui/components/card";
import { Skeleton } from "@finopenpos/ui/components/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@finopenpos/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useTRPC } from "@/lib/trpc/client";
import type { RouterOutputs } from "@/lib/trpc/router";
import { formatCurrency } from "@/lib/utils";

type Overview = RouterOutputs["overview"]["get"];
const PERIODS = [7, 30, 90] as const;

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
	return (
		<Card>
			<CardHeader className="pb-2">
				<CardDescription>{label}</CardDescription>
				<CardTitle className={`text-2xl tabular-nums ${tone === "good" ? "text-emerald-600" : tone === "bad" ? "text-red-600" : ""}`}>{value}</CardTitle>
			</CardHeader>
		</Card>
	);
}

export default function DashboardPage() {
	const trpc = useTRPC();
	const router = useRouter();
	const t = useTranslations("overview");
	const locale = useLocale();
	const money = (c: number) => formatCurrency(c, locale);
	const [days, setDays] = useState<number>(30);
	const { data: me } = useQuery(trpc.staff.me.queryOptions());
	const isCashier = me?.role === "cashier";
	const { data, isLoading } = useQuery({ ...trpc.overview.get.queryOptions({ days }), enabled: !!me && !isCashier });

	// Cashiers have one screen: the till.
	useEffect(() => {
		if (isCashier) router.replace("/admin/pos");
	}, [isCashier, router]);

	if (!me || isCashier || isLoading || !data) {
		return (
			<div className="grid gap-4 md:grid-cols-3">
				<Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" />
				<Skeleton className="h-64 md:col-span-3" />
			</div>
		);
	}

	const scopeLabel = me.locationIds === null ? t("allLocations") : data.locations.map((l) => l.name).join(", ");
	const finance = me.role === "finance";
	const sections = finance
		? [<MoneyOwed key="owed" data={data} t={t} money={money} />, <Expenses key="exp" data={data} t={t} money={money} />, <Sales key="sales" data={data} t={t} money={money} />, <Pnl key="pnl" data={data} t={t} money={money} scoped={me.locationIds !== null} />]
		: [<Sales key="sales" data={data} t={t} money={money} />, <Pnl key="pnl" data={data} t={t} money={money} scoped={me.locationIds !== null} />, <MoneyOwed key="owed" data={data} t={t} money={money} />, <Stock key="stock" data={data} t={t} money={money} />, <Expenses key="exp" data={data} t={t} money={money} />];

	return (
		<div className="grid gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h2 className="text-xl font-semibold">{t(`title_${me.role}` as "title_owner", { name: me.name })}</h2>
					<p className="text-sm text-muted-foreground">{scopeLabel}</p>
				</div>
				{(data.sales || data.profitAndLoss) && (
					<div className="flex gap-1">
						{PERIODS.map((p) => (
							<Button key={p} size="sm" variant={days === p ? "default" : "outline"} onClick={() => setDays(p)}>
								{t("lastDays", { days: p })}
							</Button>
						))}
					</div>
				)}
			</div>
			{sections}
			{me.modules.includes("users") && (
				<Card>
					<CardHeader className="flex flex-row items-center justify-between">
						<div>
							<CardTitle>{t("team")}</CardTitle>
							<CardDescription>{t("teamHint")}</CardDescription>
						</div>
						<Button asChild variant="outline"><Link href="/admin/staff">{t("manageTeam")}</Link></Button>
					</CardHeader>
				</Card>
			)}
		</div>
	);
}

type T = ReturnType<typeof useTranslations<"overview">>;

function Sales({ data, t, money }: { data: Overview; t: T; money: (c: number) => string }) {
	if (!data.sales) return null;
	const { total, perLocation } = data.sales;
	const max = Math.max(1, ...perLocation.map((r) => r.revenue));
	return (
		<>
			<div className="grid gap-4 sm:grid-cols-3">
				<Kpi label={t("revenue")} value={money(total.revenue)} />
				<Kpi label={t("sales")} value={String(total.orders)} />
				<Kpi label={t("grossProfit")} value={money(total.grossProfit)} tone={total.grossProfit >= 0 ? "good" : "bad"} />
			</div>
			<Card>
				<CardHeader>
					<CardTitle>{t("salesPerShop")}</CardTitle>
					<CardDescription>{t("salesPerShopHint", { days: data.periodDays })}</CardDescription>
				</CardHeader>
				<CardContent>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>{t("location")}</TableHead>
								<TableHead className="w-1/3" />
								<TableHead className="text-right">{t("sales")}</TableHead>
								<TableHead className="text-right">{t("revenue")}</TableHead>
								<TableHead className="hidden text-right sm:table-cell">{t("grossProfit")}</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{perLocation.map((r) => (
								<TableRow key={r.locationId ?? "none"}>
									<TableCell className="font-medium">{r.kind === "unassigned" ? t("beforeLocations") : r.name}</TableCell>
									<TableCell><div className="h-2 rounded bg-primary/70" style={{ width: `${(r.revenue / max) * 100}%` }} /></TableCell>
									<TableCell className="text-right tabular-nums">{r.orders}</TableCell>
									<TableCell className="text-right tabular-nums">{money(r.revenue)}</TableCell>
									<TableCell className="hidden text-right tabular-nums sm:table-cell">{money(r.grossProfit)}</TableCell>
								</TableRow>
							))}
							<TableRow className="font-semibold">
								<TableCell>{t("combined")}</TableCell>
								<TableCell />
								<TableCell className="text-right tabular-nums">{total.orders}</TableCell>
								<TableCell className="text-right tabular-nums">{money(total.revenue)}</TableCell>
								<TableCell className="hidden text-right tabular-nums sm:table-cell">{money(total.grossProfit)}</TableCell>
							</TableRow>
						</TableBody>
					</Table>
				</CardContent>
			</Card>
		</>
	);
}

function Pnl({ data, t, money }: { data: Overview; t: T; money: (c: number) => string; scoped?: boolean }) {
	const p = data.profitAndLoss;
	if (!p) return null;
	const rows: [string, number, boolean?][] = [
		[t("revenue"), p.revenue],
		[t("costOfGoods"), -p.cogs],
		[t("grossProfit"), p.grossProfit, true],
		[t("expenses"), -p.expenses],
		[t("netProfit"), p.netProfit, true],
	];
	return (
		<Card>
			<CardHeader>
				<CardTitle>{t("pnl")}</CardTitle>
				<CardDescription>{t("pnlHint", { days: data.periodDays })}</CardDescription>
			</CardHeader>
			<CardContent>
				<dl className="grid max-w-md gap-1">
					{rows.map(([label, value, strong]) => (
						<div key={label} className={`flex justify-between ${strong ? "border-t pt-1 font-semibold" : ""}`}>
							<dt>{label}</dt>
							<dd className={`tabular-nums ${value < 0 && strong ? "text-red-600" : ""}`}>{money(value)}</dd>
						</div>
					))}
				</dl>
				<p className="mt-3 text-xs text-muted-foreground">{t("expensesNote")}</p>
			</CardContent>
		</Card>
	);
}

function MoneyOwed({ data, t, money }: { data: Overview; t: T; money: (c: number) => string }) {
	if (!data.receivables && !data.payables && !data.pendingPaidOuts) return null;
	return (
		<div className="grid gap-4 sm:grid-cols-2">
			{!!data.pendingPaidOuts && (
				<Card className="border-amber-400 sm:col-span-2">
					<CardHeader className="flex flex-row items-center justify-between">
						<div>
							<CardTitle>{t("pendingPaidOuts", { count: data.pendingPaidOuts })}</CardTitle>
							<CardDescription>{t("pendingPaidOutsHint")}</CardDescription>
						</div>
						<Button asChild size="sm"><Link href="/admin/expenses">{t("review")}</Link></Button>
					</CardHeader>
				</Card>
			)}
			{data.receivables && (
				<Card>
					<CardHeader>
						<CardTitle>{t("receivables")}</CardTitle>
						<CardDescription>{t("receivablesHint")}</CardDescription>
					</CardHeader>
					<CardContent><Badge variant="outline">{t("comingPhase3")}</Badge></CardContent>
				</Card>
			)}
			{data.payables && (
				<Card>
					<CardHeader>
						<CardTitle>{t("payables")}</CardTitle>
						<CardDescription>{t("payablesHint")}</CardDescription>
					</CardHeader>
					<CardContent className="flex items-end justify-between gap-2">
						<div>
							<div className="text-2xl font-semibold tabular-nums">{money(data.payables.totalOwed)}</div>
							{data.payables.overdueCount > 0 ? (
								<div className="text-sm text-red-600">{t("overdue", { count: data.payables.overdueCount, amount: money(data.payables.overdueAmount) })}</div>
							) : (
								<div className="text-sm text-muted-foreground">{t("nothingOverdue")}</div>
							)}
						</div>
						<Button asChild size="sm" variant="outline"><Link href="/admin/purchases">{t("view")}</Link></Button>
					</CardContent>
				</Card>
			)}
		</div>
	);
}

function Expenses({ data, t, money }: { data: Overview; t: T; money: (c: number) => string }) {
	if (!data.expenses || data.expenses.length === 0) return null;
	return (
		<Card>
			<CardHeader>
				<CardTitle>{t("expenseLog")}</CardTitle>
				<CardDescription>{t("expenseLogHint")}</CardDescription>
			</CardHeader>
			<CardContent>
				<Table>
					<TableBody>
						{data.expenses.map((e) => (
							<TableRow key={e.id}>
								<TableCell className="whitespace-nowrap text-sm text-muted-foreground">{e.date}</TableCell>
								<TableCell className="font-medium">{e.locationName}</TableCell>
								<TableCell>{e.description ?? "—"}</TableCell>
								<TableCell className="hidden capitalize sm:table-cell">{e.category}</TableCell>
								<TableCell className="text-right tabular-nums">{money(e.amount)}</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</CardContent>
		</Card>
	);
}

function Stock({ data, t, money }: { data: Overview; t: T; money: (c: number) => string }) {
	const s = data.stock;
	if (!s) return null;
	return (
		<>
			<Card>
				<CardHeader>
					<CardTitle>{t("stockPerLocation")}</CardTitle>
				</CardHeader>
				<CardContent>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>{t("location")}</TableHead>
								<TableHead className="text-right">{t("units")}</TableHead>
								<TableHead className="text-right">{t("valueAtCost")}</TableHead>
								<TableHead className="text-right">{t("lowStock")}</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{s.perLocation.map((r) => (
								<TableRow key={r.locationId}>
									<TableCell className="font-medium">{r.name} <span className="text-xs text-muted-foreground">({r.kind === "shop" ? t("shop") : t("warehouse")})</span></TableCell>
									<TableCell className="text-right tabular-nums">{r.units}</TableCell>
									<TableCell className="text-right tabular-nums">{money(r.valueAtCost)}</TableCell>
									<TableCell className="text-right">{r.lowStockItems > 0 ? <Badge variant="destructive">{r.lowStockItems}</Badge> : "0"}</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</CardContent>
			</Card>
			<div className="grid gap-4 lg:grid-cols-2">
				<Card>
					<CardHeader>
						<CardTitle>{t("lowStockItems")}</CardTitle>
						<CardDescription>{t("lowStockHint")}</CardDescription>
					</CardHeader>
					<CardContent>
						{s.lowStock.length === 0 ? (
							<p className="text-sm text-muted-foreground">{t("noLowStock")}</p>
						) : (
							<Table>
								<TableBody>
									{s.lowStock.map((r) => (
										<TableRow key={`${r.productId}-${r.locationId}`}>
											<TableCell className="font-medium">{r.name}</TableCell>
											<TableCell className="text-sm text-muted-foreground">{r.locationName}</TableCell>
											<TableCell className="text-right"><Badge variant="destructive">{r.qty}</Badge> <span className="text-xs text-muted-foreground">/ {r.reorderLevel}</span></TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						)}
					</CardContent>
				</Card>
				<Card>
					<CardHeader>
						<CardTitle>{t("stockInOut")}</CardTitle>
						<CardDescription>{t("stockInOutHint")}</CardDescription>
					</CardHeader>
					<CardContent>
						<Table>
							<TableBody>
								{s.recentMovements.map((m) => (
									<TableRow key={m.id}>
										<TableCell className="whitespace-nowrap text-sm text-muted-foreground">{new Date(m.date).toLocaleDateString()}</TableCell>
										<TableCell>{t(`reason_${m.reason}` as "reason_sale")}</TableCell>
										<TableCell className="text-sm">{m.locations.join(" → ")}</TableCell>
										<TableCell className={`text-right tabular-nums ${m.units < 0 ? "text-red-600" : "text-emerald-600"}`}>{m.units > 0 ? `+${m.units}` : m.units}</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</CardContent>
				</Card>
			</div>
		</>
	);
}
