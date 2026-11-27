"use client";

import { Badge } from "@finopenpos/ui/components/badge";
import { Button } from "@finopenpos/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@finopenpos/ui/components/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@finopenpos/ui/components/dialog";
import { Input } from "@finopenpos/ui/components/input";
import { Label } from "@finopenpos/ui/components/label";
import { Skeleton } from "@finopenpos/ui/components/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@finopenpos/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackagePlusIcon, ScanBarcodeIcon, Trash2Icon, TruckIcon, UsersIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useBarcodeScanner } from "@/hooks/use-barcode-scanner";
import { useTRPC } from "@/lib/trpc/client";
import type { RouterOutputs } from "@/lib/trpc/router";
import { formatCurrency, parseMoney } from "@/lib/utils";

type Product = RouterOutputs["products"]["list"][number];
type Purchase = RouterOutputs["purchases"]["list"][number];

interface Line {
	productId: number;
	name: string;
	qty: string;
	cost: string;
}

interface ReceiveForm {
	supplierId: string;
	locationId: string;
	lines: Line[];
	terms: "paid" | "credit";
	dueDate: string;
	reference: string;
}

const addDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const centsText = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));

const STATUS_VARIANT: Record<Purchase["status"], "secondary" | "outline" | "destructive" | "default"> = {
	paid: "secondary",
	unpaid: "outline",
	partly_paid: "default",
	overdue: "destructive",
};

export default function PurchasesPage() {
	const trpc = useTRPC();
	const qc = useQueryClient();
	const t = useTranslations("purchases");
	const tc = useTranslations("common");
	const locale = useLocale();
	const money = (c: number) => formatCurrency(c, locale);

	const { data: me } = useQuery(trpc.staff.me.queryOptions());
	const canReceive = !!me?.modules.includes("inventory");
	const canPay = !!me?.modules.includes("payables");

	const { data: purchases = [], isLoading } = useQuery(trpc.purchases.list.queryOptions());
	const { data: suppliers = [] } = useQuery(trpc.suppliers.list.queryOptions());
	const { data: locations = [] } = useQuery(trpc.locations.list.queryOptions());
	const { data: products = [] } = useQuery({ ...trpc.products.list.queryOptions(), enabled: canReceive });

	const [form, setForm] = useState<ReceiveForm | null>(null);
	const [search, setSearch] = useState("");
	const [newProduct, setNewProduct] = useState<{ barcode: string; name: string; price: string; cost: string } | null>(null);
	const [supplierDialog, setSupplierDialog] = useState(false);
	const [newSupplier, setNewSupplier] = useState({ name: "", phone: "", terms: "30" });
	const [payFor, setPayFor] = useState<{ purchase: Purchase; amount: string } | null>(null);
	const [filter, setFilter] = useState<"all" | "owed">("all");
	const searchRef = useRef<HTMLInputElement>(null);

	const activeLocations = locations.filter((l) => l.active);
	const supplierName = (id: number) => suppliers.find((s) => s.id === id)?.name ?? `#${id}`;
	const locName = (id: number) => locations.find((l) => l.id === id)?.name ?? `#${id}`;

	const refresh = () => {
		qc.invalidateQueries({ queryKey: trpc.purchases.list.queryKey() });
		qc.invalidateQueries({ queryKey: trpc.products.list.queryKey() });
		qc.invalidateQueries({ queryKey: trpc.suppliers.list.queryKey() });
		qc.invalidateQueries({ queryKey: trpc.overview.get.queryKey() });
	};
	const onError = (e: { message: string }) => toast.error(e.message);
	const receive = useMutation(trpc.purchases.receive.mutationOptions({ onSuccess: () => { refresh(); setForm(null); toast.success(t("received")); }, onError }));
	const pay = useMutation(trpc.purchases.recordPayment.mutationOptions({ onSuccess: () => { refresh(); setPayFor(null); toast.success(t("paymentRecorded")); }, onError }));
	const createSupplier = useMutation(
		trpc.suppliers.create.mutationOptions({
			onSuccess: (s) => {
				refresh();
				setNewSupplier({ name: "", phone: "", terms: "30" });
				if (form) setForm({ ...form, supplierId: String(s.id), dueDate: addDays(s.payment_terms_days ?? 30) });
				toast.success(t("supplierAdded"));
			},
			onError,
		}),
	);
	const createProduct = useMutation(
		trpc.products.create.mutationOptions({
			onSuccess: (p) => {
				refresh();
				setNewProduct(null);
				addLine(p);
			},
			onError,
		}),
	);

	function addLine(p: Pick<Product, "id" | "name" | "cost_price">) {
		setForm((f) => {
			if (!f) return f;
			const existing = f.lines.find((l) => l.productId === p.id);
			if (existing) {
				return { ...f, lines: f.lines.map((l) => (l.productId === p.id ? { ...l, qty: String(Number(l.qty || 0) + 1) } : l)) };
			}
			return { ...f, lines: [...f.lines, { productId: p.id, name: p.name, qty: "1", cost: centsText(p.cost_price) }] };
		});
		setSearch("");
	}

	const handleCode = (code: string) => {
		if (!form) return;
		const p = products.find((x) => x.barcode === code || x.sku === code);
		if (p) addLine(p);
		else setNewProduct({ barcode: code, name: "", price: "", cost: "" });
	};
	useBarcodeScanner(handleCode, { enabled: form !== null && newProduct === null });

	const results = useMemo(() => {
		const q = search.trim().toLowerCase();
		if (!q) return [];
		return products.filter((p) => p.name.toLowerCase().includes(q) || (p.barcode ?? "").includes(q) || (p.sku ?? "").toLowerCase().includes(q)).slice(0, 8);
	}, [products, search]);

	const lineCents = (l: Line) => {
		const cost = parseMoney(l.cost);
		const qty = Number(l.qty);
		return Number.isNaN(cost) || !Number.isFinite(qty) ? 0 : Math.round(cost * qty);
	};
	const formTotal = form?.lines.reduce((s, l) => s + lineCents(l), 0) ?? 0;

	const openForm = () => {
		const firstSupplier = suppliers.find((s) => s.active);
		setForm({
			supplierId: firstSupplier ? String(firstSupplier.id) : "",
			locationId: String((activeLocations.find((l) => l.kind === "warehouse") ?? activeLocations[0])?.id ?? ""),
			lines: [],
			terms: "credit",
			dueDate: addDays(firstSupplier?.payment_terms_days ?? 30),
			reference: "",
		});
		setTimeout(() => searchRef.current?.focus(), 50);
	};

	const submit = () => {
		if (!form) return;
		const lines = form.lines.map((l) => ({ product_id: l.productId, quantity: Number(l.qty), unit_cost: parseMoney(l.cost) }));
		if (!form.supplierId || !form.locationId || lines.length === 0) return toast.error(t("needSupplierLocationLines"));
		if (lines.some((l) => !Number.isInteger(l.quantity) || l.quantity <= 0 || Number.isNaN(l.unit_cost) || l.unit_cost < 0)) {
			return toast.error(t("checkLines"));
		}
		receive.mutate({
			supplier_id: Number(form.supplierId),
			location_id: Number(form.locationId),
			lines,
			terms: form.terms,
			due_date: form.terms === "credit" ? form.dueDate : undefined,
			reference: form.reference.trim() || undefined,
		});
	};

	const visible = filter === "owed" ? purchases.filter((p) => p.status !== "paid") : purchases;
	const owedTotal = purchases.filter((p) => p.status !== "paid").reduce((s, p) => s + p.total - p.amount_paid, 0);

	return (
		<div className="grid gap-4">
			{form && (
				<Card>
					<CardHeader>
						<CardTitle>{t("receiveTitle")}</CardTitle>
						<CardDescription>{t("receiveHint")}</CardDescription>
					</CardHeader>
					<CardContent className="grid gap-4">
						<div className="grid gap-3 sm:grid-cols-3">
							<div className="grid gap-1">
								<Label htmlFor="r-sup">{t("supplier")}</Label>
								<div className="flex gap-1">
									<select id="r-sup" className="h-9 flex-1 rounded-md border bg-background px-2 text-sm" value={form.supplierId}
										onChange={(e) => {
											const s = suppliers.find((x) => x.id === Number(e.target.value));
											setForm({ ...form, supplierId: e.target.value, dueDate: addDays(s?.payment_terms_days ?? 30) });
										}}>
										<option value="">{t("chooseSupplier")}</option>
										{suppliers.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
									</select>
									<Button type="button" variant="outline" size="sm" onClick={() => setSupplierDialog(true)}>+</Button>
								</div>
							</div>
							<div className="grid gap-1">
								<Label htmlFor="r-loc">{t("receivedAt")}</Label>
								<select id="r-loc" className="h-9 rounded-md border bg-background px-2 text-sm" value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })}>
									{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
								</select>
							</div>
							<div className="grid gap-1">
								<Label htmlFor="r-ref">{t("reference")}</Label>
								<Input id="r-ref" placeholder={t("referenceHint")} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
							</div>
						</div>

						<div className="relative">
							<ScanBarcodeIcon className="absolute left-3 top-2.5 h-5 w-5 text-muted-foreground" />
							<Input ref={searchRef} className="h-10 pl-10" placeholder={t("scanOrSearch")} value={search} onChange={(e) => setSearch(e.target.value)}
								onKeyDown={(e) => {
									if (e.key !== "Enter") return;
									const v = e.currentTarget.value.trim();
									if (!v) return;
									const exact = products.find((p) => p.barcode === v || p.sku === v);
									if (exact) addLine(exact);
									else if (results.length === 1) addLine(results[0]);
									else if (/^\d{6,}$/.test(v)) setNewProduct({ barcode: v, name: "", price: "", cost: "" });
								}} />
							{results.length > 0 && (
								<div className="absolute z-10 mt-1 w-full rounded-md border bg-background shadow">
									{results.map((p) => (
										<button key={p.id} type="button" className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => addLine(p)}>
											<span>{p.name}</span>
											<span className="text-muted-foreground">{p.barcode ?? ""}</span>
										</button>
									))}
								</div>
							)}
						</div>

						{form.lines.length === 0 ? (
							<p className="py-4 text-center text-sm text-muted-foreground">{t("noLinesYet")}</p>
						) : (
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>{t("product")}</TableHead>
										<TableHead className="w-24">{t("qty")}</TableHead>
										<TableHead className="w-32">{t("unitCost")}</TableHead>
										<TableHead className="text-right">{t("lineTotal")}</TableHead>
										<TableHead className="w-10" />
									</TableRow>
								</TableHeader>
								<TableBody>
									{form.lines.map((l, i) => (
										<TableRow key={l.productId}>
											<TableCell className="font-medium">{l.name}</TableCell>
											<TableCell><Input aria-label={t("qty")} inputMode="numeric" value={l.qty} onChange={(e) => setForm({ ...form, lines: form.lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)) })} /></TableCell>
											<TableCell><Input aria-label={t("unitCost")} inputMode="decimal" value={l.cost} onChange={(e) => setForm({ ...form, lines: form.lines.map((x, j) => (j === i ? { ...x, cost: e.target.value } : x)) })} /></TableCell>
											<TableCell className="text-right tabular-nums">{money(lineCents(l))}</TableCell>
											<TableCell>
												<Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tc("remove")} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>
													<Trash2Icon className="h-4 w-4" />
												</Button>
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						)}

						<div className="flex flex-wrap items-end justify-between gap-4 border-t pt-4">
							<div className="flex flex-wrap items-end gap-3">
								<div className="flex gap-1">
									<Button type="button" variant={form.terms === "paid" ? "default" : "outline"} onClick={() => setForm({ ...form, terms: "paid" })}>{t("paidNow")}</Button>
									<Button type="button" variant={form.terms === "credit" ? "default" : "outline"} onClick={() => setForm({ ...form, terms: "credit" })}>{t("onCredit")}</Button>
								</div>
								{form.terms === "credit" && (
									<div className="grid gap-1">
										<Label htmlFor="r-due">{t("dueDate")}</Label>
										<Input id="r-due" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
									</div>
								)}
							</div>
							<div className="flex items-center gap-3">
								<span className="text-xl font-bold tabular-nums">{money(formTotal)}</span>
								<Button variant="outline" onClick={() => setForm(null)}>{tc("cancel")}</Button>
								<Button onClick={submit} disabled={receive.isPending}>{t("saveDelivery")}</Button>
							</div>
						</div>
					</CardContent>
				</Card>
			)}

			<Card>
				<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
					<div>
						<CardTitle>{t("title")}</CardTitle>
						<CardDescription>{canPay ? t("owedSummary", { amount: money(owedTotal) }) : t("subtitle")}</CardDescription>
					</div>
					<div className="flex flex-wrap gap-2">
						<div className="flex gap-1">
							<Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")}>{t("all")}</Button>
							<Button size="sm" variant={filter === "owed" ? "default" : "outline"} onClick={() => setFilter("owed")}>{t("stillOwed")}</Button>
						</div>
						{canReceive && (
							<>
								<Button size="sm" variant="outline" onClick={() => setSupplierDialog(true)}><UsersIcon className="mr-2 h-4 w-4" />{t("suppliers")}</Button>
								{!form && <Button size="sm" onClick={openForm}><TruckIcon className="mr-2 h-4 w-4" />{t("receiveGoods")}</Button>}
							</>
						)}
					</div>
				</CardHeader>
				<CardContent>
					{isLoading ? (
						<Skeleton className="h-48" />
					) : visible.length === 0 ? (
						<p className="py-8 text-center text-sm text-muted-foreground">{t("none")}</p>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>{tc("date")}</TableHead>
									<TableHead>{t("supplier")}</TableHead>
									<TableHead className="hidden sm:table-cell">{t("receivedAt")}</TableHead>
									<TableHead className="hidden md:table-cell">{t("reference")}</TableHead>
									<TableHead className="text-right">{tc("total")}</TableHead>
									<TableHead>{t("status")}</TableHead>
									<TableHead className="hidden sm:table-cell">{t("dueDate")}</TableHead>
									{canPay && <TableHead />}
								</TableRow>
							</TableHeader>
							<TableBody>
								{visible.map((p) => (
									<TableRow key={p.id}>
										<TableCell className="whitespace-nowrap text-sm text-muted-foreground">{new Date(p.created_at).toLocaleDateString(locale)}</TableCell>
										<TableCell className="font-medium">{supplierName(p.supplier_id)}</TableCell>
										<TableCell className="hidden sm:table-cell">{locName(p.location_id)}</TableCell>
										<TableCell className="hidden md:table-cell text-sm">{p.reference ?? "—"}</TableCell>
										<TableCell className="text-right tabular-nums">
											{money(p.total)}
											{p.status !== "paid" && p.amount_paid > 0 && <div className="text-xs text-muted-foreground">{t("left", { amount: money(p.total - p.amount_paid) })}</div>}
										</TableCell>
										<TableCell><Badge variant={STATUS_VARIANT[p.status]}>{t(`status_${p.status}` as "status_paid")}</Badge></TableCell>
										<TableCell className="hidden sm:table-cell text-sm">{p.due_date ?? "—"}</TableCell>
										{canPay && (
											<TableCell className="text-right">
												{p.status !== "paid" && (
													<Button size="sm" variant="outline" onClick={() => setPayFor({ purchase: p, amount: centsText(p.total - p.amount_paid) })}>{t("recordPayment")}</Button>
												)}
											</TableCell>
										)}
									</TableRow>
								))}
							</TableBody>
						</Table>
					)}
				</CardContent>
			</Card>

			<Dialog open={newProduct !== null} onOpenChange={(o) => !o && setNewProduct(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle><PackagePlusIcon className="mr-2 inline h-5 w-5" />{t("newProductTitle")}</DialogTitle>
						<DialogDescription>{t("newProductHint", { code: newProduct?.barcode ?? "" })}</DialogDescription>
					</DialogHeader>
					{newProduct && (
						<div className="grid gap-3">
							<div className="grid gap-1"><Label htmlFor="np-name">{tc("name")}</Label><Input id="np-name" autoFocus value={newProduct.name} onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })} /></div>
							<div className="grid gap-3 sm:grid-cols-2">
								<div className="grid gap-1"><Label htmlFor="np-cost">{t("unitCost")}</Label><Input id="np-cost" inputMode="decimal" value={newProduct.cost} onChange={(e) => setNewProduct({ ...newProduct, cost: e.target.value })} /></div>
								<div className="grid gap-1"><Label htmlFor="np-price">{t("retailPrice")}</Label><Input id="np-price" inputMode="decimal" value={newProduct.price} onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })} /></div>
							</div>
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setNewProduct(null)}>{tc("cancel")}</Button>
						<Button
							disabled={!newProduct?.name.trim() || Number.isNaN(parseMoney(newProduct?.price ?? "")) || createProduct.isPending}
							onClick={() => {
								if (!newProduct || !form) return;
								const cost = parseMoney(newProduct.cost);
								createProduct.mutate({
									name: newProduct.name.trim(),
									barcode: newProduct.barcode,
									price: parseMoney(newProduct.price),
									cost_price: Number.isNaN(cost) ? undefined : cost,
									in_stock: 0,
									locationId: Number(form.locationId),
								});
							}}
						>
							{t("createAndAdd")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog open={supplierDialog} onOpenChange={setSupplierDialog}>
				<DialogContent className="max-h-[90vh] overflow-y-auto">
					<DialogHeader><DialogTitle>{t("suppliers")}</DialogTitle></DialogHeader>
					<ul className="divide-y text-sm">
						{suppliers.map((s) => (
							<li key={s.id} className="flex justify-between py-2">
								<span className="font-medium">{s.name}</span>
								<span className="text-muted-foreground">{[s.phone, s.payment_terms_days !== null ? t("termsDays", { days: s.payment_terms_days }) : null].filter(Boolean).join(" · ")}</span>
							</li>
						))}
						{suppliers.length === 0 && <li className="py-2 text-muted-foreground">{t("noSuppliers")}</li>}
					</ul>
					<div className="grid gap-2 border-t pt-3">
						<Label htmlFor="ns-name">{t("addSupplier")}</Label>
						<Input id="ns-name" placeholder={tc("name")} value={newSupplier.name} onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })} />
						<div className="grid grid-cols-2 gap-2">
							<Input aria-label={t("phone")} placeholder={t("phone")} value={newSupplier.phone} onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })} />
							<Input aria-label={t("paymentTerms")} placeholder={t("paymentTerms")} inputMode="numeric" value={newSupplier.terms} onChange={(e) => setNewSupplier({ ...newSupplier, terms: e.target.value })} />
						</div>
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setSupplierDialog(false)}>{tc("close")}</Button>
						<Button disabled={!newSupplier.name.trim() || createSupplier.isPending}
							onClick={() => createSupplier.mutate({ name: newSupplier.name.trim(), phone: newSupplier.phone || undefined, payment_terms_days: newSupplier.terms ? Number(newSupplier.terms) : undefined })}>
							{t("addSupplier")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog open={payFor !== null} onOpenChange={(o) => !o && setPayFor(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t("recordPayment")}</DialogTitle>
						<DialogDescription>
							{payFor && t("payHint", { supplier: supplierName(payFor.purchase.supplier_id), amount: money(payFor.purchase.total - payFor.purchase.amount_paid) })}
						</DialogDescription>
					</DialogHeader>
					{payFor && (
						<div className="grid gap-1">
							<Label htmlFor="pay-amt">{t("amountPaid")}</Label>
							<Input id="pay-amt" inputMode="decimal" value={payFor.amount} onChange={(e) => setPayFor({ ...payFor, amount: e.target.value })} />
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setPayFor(null)}>{tc("cancel")}</Button>
						<Button disabled={!payFor || Number.isNaN(parseMoney(payFor.amount)) || pay.isPending}
							onClick={() => payFor && pay.mutate({ id: payFor.purchase.id, amount: parseMoney(payFor.amount) })}>
							{tc("save")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
