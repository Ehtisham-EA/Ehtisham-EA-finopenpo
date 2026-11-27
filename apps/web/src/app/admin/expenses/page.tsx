"use client";

import { Badge } from "@finopenpos/ui/components/badge";
import { Button } from "@finopenpos/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@finopenpos/ui/components/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@finopenpos/ui/components/dialog";
import { Input } from "@finopenpos/ui/components/input";
import { Label } from "@finopenpos/ui/components/label";
import { Skeleton } from "@finopenpos/ui/components/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@finopenpos/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, PlusCircle, XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc/client";
import { formatCurrency, parseMoney } from "@/lib/utils";

interface Draft {
	locationId: string;
	category: ExpenseCategory;
	amount: string;
	description: string;
	date: string;
	recurring: boolean;
}

function today() {
	return new Date().toISOString().slice(0, 10);
}

export default function ExpensesPage() {
	const trpc = useTRPC();
	const qc = useQueryClient();
	const t = useTranslations("expenses");
	const tc = useTranslations("common");
	const locale = useLocale();
	const money = (c: number) => formatCurrency(c, locale);

	const { data: locations = [] } = useQuery(trpc.locations.list.queryOptions());
	const { data: expenses = [], isLoading } = useQuery(trpc.expenses.list.queryOptions({}));
	const { data: pending = [] } = useQuery(trpc.expenses.pendingPaidOuts.queryOptions());
	const [draft, setDraft] = useState<Draft | null>(null);

	const refresh = () => {
		qc.invalidateQueries(trpc.expenses.list.queryOptions({}));
		qc.invalidateQueries(trpc.expenses.pendingPaidOuts.queryOptions());
		qc.invalidateQueries({ queryKey: trpc.overview.get.queryKey() });
	};
	const onError = (e: { message: string }) => toast.error(e.message);
	const create = useMutation(trpc.expenses.create.mutationOptions({ onSuccess: () => { refresh(); setDraft(null); toast.success(t("saved")); }, onError }));
	const decide = useMutation(trpc.expenses.decide.mutationOptions({ onSuccess: () => { refresh(); toast.success(t("decided")); }, onError }));

	const locName = (id: number) => locations.find((l) => l.id === id)?.name ?? "—";

	const save = () => {
		if (!draft) return;
		const amount = parseMoney(draft.amount);
		if (!draft.locationId || Number.isNaN(amount) || amount <= 0) {
			toast.error(t("amountAndLocationRequired"));
			return;
		}
		create.mutate({
			location_id: Number(draft.locationId),
			category: draft.category,
			amount,
			description: draft.description.trim() || undefined,
			date: draft.date,
			recurring: draft.recurring,
		});
	};

	return (
		<div className="grid gap-4">
			{pending.length > 0 && (
				<Card className="border-amber-400">
					<CardHeader>
						<CardTitle>{t("pendingTitle", { count: pending.length })}</CardTitle>
						<CardDescription>{t("pendingHint")}</CardDescription>
					</CardHeader>
					<CardContent>
						<Table>
							<TableBody>
								{pending.map((p) => (
									<TableRow key={p.id}>
										<TableCell className="whitespace-nowrap text-sm text-muted-foreground">{p.date}</TableCell>
										<TableCell className="font-medium">{locName(p.location_id)}</TableCell>
										<TableCell>{p.description}</TableCell>
										<TableCell className="text-right tabular-nums">{money(p.amount)}</TableCell>
										<TableCell className="text-right">
											<div className="flex justify-end gap-1">
												<Button size="icon" variant="outline" className="h-8 w-8" aria-label={t("approve")} onClick={() => decide.mutate({ id: p.id, approve: true })}>
													<CheckIcon className="h-4 w-4" />
												</Button>
												<Button size="icon" variant="outline" className="h-8 w-8" aria-label={t("reject")} onClick={() => decide.mutate({ id: p.id, approve: false })}>
													<XIcon className="h-4 w-4" />
												</Button>
											</div>
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</CardContent>
				</Card>
			)}

			<Card>
				<CardHeader className="flex flex-row items-center justify-between">
					<div>
						<CardTitle>{t("title")}</CardTitle>
						<CardDescription>{t("subtitle")}</CardDescription>
					</div>
					<Button size="sm" onClick={() => setDraft({ locationId: String(locations[0]?.id ?? ""), category: "other", amount: "", description: "", date: today(), recurring: false })}>
						<PlusCircle className="mr-2 h-4 w-4" /> {t("add")}
					</Button>
				</CardHeader>
				<CardContent>
					{isLoading ? (
						<Skeleton className="h-64" />
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>{tc("date")}</TableHead>
									<TableHead>{t("location")}</TableHead>
									<TableHead>{tc("category")}</TableHead>
									<TableHead>{tc("description")}</TableHead>
									<TableHead className="text-right">{tc("amount")}</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{expenses.map((e) => (
									<TableRow key={e.id}>
										<TableCell className="whitespace-nowrap text-sm text-muted-foreground">{e.date}</TableCell>
										<TableCell>{locName(e.location_id)}</TableCell>
										<TableCell className="capitalize">
											{t(`category_${e.category}` as "category_rent")}
											{e.recurring && <Badge variant="outline" className="ml-2">{t("monthly")}</Badge>}
										</TableCell>
										<TableCell>{e.description ?? "—"}</TableCell>
										<TableCell className="text-right tabular-nums">{money(e.amount)}</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					)}
					{!isLoading && expenses.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{t("none")}</p>}
				</CardContent>
			</Card>

			<Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
				<DialogContent>
					<DialogHeader><DialogTitle>{t("add")}</DialogTitle></DialogHeader>
					{draft && (
						<div className="grid gap-3">
							<div className="grid gap-1">
								<Label htmlFor="e-loc">{t("location")}</Label>
								<select id="e-loc" className="h-9 rounded-md border bg-background px-2 text-sm" value={draft.locationId} onChange={(ev) => setDraft({ ...draft, locationId: ev.target.value })}>
									{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
								</select>
							</div>
							<div className="grid gap-1">
								<Label htmlFor="e-cat">{tc("category")}</Label>
								<select id="e-cat" className="h-9 rounded-md border bg-background px-2 text-sm" value={draft.category} onChange={(ev) => setDraft({ ...draft, category: ev.target.value as ExpenseCategory })}>
									{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`category_${c}` as "category_rent")}</option>)}
								</select>
							</div>
							<div className="grid gap-1">
								<Label htmlFor="e-amount">{tc("amount")}</Label>
								<Input id="e-amount" inputMode="decimal" value={draft.amount} onChange={(ev) => setDraft({ ...draft, amount: ev.target.value })} />
							</div>
							<div className="grid gap-1">
								<Label htmlFor="e-date">{tc("date")}</Label>
								<Input id="e-date" type="date" value={draft.date} onChange={(ev) => setDraft({ ...draft, date: ev.target.value })} />
							</div>
							<div className="grid gap-1">
								<Label htmlFor="e-desc">{tc("description")}</Label>
								<Input id="e-desc" value={draft.description} onChange={(ev) => setDraft({ ...draft, description: ev.target.value })} />
							</div>
							<label className="flex items-center gap-2 text-sm">
								<input type="checkbox" checked={draft.recurring} onChange={(ev) => setDraft({ ...draft, recurring: ev.target.checked })} />
								{t("recurringLabel")}
							</label>
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setDraft(null)}>{tc("cancel")}</Button>
						<Button onClick={save} disabled={create.isPending}>{tc("save")}</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
