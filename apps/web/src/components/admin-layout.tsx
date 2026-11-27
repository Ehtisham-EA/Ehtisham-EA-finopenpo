"use client";

import { Button } from "@finopenpos/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@finopenpos/ui/components/dropdown-menu";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@finopenpos/ui/components/tooltip";
import {
	CreditCardIcon,
	DollarSignIcon,
	MapPinIcon,
	UserCogIcon,
	LayoutDashboardIcon,
	MenuIcon,
	Package2Icon,
	PackageIcon,
	ReceiptIcon,
	ShoppingBagIcon,
	ShoppingCartIcon,
	TruckIcon,
	UsersIcon,
	XIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { logout } from "@/app/login/actions";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { installedAddonUIs } from "@/lib/addons/installed-ui";
import { useTRPC } from "@/lib/trpc/client";
import type { Module } from "@/lib/permissions";
import { useQuery } from "@tanstack/react-query";

interface NavItem {
	href: string;
	/** Chave no namespace "nav" (mensagens do host + addons mescladas). */
	labelKey: string;
	icon: React.ComponentType<{ className?: string }>;
	/** Shown to people holding any of these modules; omitted = everyone except cashiers. */
	modules?: Module[];
}

const coreNavItems: NavItem[] = [
	{ href: "/admin/pos", labelKey: "pos", icon: ShoppingCartIcon, modules: ["pos"] },
	{ href: "/admin", labelKey: "dashboard", icon: LayoutDashboardIcon, modules: ["sales", "financials", "receivables", "payables", "inventory", "customers", "settings", "users"] },
	{ href: "/admin/products", labelKey: "products", icon: PackageIcon, modules: ["inventory"] },
	{ href: "/admin/purchases", labelKey: "purchases", icon: TruckIcon, modules: ["inventory", "payables"] },
	{ href: "/admin/orders", labelKey: "orders", icon: ShoppingBagIcon, modules: ["sales"] },
	{ href: "/admin/customers", labelKey: "customers", icon: UsersIcon, modules: ["customers"] },
	{ href: "/admin/expenses", labelKey: "expenses", icon: ReceiptIcon, modules: ["financials"] },
	{ href: "/admin/cashier", labelKey: "cashier", icon: DollarSignIcon, modules: ["financials"] },
	{ href: "/admin/locations", labelKey: "locations", icon: MapPinIcon, modules: ["settings"] },
	{ href: "/admin/staff", labelKey: "staff", icon: UserCogIcon, modules: ["users"] },
	{ href: "/admin/payment-methods", labelKey: "paymentMethods", icon: CreditCardIcon, modules: ["settings"] },
];

// Brazilian fiscal (NF-e/NFC-e) pages only when NEXT_PUBLIC_ENABLE_FISCAL=1.
const fiscalEnabled = process.env.NEXT_PUBLIC_ENABLE_FISCAL === "1";

// Itens contribuídos pelos addons instalados (contribution point de nav)
const allNavItems: NavItem[] = [
	...coreNavItems,
	...(fiscalEnabled ? installedAddonUIs.flatMap((ui) => ui.nav ?? []) : []),
];

export function AdminLayout({ children }: { children: React.ReactNode }) {
	const pathname = usePathname();
	const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
	const t = useTranslations("nav");
	const trpc = useTRPC();
	const { data: me } = useQuery(trpc.staff.me.queryOptions());
	const modules = me?.modules ?? [];
	const navItems = allNavItems.filter((item) =>
		item.modules ? item.modules.some((m) => modules.includes(m)) : me?.role !== "cashier",
	);

	const pageNames: Record<string, string> = Object.fromEntries(
		navItems.map((item) => [item.href, t(item.labelKey)]),
	);

	return (
		<div className="flex min-h-screen w-full flex-col bg-muted/40">
			<header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background px-3 sm:gap-4 sm:px-4">
				<Button
					variant="ghost"
					size="icon"
					className="shrink-0 sm:hidden"
					onClick={() => setMobileMenuOpen(true)}
				>
					<MenuIcon className="h-5 w-5" />
					<span className="sr-only">{t("openMenu")}</span>
				</Button>
				<Link
					href="/admin"
					className="hidden items-center gap-2 font-semibold text-lg sm:flex"
				>
					<Package2Icon className="h-6 w-6" />
					<span className="sr-only">{t("adminPanel")}</span>
				</Link>
				<h1 className="truncate font-bold text-lg sm:text-xl">
					{pageNames[pathname]}
				</h1>
				<div className="ml-auto flex items-center gap-2">
					<LocaleSwitcher />
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="outline"
								size="icon"
								className="shrink-0 overflow-hidden rounded-full"
							>
								<Image
									src={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/placeholder-user.jpg`}
									width={36}
									height={36}
									alt="Avatar"
									className="overflow-hidden rounded-full"
								/>
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuLabel>{t("myAccount")}</DropdownMenuLabel>
							<DropdownMenuSeparator />
							<DropdownMenuItem>{t("settings")}</DropdownMenuItem>
							<DropdownMenuItem>{t("support")}</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem onClick={() => logout()}>
								{t("logout")}
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</header>

			{/* Mobile drawer overlay */}
			{mobileMenuOpen && (
				<div className="fixed inset-0 z-50 sm:hidden">
					<div
						className="fixed inset-0 bg-black/50"
						onClick={() => setMobileMenuOpen(false)}
					/>
					<nav className="fixed inset-y-0 left-0 flex w-64 flex-col gap-2 overflow-y-auto border-r bg-background p-4">
						<div className="mb-4 flex items-center justify-between">
							<Link
								href="/admin"
								className="flex items-center gap-2 font-semibold text-lg"
								onClick={() => setMobileMenuOpen(false)}
							>
								<Package2Icon className="h-6 w-6" />
								<span>FinOpenPOS</span>
							</Link>
							<Button
								variant="ghost"
								size="icon"
								onClick={() => setMobileMenuOpen(false)}
							>
								<XIcon className="h-5 w-5" />
							</Button>
						</div>
						{navItems.map(({ href, labelKey, icon: Icon }) => (
							<Link
								key={href}
								href={href}
								onClick={() => setMobileMenuOpen(false)}
								className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
									pathname === href
										? "bg-accent font-medium text-accent-foreground"
										: "text-muted-foreground hover:bg-muted hover:text-foreground"
								}`}
							>
								<Icon className="h-5 w-5 shrink-0" />
								{t(labelKey)}
							</Link>
						))}
					</nav>
				</div>
			)}

			<div className="flex flex-col sm:gap-4 sm:py-4 sm:pl-14">
				<aside className="fixed inset-y-0 left-0 z-10 mt-[56px] hidden w-14 flex-col border-r bg-background sm:flex">
					<nav className="flex flex-col items-center gap-4 px-2 sm:py-5">
						<TooltipProvider>
							{navItems.map(({ href, labelKey, icon: Icon }) => (
								<Tooltip key={href}>
									<TooltipTrigger asChild>
										<Link
											href={href}
											className={`flex h-9 w-9 items-center justify-center rounded-lg ${
												pathname === href
													? "bg-accent text-accent-foreground"
													: "text-muted-foreground"
											} transition-colors hover:text-foreground md:h-8 md:w-8`}
										>
											<Icon className="h-5 w-5" />
											<span className="sr-only">{t(labelKey)}</span>
										</Link>
									</TooltipTrigger>
									<TooltipContent side="right">{t(labelKey)}</TooltipContent>
								</Tooltip>
							))}
						</TooltipProvider>
					</nav>
				</aside>
				<main className="flex-1 overflow-x-hidden p-3 sm:px-6 sm:py-0">
					{children}
				</main>
			</div>
		</div>
	);
}
