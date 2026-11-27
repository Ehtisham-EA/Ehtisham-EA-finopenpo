
const localeCurrencyMap: Record<string, string> = {
  en: "USD",
  "pt-BR": "BRL",
};

function resolveLocale(locale?: string) {
  return locale ?? "en";
}

/** Business currency (ISO 4217); set NEXT_PUBLIC_CURRENCY at build time to change it. */
export const CURRENCY = process.env.NEXT_PUBLIC_CURRENCY || "EUR";

function resolveCurrency(_locale: string) {
  return CURRENCY || localeCurrencyMap[_locale] || "EUR";
}

/** Parse a typed money amount ("12,50", "12.5", "€12") into cents; NaN if invalid. */
export function parseMoney(text: string): number {
  const cleaned = text.replace(/[^0-9.,-]/g, "").replace(",", ".");
  if (cleaned === "" || cleaned === "." || cleaned === "-") return Number.NaN;
  return Math.round(Number.parseFloat(cleaned) * 100);
}

export function formatDate(date: Date | string, locale?: string) {
  if (typeof date === 'string') {
    date = new Date(date)
  }
  return new Intl.DateTimeFormat(resolveLocale(locale)).format(date)
}

/** Format an integer amount in cents as a currency string. */
export function formatCurrency(cents: number, locale?: string) {
  const loc = resolveLocale(locale);
  return new Intl.NumberFormat(loc, {
    style: "currency",
    currency: resolveCurrency(loc),
    minimumFractionDigits: 2,
  }).format(cents / 100);
}

/** Format an ISO date string to a short label like "Jan 5". */
export function formatShortDate(dateStr: string, locale?: string) {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString(resolveLocale(locale), { month: "short", day: "numeric" });
}
