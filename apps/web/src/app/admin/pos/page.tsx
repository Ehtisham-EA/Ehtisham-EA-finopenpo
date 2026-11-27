"use client";

import { Badge } from "@finopenpos/ui/components/badge";
import { Button } from "@finopenpos/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@finopenpos/ui/components/card";
import { Combobox } from "@finopenpos/ui/components/combobox";
import { Input } from "@finopenpos/ui/components/input";
import { Skeleton } from "@finopenpos/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@finopenpos/ui/components/dialog";
import { Label } from "@finopenpos/ui/components/label";
import {
	BanknoteArrowDownIcon,
	Loader2Icon,
	MinusIcon,
	PlusIcon,
	ScanBarcodeIcon,
	StoreIcon,
	Trash2Icon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Receipt, type ReceiptData } from "@/components/receipt";
import { useBarcodeScanner } from "@/hooks/use-barcode-scanner";
import { useTRPC } from "@/lib/trpc/client";
import type { RouterOutputs } from "@/lib/trpc/router";
import { formatCurrency, parseMoney } from "@/lib/utils";

type Product = RouterOutputs["products"]["list"][number];
interface CartLine {
	id: number;
	name: string;
	price: number;
	quantity: number;
}

const LOCATION_KEY = "pos.locationId";

function readSavedLocation(): number | null {
	try {
		const v = localStorage.getItem(LOCATION_KEY);
		return v ? Number(v) : null;
	} catch {
		return null;
	}
}

export default function POSPage() {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const t = useTranslations("pos");
	const tc = useTranslations("common");
	const locale = useLocale();
	const money = (cents: number) => formatCurrency(cents, locale);

	const { data: me } = useQuery(trpc.staff.me.queryOptions());
	const { data: products = [], isLoading: loadingProducts } = useQuery(trpc.products.list.queryOptions());
	const { data: locations = [], isLoading: loadingLocations } = useQuery(trpc.locations.list.queryOptions());
	const { data: customers = [] } = useQuery(trpc.customers.list.queryOptions());
	const { data: paymentMethods = [] } = useQuery(trpc.paymentMethods.list.queryOptions());

	// Staff are fixed to their home location; owners/managers pick one (remembered on this device).
	const [chosenLocation, setChosenLocation] = useState<number | null>(null);
	useEffect(() => setChosenLocation(readSavedLocation()), []);
	const activeLocations = locations.filter((l) => l.active);
	// Cashiers sell at their one shop; anyone else with till access picks within their scope.
	const fixedLocation = me?.role === "cashier" ? (me.locationIds?.[0] ?? null) : null;
	const locationId =
		fixedLocation ??
		activeLocations.find((l) => l.id === chosenLocation)?.id ??
		activeLocations.find((l) => l.kind === "shop")?.id ??
		activeLocations[0]?.id ??
		null;
	const location = locations.find((l) => l.id === locationId);

	const [cart, setCart] = useState<CartLine[]>([]);
	const [query, setQuery] = useState("");
	const [customerId, setCustomerId] = useState<number | null>(null);
	const [paymentMethodId, setPaymentMethodId] = useState<number | null>(null);
	const [tendered, setTendered] = useState("");
	const [receipt, setReceipt] = useState<ReceiptData | null>(null);
	const [paidOut, setPaidOut] = useState<{ amount: string; reason: string } | null>(null);
	const submitPaidOut = useMutation(
		trpc.expenses.submitPaidOut.mutationOptions({
			onSuccess: () => {
				setPaidOut(null);
				toast.success(t("paidOutSent"));
			},
			onError: (err) => toast.error(err.message),
		}),
	);
	const searchRef = useRef<HTMLInputElement>(null);

	const stockHere = (p: Product) =>
		locationId === null ? p.in_stock : (p.stock_by_location[String(locationId)] ?? 0);

	const byCode = useMemo(() => {
		const m = new Map<string, Product>();
		for (const p of products) {
			if (p.barcode) m.set(p.barcode, p);
			if (p.sku) m.set(p.sku.toLowerCase(), p);
		}
		return m;
	}, [products]);

	const results = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return [];
		return products
			.filter(
				(p) =>
					p.name.toLowerCase().includes(q) ||
					(p.barcode ?? "").includes(q) ||
					(p.sku ?? "").toLowerCase().includes(q) ||
					(p.category ?? "").toLowerCase().includes(q),
			)
			.slice(0, 12);
	}, [products, query]);

	const addToCart = (p: Product, qty = 1) => {
		const available = stockHere(p);
		const inCart = cart.find((l) => l.id === p.id)?.quantity ?? 0;
		if (inCart + qty > available) {
			toast.warning(t("lowStockWarning", { name: p.name, count: available }));
		}
		setCart((prev) => {
			const existing = prev.find((l) => l.id === p.id);
			if (existing) {
				return prev.map((l) => (l.id === p.id ? { ...l, quantity: l.quantity + qty } : l));
			}
			return [...prev, { id: p.id, name: p.name, price: p.price, quantity: qty }];
		});
	};

	const handleCode = (raw: string) => {
		const code = raw.trim();
		if (!code) return;
		const p = byCode.get(code) ?? byCode.get(code.toLowerCase());
		if (p) {
			addToCart(p);
			setQuery("");
		} else {
			toast.error(t("unknownBarcode", { code }));
		}
	};

	useBarcodeScanner(handleCode, { enabled: !receipt });

	const setQty = (id: number, qty: number) =>
		setCart((prev) =>
			qty <= 0 ? prev.filter((l) => l.id !== id) : prev.map((l) => (l.id === id ? { ...l, quantity: qty } : l)),
		);

	const total = cart.reduce((s, l) => s + l.price * l.quantity, 0);
	const method = paymentMethods.find((m) => m.id === paymentMethodId);
	const isCash = !!method && /cash|bar|dinheiro|contant|espèces/i.test(method.name);
	const tenderedCents = isCash && tendered.trim() ? parseMoney(tendered) : Number.NaN;
	const change = Number.isNaN(tenderedCents) ? null : tenderedCents - total;
	const canCharge =
		cart.length > 0 && paymentMethodId !== null && locationId !== null && (change === null || change >= 0);

	const createOrder = useMutation(
		trpc.orders.create.mutationOptions({
			onSuccess: (order) => {
				queryClient.invalidateQueries(trpc.products.list.queryOptions());
				queryClient.invalidateQueries(trpc.orders.list.queryOptions());
				setReceipt({
					orderId: order.id,
					createdAt: order.created_at ?? new Date(),
					locationName: location?.name ?? "",
					locationAddress: location?.address ?? null,
					cashier: order.cashier_name,
					customer: order.customer?.name ?? null,
					paymentMethod: method?.name ?? "",
					lines: cart.map((l) => ({ name: l.name, quantity: l.quantity, price: l.price })),
					total: order.total_amount,
					tendered: order.amount_tendered,
				});
				setCart([]);
				setCustomerId(null);
				setTendered("");
			},
			onError: (err) => toast.error(err.message || t("saleFailed")),
		}),
	);

	const charge = () => {
		if (!canCharge || locationId === null || paymentMethodId === null) return;
		createOrder.mutate({
			customerId,
			paymentMethodId,
			locationId,
			products: cart.map((l) => ({ id: l.id, quantity: l.quantity, price: l.price })),
			...(Number.isNaN(tenderedCents) ? {} : { amountTendered: tenderedCents }),
		});
	};

	if (me && !me.modules.includes("pos")) {
		return (
			<Card className="mx-auto max-w-md">
				<CardContent className="p-6 text-sm text-muted-foreground">{t("tillOnlyForCashiers")}</CardContent>
			</Card>
		);
	}

	if (loadingProducts || loadingLocations) {
		return (
			<div className="grid gap-4 lg:grid-cols-[1fr_400px]">
				<Skeleton className="h-96" />
				<Skeleton className="h-96" />
			</div>
		);
	}

	if (receipt) {
		return (
			<div className="mx-auto flex max-w-md flex-col items-center gap-4">
				<Receipt data={receipt} />
				<div className="flex w-full gap-2 print:hidden">
					<Button variant="outline" className="flex-1" onClick={() => window.print()}>
						{t("printReceipt")}
					</Button>
					<Button
						className="flex-1"
						onClick={() => {
							setReceipt(null);
							setTimeout(() => searchRef.current?.focus(), 0);
						}}
					>
						{t("newSale")}
					</Button>
				</div>
			</div>
		);
	}

	return (
		<div className="grid gap-4 lg:grid-cols-[1fr_420px]">
			<Card>
				<CardHeader className="space-y-3">
					<div className="flex flex-wrap items-center gap-2">
						<Button type="button" variant="outline" size="sm" className="order-last ml-auto" disabled={locationId === null}
							onClick={() => setPaidOut({ amount: "", reason: "" })}>
							<BanknoteArrowDownIcon className="mr-2 h-4 w-4" /> {t("paidOut")}
						</Button>
						<StoreIcon className="h-4 w-4 text-muted-foreground" />
						{fixedLocation !== null || activeLocations.length <= 1 ? (
							<span className="font-medium">{location?.name ?? t("noLocation")}</span>
						) : (
							<select
								aria-label={t("location")}
								className="h-9 rounded-md border bg-background px-2 text-sm"
								value={locationId ?? ""}
								onChange={(e) => {
									const id = Number(e.target.value);
									setChosenLocation(id);
									try {
										localStorage.setItem(LOCATION_KEY, String(id));
									} catch {}
								}}
							>
								{activeLocations.map((l) => (
									<option key={l.id} value={l.id}>
										{l.name} ({l.kind === "shop" ? t("shop") : t("warehouse")})
									</option>
								))}
							</select>
						)}
					</div>
					<div className="relative">
						<ScanBarcodeIcon className="absolute left-3 top-3 h-5 w-5 text-muted-foreground" />
						<Input
							ref={searchRef}
							autoFocus
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							onKeyDown={(e) => {
								if (e.key !== "Enter") return;
								const v = e.currentTarget.value.trim();
								if (!v) return;
								const exact = byCode.get(v) ?? byCode.get(v.toLowerCase());
								if (exact) handleCode(v);
								else if (results.length === 1) {
									addToCart(results[0]);
									setQuery("");
								}
							}}
							placeholder={t("scanOrSearch")}
							className="h-12 pl-10 text-base"
						/>
					</div>
				</CardHeader>
				<CardContent>
					{query.trim() === "" ? (
						<p className="py-10 text-center text-sm text-muted-foreground">{t("scanHint")}</p>
					) : results.length === 0 ? (
						<p className="py-10 text-center text-sm text-muted-foreground">{t("noResults")}</p>
					) : (
						<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
							{results.map((p) => {
								const qty = stockHere(p);
								return (
									<button
										type="button"
										key={p.id}
										onClick={() => {
											addToCart(p);
											setQuery("");
											searchRef.current?.focus();
										}}
										className="flex items-center justify-between rounded-lg border p-3 text-left hover:bg-muted"
									>
										<span className="min-w-0">
											<span className="block truncate font-medium">{p.name}</span>
											<span className="text-xs text-muted-foreground">{p.barcode ?? p.category ?? ""}</span>
										</span>
										<span className="ml-2 shrink-0 text-right">
											<span className="block font-semibold">{money(p.price)}</span>
											<Badge variant={qty > 0 ? "secondary" : "destructive"}>{t("inStockHere", { count: qty })}</Badge>
										</span>
									</button>
								);
							})}
						</div>
					)}
				</CardContent>
			</Card>

			<Card className="flex flex-col">
				<CardHeader>
					<CardTitle>{t("cart")}</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-1 flex-col gap-3">
					{cart.length === 0 ? (
						<p className="py-8 text-center text-sm text-muted-foreground">{t("cartEmpty")}</p>
					) : (
						<ul className="divide-y">
							{cart.map((l) => (
								<li key={l.id} className="flex items-center gap-2 py-2">
									<div className="min-w-0 flex-1">
										<div className="truncate font-medium">{l.name}</div>
										<div className="text-xs text-muted-foreground">{money(l.price)}</div>
									</div>
									<Button size="icon" variant="outline" className="h-8 w-8" aria-label={t("less")} onClick={() => setQty(l.id, l.quantity - 1)}>
										<MinusIcon className="h-3 w-3" />
									</Button>
									<span className="w-8 text-center tabular-nums">{l.quantity}</span>
									<Button size="icon" variant="outline" className="h-8 w-8" aria-label={t("more")} onClick={() => setQty(l.id, l.quantity + 1)}>
										<PlusIcon className="h-3 w-3" />
									</Button>
									<span className="w-20 text-right font-medium tabular-nums">{money(l.price * l.quantity)}</span>
									<Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tc("remove")} onClick={() => setQty(l.id, 0)}>
										<Trash2Icon className="h-4 w-4" />
									</Button>
								</li>
							))}
						</ul>
					)}

					<div className="mt-auto space-y-3 border-t pt-3">
						<div className="flex items-baseline justify-between">
							<span className="text-muted-foreground">{tc("total")}</span>
							<span className="text-3xl font-bold tabular-nums">{money(total)}</span>
						</div>

						<Combobox
							items={customers.map((c) => ({ id: c.id, name: c.name }))}
							placeholder={t("walkIn")}
							value={customers.find((c) => c.id === customerId)?.name ?? ""}
							onSelect={(id) => setCustomerId(Number(id))}
						/>

						<div className="grid grid-cols-3 gap-2">
							{paymentMethods.map((m) => (
								<Button
									key={m.id}
									type="button"
									variant={paymentMethodId === m.id ? "default" : "outline"}
									onClick={() => setPaymentMethodId(m.id)}
								>
									{m.name}
								</Button>
							))}
						</div>

						{isCash && (
							<div className="flex items-center gap-2">
								<Input
									inputMode="decimal"
									placeholder={t("cashGiven")}
									value={tendered}
									onChange={(e) => setTendered(e.target.value)}
								/>
								<span className={`w-32 text-right text-sm ${change !== null && change < 0 ? "text-destructive" : ""}`}>
									{change === null ? "" : change < 0 ? t("notEnough") : `${t("change")} ${money(change)}`}
								</span>
							</div>
						)}

						<Button size="lg" className="h-14 w-full text-lg" disabled={!canCharge || createOrder.isPending} onClick={charge}>
							{createOrder.isPending && <Loader2Icon className="mr-2 h-5 w-5 animate-spin" />}
							{t("charge", { amount: money(total) })}
						</Button>
					</div>
				</CardContent>
			</Card>
			<Dialog open={paidOut !== null} onOpenChange={(o) => !o && setPaidOut(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t("paidOut")}</DialogTitle>
						<DialogDescription>{t("paidOutHint")}</DialogDescription>
					</DialogHeader>
					{paidOut && (
						<div className="grid gap-3">
							<div className="grid gap-1">
								<Label htmlFor="po-amount">{t("paidOutAmount")}</Label>
								<Input id="po-amount" inputMode="decimal" autoFocus value={paidOut.amount} onChange={(e) => setPaidOut({ ...paidOut, amount: e.target.value })} />
							</div>
							<div className="grid gap-1">
								<Label htmlFor="po-reason">{t("paidOutReason")}</Label>
								<Input id="po-reason" placeholder={t("paidOutReasonHint")} value={paidOut.reason} onChange={(e) => setPaidOut({ ...paidOut, reason: e.target.value })} />
							</div>
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setPaidOut(null)}>{tc("cancel")}</Button>
						<Button
							disabled={!paidOut || !paidOut.reason.trim() || !(parseMoney(paidOut.amount) > 0) || submitPaidOut.isPending || locationId === null}
							onClick={() => paidOut && locationId !== null && submitPaidOut.mutate({ location_id: locationId, amount: parseMoney(paidOut.amount), description: paidOut.reason.trim() })}
						>
							{t("paidOutSubmit")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
