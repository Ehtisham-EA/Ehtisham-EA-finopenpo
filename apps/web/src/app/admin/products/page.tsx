"use client";

import { Badge } from "@finopenpos/ui/components/badge";
import { Button } from "@finopenpos/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@finopenpos/ui/components/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@finopenpos/ui/components/dialog";
import { Input } from "@finopenpos/ui/components/input";
import { Label } from "@finopenpos/ui/components/label";
import { Skeleton } from "@finopenpos/ui/components/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@finopenpos/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheckIcon, FilePenIcon, PlusIcon, SearchIcon, TrashIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { DeleteConfirmationDialog } from "@/components/delete-confirmation-dialog";
import { useBarcodeScanner } from "@/hooks/use-barcode-scanner";
import { useTRPC } from "@/lib/trpc/client";
import type { RouterOutputs } from "@/lib/trpc/router";
import { formatCurrency, parseMoney } from "@/lib/utils";

type Product = RouterOutputs["products"]["list"][number];

interface ProductDraft {
	id: number | null;
	name: string;
	barcode: string;
	sku: string;
	brand: string;
	category: string;
	description: string;
	price: string;
	cost: string;
	wholesale: string;
	reorder: string;
	openingQty: string;
	openingLocation: string;
}

const centsToText = (c: number | null | undefined) => (c === null || c === undefined ? "" : (c / 100).toFixed(2));

function draftFrom(p: Product | null, defaultLocation: number | undefined): ProductDraft {
	return {
		id: p?.id ?? null,
		name: p?.name ?? "",
		barcode: p?.barcode ?? "",
		sku: p?.sku ?? "",
		brand: p?.brand ?? "",
		category: p?.category ?? "",
		description: p?.description ?? "",
		price: centsToText(p?.price),
		cost: centsToText(p?.cost_price),
		wholesale: centsToText(p?.wholesale_price),
		reorder: p?.reorder_level === null || p?.reorder_level === undefined ? "" : String(p.reorder_level),
		openingQty: "",
		openingLocation: defaultLocation === undefined ? "" : String(defaultLocation),
	};
}

export default function ProductsPage() {
	const trpc = useTRPC();
	const qc = useQueryClient();
	const t = useTranslations("products");
	const tc = useTranslations("common");
	const locale = useLocale();
	const money = (c: number | null) => (c === null ? "—" : formatCurrency(c, locale));

	const { data: me } = useQuery(trpc.staff.me.queryOptions());
	const { data: products = [], isLoading } = useQuery(trpc.products.list.queryOptions());
	const { data: locations = [] } = useQuery(trpc.locations.list.queryOptions());
	const canManage = me?.role === "owner" || me?.role === "manager";
	const activeLocations = locations.filter((l) => l.active);

	const [search, setSearch] = useState("");
	const [lowOnly, setLowOnly] = useState(false);
	const [draft, setDraft] = useState<ProductDraft | null>(null);
	const [deleteId, setDeleteId] = useState<number | null>(null);
	const [adjust, setAdjust] = useState<{ product: Product; locationId: string; counted: string; note: string } | null>(null);

	const refresh = () => qc.invalidateQueries(trpc.products.list.queryOptions());
	const onError = (e: { message: string }) => toast.error(e.message);
	const create = useMutation(trpc.products.create.mutationOptions({ onSuccess: () => { refresh(); setDraft(null); toast.success(t("created")); }, onError }));
	const update = useMutation(trpc.products.update.mutationOptions({ onSuccess: () => { refresh(); setDraft(null); toast.success(t("updated")); }, onError }));
	const remove = useMutation(trpc.products.delete.mutationOptions({ onSuccess: () => { refresh(); toast.success(t("deleted")); }, onError }));
	const adjustStock = useMutation(trpc.stock.adjust.mutationOptions({ onSuccess: () => { refresh(); setAdjust(null); toast.success(t("stockCorrected")); }, onError }));

	const isLow = (p: Product) => p.in_stock <= (p.reorder_level ?? 0);

	// A scan on this page searches for the product, or offers to create it.
	useBarcodeScanner(
		(code) => {
			const found = products.find((p) => p.barcode === code || p.sku === code);
			if (found) setSearch(code);
			else if (canManage) {
				setDraft({ ...draftFrom(null, activeLocations[0]?.id), barcode: code });
				toast.info(t("newBarcode", { code }));
			} else toast.error(t("unknownBarcode", { code }));
		},
		{ enabled: draft === null && adjust === null },
	);

	const visible = useMemo(() => {
		const q = search.trim().toLowerCase();
		return products
			.filter((p) => !lowOnly || isLow(p))
			.filter(
				(p) =>
					!q ||
					p.name.toLowerCase().includes(q) ||
					(p.barcode ?? "").includes(q) ||
					(p.sku ?? "").toLowerCase().includes(q) ||
					(p.brand ?? "").toLowerCase().includes(q) ||
					(p.category ?? "").toLowerCase().includes(q),
			)
			.sort((a, b) => a.name.localeCompare(b.name));
	}, [products, search, lowOnly]);

	const save = () => {
		if (!draft) return;
		const price = parseMoney(draft.price);
		if (!draft.name.trim() || Number.isNaN(price)) {
			toast.error(t("nameAndPriceRequired"));
			return;
		}
		const optMoney = (s: string) => (s.trim() === "" ? undefined : parseMoney(s));
		const body = {
			name: draft.name.trim(),
			price,
			barcode: draft.barcode.trim() || undefined,
			sku: draft.sku.trim() || undefined,
			brand: draft.brand.trim() || undefined,
			category: draft.category.trim() || undefined,
			description: draft.description.trim() || undefined,
			cost_price: optMoney(draft.cost),
			wholesale_price: optMoney(draft.wholesale),
			reorder_level: draft.reorder.trim() === "" ? undefined : Number(draft.reorder),
		};
		if (draft.id === null) {
			create.mutate({
				...body,
				in_stock: Number(draft.openingQty || 0),
				locationId: draft.openingLocation ? Number(draft.openingLocation) : undefined,
			});
		} else {
			update.mutate({ id: draft.id, ...body });
		}
	};

	const field = (key: keyof ProductDraft, label: string, props: React.ComponentProps<typeof Input> = {}) =>
		draft && (
			<div className="grid gap-1">
				<Label htmlFor={`p-${key}`}>{label}</Label>
				<Input id={`p-${key}`} value={draft[key] as string} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} {...props} />
			</div>
		);

	return (
		<Card>
			<CardHeader className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<CardTitle>{t("title")}</CardTitle>
					{canManage && (
						<Button size="sm" onClick={() => setDraft(draftFrom(null, activeLocations[0]?.id))}>
							<PlusIcon className="mr-2 h-4 w-4" /> {t("addProduct")}
						</Button>
					)}
				</div>
				<div className="flex flex-wrap items-center gap-3">
					<div className="relative min-w-60 flex-1">
						<SearchIcon className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
						<Input className="pl-8" placeholder={t("searchPlaceholder")} value={search} onChange={(e) => setSearch(e.target.value)} />
					</div>
					<label className="flex items-center gap-2 text-sm">
						<input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
						{t("lowStockOnly")}
					</label>
				</div>
			</CardHeader>
			<CardContent>
				{isLoading ? (
					<Skeleton className="h-64" />
				) : (
					<div className="overflow-x-auto">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>{t("product")}</TableHead>
									<TableHead className="hidden md:table-cell">{t("barcode")}</TableHead>
									<TableHead className="text-right">{t("retail")}</TableHead>
									<TableHead className="hidden text-right lg:table-cell">{t("wholesale")}</TableHead>
									{canManage && <TableHead className="hidden text-right lg:table-cell">{t("cost")}</TableHead>}
									{activeLocations.map((l) => (
										<TableHead key={l.id} className="hidden text-right sm:table-cell">{l.name}</TableHead>
									))}
									<TableHead className="text-right">{t("total")}</TableHead>
									<TableHead className="w-28" />
								</TableRow>
							</TableHeader>
							<TableBody>
								{visible.map((p) => (
									<TableRow key={p.id}>
										<TableCell>
											<div className="font-medium">{p.name}</div>
											<div className="text-xs text-muted-foreground">{[p.brand, p.category].filter(Boolean).join(" · ")}</div>
										</TableCell>
										<TableCell className="hidden font-mono text-xs md:table-cell">{p.barcode ?? "—"}</TableCell>
										<TableCell className="text-right tabular-nums">{money(p.price)}</TableCell>
										<TableCell className="hidden text-right tabular-nums lg:table-cell">{money(p.wholesale_price)}</TableCell>
										{canManage && <TableCell className="hidden text-right tabular-nums lg:table-cell">{money(p.cost_price)}</TableCell>}
										{activeLocations.map((l) => (
											<TableCell key={l.id} className="hidden text-right tabular-nums sm:table-cell">
												{p.stock_by_location[String(l.id)] ?? 0}
											</TableCell>
										))}
										<TableCell className="text-right">
											<Badge variant={isLow(p) ? "destructive" : "secondary"}>{p.in_stock}</Badge>
										</TableCell>
										<TableCell>
											{canManage && (
												<div className="flex justify-end gap-1">
													<Button size="icon" variant="ghost" className="h-8 w-8" title={t("correctStock")} aria-label={t("correctStock")}
														onClick={() => setAdjust({ product: p, locationId: String(activeLocations[0]?.id ?? ""), counted: String(p.stock_by_location[String(activeLocations[0]?.id)] ?? 0), note: "" })}>
														<ClipboardCheckIcon className="h-4 w-4" />
													</Button>
													<Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tc("edit")} onClick={() => setDraft(draftFrom(p, undefined))}>
														<FilePenIcon className="h-4 w-4" />
													</Button>
													<Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tc("delete")} onClick={() => setDeleteId(p.id)}>
														<TrashIcon className="h-4 w-4" />
													</Button>
												</div>
											)}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
						{visible.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{t("noneFound")}</p>}
					</div>
				)}
			</CardContent>

			<Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
				<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>{draft?.id === null ? t("addProduct") : t("editProduct")}</DialogTitle>
						<DialogDescription>{t("pricesHint")}</DialogDescription>
					</DialogHeader>
					{draft && (
						<div className="grid gap-3 sm:grid-cols-2">
							<div className="sm:col-span-2">{field("name", tc("name"))}</div>
							{field("barcode", t("barcode"), { inputMode: "numeric" })}
							{field("sku", t("sku"))}
							{field("brand", t("brand"))}
							{field("category", tc("category"))}
							{field("price", t("retailPrice"), { inputMode: "decimal" })}
							{field("wholesale", t("wholesalePrice"), { inputMode: "decimal" })}
							{field("cost", t("costPrice"), { inputMode: "decimal" })}
							{field("reorder", t("reorderLevel"), { inputMode: "numeric" })}
							{draft.id === null && (
								<>
									{field("openingQty", t("openingStock"), { inputMode: "numeric" })}
									<div className="grid gap-1">
										<Label htmlFor="p-loc">{t("openingLocation")}</Label>
										<select id="p-loc" className="h-9 rounded-md border bg-background px-2 text-sm" value={draft.openingLocation} onChange={(e) => setDraft({ ...draft, openingLocation: e.target.value })}>
											{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
										</select>
									</div>
								</>
							)}
							<div className="sm:col-span-2">{field("description", tc("description"))}</div>
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setDraft(null)}>{tc("cancel")}</Button>
						<Button onClick={save} disabled={create.isPending || update.isPending}>{tc("save")}</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog open={adjust !== null} onOpenChange={(o) => !o && setAdjust(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t("correctStock")}</DialogTitle>
						<DialogDescription>{adjust?.product.name} — {t("correctStockHint")}</DialogDescription>
					</DialogHeader>
					{adjust && (
						<div className="grid gap-3">
							<div className="grid gap-1">
								<Label htmlFor="a-loc">{t("location")}</Label>
								<select id="a-loc" className="h-9 rounded-md border bg-background px-2 text-sm" value={adjust.locationId}
									onChange={(e) => setAdjust({ ...adjust, locationId: e.target.value, counted: String(adjust.product.stock_by_location[e.target.value] ?? 0) })}>
									{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
								</select>
							</div>
							<div className="grid gap-1">
								<Label htmlFor="a-count">{t("countedQty")}</Label>
								<Input id="a-count" inputMode="numeric" value={adjust.counted} onChange={(e) => setAdjust({ ...adjust, counted: e.target.value })} />
								<span className="text-xs text-muted-foreground">{t("systemSays", { count: adjust.product.stock_by_location[adjust.locationId] ?? 0 })}</span>
							</div>
							<div className="grid gap-1">
								<Label htmlFor="a-note">{t("reason")}</Label>
								<Input id="a-note" placeholder={t("reasonPlaceholder")} value={adjust.note} onChange={(e) => setAdjust({ ...adjust, note: e.target.value })} />
							</div>
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setAdjust(null)}>{tc("cancel")}</Button>
						<Button
							disabled={!adjust || adjust.counted === "" || Number.isNaN(Number(adjust.counted)) || adjustStock.isPending}
							onClick={() => adjust && adjustStock.mutate({ locationId: Number(adjust.locationId), items: [{ productId: adjust.product.id, countedQty: Number(adjust.counted) }], note: adjust.note || undefined })}
						>
							{tc("save")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<DeleteConfirmationDialog
				open={deleteId !== null}
				onOpenChange={(o: boolean) => !o && setDeleteId(null)}
				onConfirm={() => {
					if (deleteId !== null) remove.mutate({ id: deleteId });
					setDeleteId(null);
				}}
				description={t("deleteConfirm")}
			/>
		</Card>
	);
}
