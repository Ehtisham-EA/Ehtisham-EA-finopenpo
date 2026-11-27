"use client";

import { Badge } from "@finopenpos/ui/components/badge";
import { Button } from "@finopenpos/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@finopenpos/ui/components/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@finopenpos/ui/components/dialog";
import { Input } from "@finopenpos/ui/components/input";
import { Label } from "@finopenpos/ui/components/label";
import { Skeleton } from "@finopenpos/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusCircle, StoreIcon, WarehouseIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useTRPC } from "@/lib/trpc/client";
import { formatCurrency } from "@/lib/utils";

type Kind = "warehouse" | "shop";
interface Draft {
	id: number | null;
	name: string;
	kind: Kind;
	address: string;
	active: boolean;
}

export default function LocationsPage() {
	const trpc = useTRPC();
	const qc = useQueryClient();
	const t = useTranslations("locations");
	const tc = useTranslations("common");
	const locale = useLocale();
	const { data: locations = [], isLoading } = useQuery(trpc.locations.list.queryOptions());
	const { data: products = [] } = useQuery(trpc.products.list.queryOptions());
	const [draft, setDraft] = useState<Draft | null>(null);

	const refresh = () => qc.invalidateQueries(trpc.locations.list.queryOptions());
	const create = useMutation(trpc.locations.create.mutationOptions({ onSuccess: () => { refresh(); setDraft(null); toast.success(t("saved")); }, onError: (e) => toast.error(e.message) }));
	const update = useMutation(trpc.locations.update.mutationOptions({ onSuccess: () => { refresh(); setDraft(null); toast.success(t("saved")); }, onError: (e) => toast.error(e.message) }));

	// Units and retail value of stock held at each location.
	const totals = new Map<number, { units: number; value: number }>();
	for (const p of products) {
		for (const [loc, qty] of Object.entries(p.stock_by_location)) {
			const cur = totals.get(Number(loc)) ?? { units: 0, value: 0 };
			cur.units += qty;
			cur.value += qty * (p.cost_price ?? 0);
			totals.set(Number(loc), cur);
		}
	}

	const save = () => {
		if (!draft || !draft.name.trim()) return;
		const body = { name: draft.name.trim(), kind: draft.kind, address: draft.address.trim() || undefined };
		if (draft.id === null) create.mutate(body);
		else update.mutate({ id: draft.id, ...body, active: draft.active });
	};

	return (
		<Card>
			<CardHeader className="flex flex-row items-center justify-between">
				<CardTitle>{t("title")}</CardTitle>
				<Button size="sm" onClick={() => setDraft({ id: null, name: "", kind: "shop", address: "", active: true })}>
					<PlusCircle className="mr-2 h-4 w-4" /> {t("add")}
				</Button>
			</CardHeader>
			<CardContent>
				{isLoading ? (
					<Skeleton className="h-40" />
				) : (
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{locations.map((l) => {
							const tot = totals.get(l.id) ?? { units: 0, value: 0 };
							const Icon = l.kind === "warehouse" ? WarehouseIcon : StoreIcon;
							return (
								<button
									type="button"
									key={l.id}
									onClick={() => setDraft({ id: l.id, name: l.name, kind: l.kind, address: l.address ?? "", active: l.active })}
									className={`rounded-lg border p-4 text-left hover:bg-muted ${l.active ? "" : "opacity-60"}`}
								>
									<div className="flex items-center gap-2">
										<Icon className="h-5 w-5 text-muted-foreground" />
										<span className="font-semibold">{l.name}</span>
										<Badge variant="secondary">{l.kind === "warehouse" ? t("warehouse") : t("shop")}</Badge>
										{!l.active && <Badge variant="outline">{t("inactive")}</Badge>}
									</div>
									{l.address && <div className="mt-1 text-sm text-muted-foreground">{l.address}</div>}
									<div className="mt-3 text-sm">
										{t("stockSummary", { units: tot.units })} · {t("atCost", { value: formatCurrency(tot.value, locale) })}
									</div>
								</button>
							);
						})}
					</div>
				)}
			</CardContent>

			<Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{draft?.id === null ? t("add") : t("edit")}</DialogTitle>
					</DialogHeader>
					{draft && (
						<div className="grid gap-3">
							<div className="grid gap-1">
								<Label htmlFor="loc-name">{tc("name")}</Label>
								<Input id="loc-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
							</div>
							<div className="grid gap-1">
								<Label htmlFor="loc-kind">{t("type")}</Label>
								<select id="loc-kind" className="h-9 rounded-md border bg-background px-2 text-sm" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Kind })}>
									<option value="shop">{t("shop")}</option>
									<option value="warehouse">{t("warehouse")}</option>
								</select>
							</div>
							<div className="grid gap-1">
								<Label htmlFor="loc-address">{t("address")}</Label>
								<Input id="loc-address" value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
							</div>
							{draft.id !== null && (
								<label className="flex items-center gap-2 text-sm">
									<input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
									{t("activeLabel")}
								</label>
							)}
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setDraft(null)}>{tc("cancel")}</Button>
						<Button onClick={save} disabled={create.isPending || update.isPending}>{tc("save")}</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</Card>
	);
}
