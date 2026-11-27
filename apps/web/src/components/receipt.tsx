"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatCurrency } from "@/lib/utils";

export interface ReceiptData {
	orderId: number;
	createdAt: Date;
	locationName: string;
	locationAddress: string | null;
	cashier: string | null;
	customer: string | null;
	paymentMethod: string;
	lines: { name: string; quantity: number; price: number }[];
	total: number;
	tendered: number | null;
}

/**
 * A till receipt sized for 80 mm thermal paper (prints fine on 58 mm too).
 * Printing uses the browser's print dialog for now; the Android app will
 * send the same content to the thermal printer directly (ESC/POS).
 */
export function Receipt({ data }: { data: ReceiptData }) {
	const t = useTranslations("receipt");
	const locale = useLocale();
	const money = (c: number) => formatCurrency(c, locale);
	const when = new Date(data.createdAt);
	return (
		<div className="receipt w-[300px] max-w-full bg-white p-4 font-mono text-[12px] leading-snug text-black shadow print:shadow-none">
			<div className="text-center">
				<div className="text-[14px] font-bold">{data.locationName}</div>
				{data.locationAddress && <div>{data.locationAddress}</div>}
				<div>{when.toLocaleString(locale)}</div>
				<div>
					{t("sale")} #{data.orderId}
					{data.cashier ? ` · ${data.cashier}` : ""}
				</div>
				{data.customer && <div>{data.customer}</div>}
			</div>
			<div className="my-2 border-t border-dashed border-black" />
			{data.lines.map((l, i) => (
				<div key={i} className="mb-1">
					<div className="break-words">{l.name}</div>
					<div className="flex justify-between">
						<span>
							{l.quantity} × {money(l.price)}
						</span>
						<span>{money(l.quantity * l.price)}</span>
					</div>
				</div>
			))}
			<div className="my-2 border-t border-dashed border-black" />
			<div className="flex justify-between text-[14px] font-bold">
				<span>{t("total")}</span>
				<span>{money(data.total)}</span>
			</div>
			<div className="flex justify-between">
				<span>{data.paymentMethod}</span>
				<span>{money(data.tendered ?? data.total)}</span>
			</div>
			{data.tendered !== null && data.tendered > data.total && (
				<div className="flex justify-between">
					<span>{t("change")}</span>
					<span>{money(data.tendered - data.total)}</span>
				</div>
			)}
			<div className="my-2 border-t border-dashed border-black" />
			<div className="text-center">{t("thanks")}</div>
		</div>
	);
}
