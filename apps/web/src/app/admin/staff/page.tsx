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
import { FilePenIcon, PlusCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { ADMIN_GRANTABLE, type Module, ROLE_MODULES } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc/client";

type AssignableRole = "admin" | "finance" | "operations" | "cashier";

interface Form {
	userId: string | null;
	name: string;
	email: string;
	password: string;
	role: AssignableRole;
	modules: Module[];
	allLocations: boolean;
	locationIds: number[];
	active: boolean;
}

export default function StaffPage() {
	const trpc = useTRPC();
	const qc = useQueryClient();
	const t = useTranslations("staff");
	const tm = useTranslations("modules");
	const tc = useTranslations("common");
	const { data: me } = useQuery(trpc.staff.me.queryOptions());
	const { data: staff = [], isLoading, error } = useQuery(trpc.staff.list.queryOptions());
	const { data: locations = [] } = useQuery(trpc.locations.list.queryOptions());
	const [form, setForm] = useState<Form | null>(null);

	const isOwner = me?.role === "owner";
	const roles: AssignableRole[] = isOwner ? ["admin", "finance", "operations", "cashier"] : ["finance", "operations", "cashier"];
	const shops = locations.filter((l) => l.kind === "shop" && l.active);

	const refresh = () => qc.invalidateQueries(trpc.staff.list.queryOptions());
	const onError = (e: { message: string }) => toast.error(e.message);
	const create = useMutation(trpc.staff.create.mutationOptions({ onSuccess: () => { refresh(); setForm(null); toast.success(t("created")); }, onError }));
	const update = useMutation(trpc.staff.update.mutationOptions({ onSuccess: () => { refresh(); setForm(null); toast.success(t("saved")); }, onError }));

	const locName = (ids: number[] | null) =>
		ids === null ? t("allLocations") : ids.map((id) => locations.find((l) => l.id === id)?.name ?? `#${id}`).join(", ") || "—";

	const openNew = () =>
		setForm({ userId: null, name: "", email: "", password: "", role: "cashier", modules: [], allLocations: false, locationIds: shops[0] ? [shops[0].id] : [], active: true });

	const setRole = (f: Form, role: AssignableRole): Form => ({
		...f,
		role,
		allLocations: role === "cashier" ? false : f.allLocations || f.locationIds.length === 0,
		locationIds: role === "cashier" ? (shops.some((s) => s.id === f.locationIds[0]) ? [f.locationIds[0]] : shops[0] ? [shops[0].id] : []) : f.locationIds,
	});

	const submit = () => {
		if (!form) return;
		const locationIds = form.role !== "cashier" && form.allLocations ? null : form.locationIds;
		const modules = form.role === "admin" ? form.modules : undefined;
		if (form.userId === null) {
			create.mutate({ name: form.name, email: form.email, password: form.password, role: form.role, modules, locationIds });
		} else {
			update.mutate({ userId: form.userId, role: form.role, modules, locationIds, active: form.active });
		}
	};

	if (error) return <Card><CardContent className="p-6 text-sm text-muted-foreground">{t("noAccess")}</CardContent></Card>;

	const roleLabel = (r: string) => t(`role_${r}` as "role_owner");
	const roleModules = (r: AssignableRole, mods: Module[]) => (r === "admin" ? mods : ROLE_MODULES[r]);

	return (
		<Card>
			<CardHeader className="flex flex-row items-center justify-between">
				<CardTitle>{t("title")}</CardTitle>
				<Button size="sm" onClick={openNew}>
					<PlusCircle className="mr-2 h-4 w-4" /> {t("add")}
				</Button>
			</CardHeader>
			<CardContent>
				<div className="mb-4 grid gap-1 text-sm text-muted-foreground">
					{(["admin", "finance", "operations", "cashier"] as const).map((r) => (
						<div key={r}><span className="font-medium text-foreground">{roleLabel(r)}</span> — {t(`roleHelp_${r}` as "roleHelp_admin")}</div>
					))}
				</div>
				{isLoading ? (
					<Skeleton className="h-32" />
				) : (
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>{tc("name")}</TableHead>
								<TableHead>{t("role")}</TableHead>
								<TableHead className="hidden md:table-cell">{t("modules")}</TableHead>
								<TableHead>{t("locations")}</TableHead>
								<TableHead className="w-12" />
							</TableRow>
						</TableHeader>
						<TableBody>
							{staff.map((m) => (
								<TableRow key={m.userId} className={m.active ? "" : "opacity-50"}>
									<TableCell>
										<div className="font-medium">{m.name}</div>
										<div className="text-xs text-muted-foreground">{m.email}</div>
									</TableCell>
									<TableCell>
										<Badge variant={m.role === "owner" ? "default" : "secondary"}>{roleLabel(m.role)}</Badge>
										{!m.active && <Badge variant="outline" className="ml-1">{t("disabled")}</Badge>}
									</TableCell>
									<TableCell className="hidden max-w-xs text-xs md:table-cell">{m.modules.map((x) => tm(x)).join(", ") || "—"}</TableCell>
									<TableCell className="text-sm">{locName(m.locationIds)}</TableCell>
									<TableCell>
										{m.role !== "owner" && m.userId !== me?.id && (isOwner || m.role !== "admin") && (
											<Button size="icon" variant="ghost" aria-label={tc("edit")}
												onClick={() => setForm({ userId: m.userId, name: m.name, email: m.email, password: "", role: m.role as AssignableRole, modules: m.modules, allLocations: m.locationIds === null, locationIds: m.locationIds ?? [], active: m.active })}>
												<FilePenIcon className="h-4 w-4" />
											</Button>
										)}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				)}
			</CardContent>

			<Dialog open={form !== null} onOpenChange={(o) => !o && setForm(null)}>
				<DialogContent className="max-h-[90vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle>{form?.userId === null ? t("add") : form?.name}</DialogTitle>
						{form?.userId !== null && <DialogDescription>{form?.email}</DialogDescription>}
					</DialogHeader>
					{form && (
						<div className="grid gap-4">
							{form.userId === null && (
								<>
									<div className="grid gap-1"><Label htmlFor="s-name">{tc("name")}</Label><Input id="s-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
									<div className="grid gap-1"><Label htmlFor="s-email">{tc("email")}</Label><Input id="s-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
									<div className="grid gap-1"><Label htmlFor="s-pass">{t("password")}</Label><Input id="s-pass" type="text" autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={t("passwordHint")} /></div>
								</>
							)}
							<div className="grid gap-1">
								<Label htmlFor="s-role">{t("role")}</Label>
								<select id="s-role" className="h-9 rounded-md border bg-background px-2 text-sm" value={form.role} onChange={(e) => setForm(setRole(form, e.target.value as AssignableRole))}>
									{roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
								</select>
								<span className="text-xs text-muted-foreground">{t(`roleHelp_${form.role}` as "roleHelp_admin")}</span>
							</div>

							{form.role === "admin" ? (
								<fieldset className="grid gap-1">
									<legend className="mb-1 text-sm font-medium">{t("grantModules")}</legend>
									{ADMIN_GRANTABLE.map((mod) => (
										<label key={mod} className="flex items-center gap-2 text-sm">
											<input type="checkbox" checked={form.modules.includes(mod)}
												onChange={(e) => setForm({ ...form, modules: e.target.checked ? [...form.modules, mod] : form.modules.filter((x) => x !== mod) })} />
											{tm(mod)}
										</label>
									))}
								</fieldset>
							) : (
								<div className="text-sm"><span className="font-medium">{t("modules")}:</span> {roleModules(form.role, []).map((x) => tm(x)).join(", ")}</div>
							)}

							<fieldset className="grid gap-1">
								<legend className="mb-1 text-sm font-medium">{form.role === "cashier" ? t("shop") : t("locations")}</legend>
								{form.role === "cashier" ? (
									<select aria-label={t("shop")} className="h-9 rounded-md border bg-background px-2 text-sm" value={form.locationIds[0] ?? ""}
										onChange={(e) => setForm({ ...form, locationIds: [Number(e.target.value)] })}>
										{shops.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
									</select>
								) : (
									<>
										<label className="flex items-center gap-2 text-sm">
											<input type="checkbox" checked={form.allLocations} onChange={(e) => setForm({ ...form, allLocations: e.target.checked })} />
											{t("allLocations")}
										</label>
										{!form.allLocations && locations.map((l) => (
											<label key={l.id} className="ml-5 flex items-center gap-2 text-sm">
												<input type="checkbox" checked={form.locationIds.includes(l.id)}
													onChange={(e) => setForm({ ...form, locationIds: e.target.checked ? [...form.locationIds, l.id] : form.locationIds.filter((x) => x !== l.id) })} />
												{l.name}
											</label>
										))}
									</>
								)}
							</fieldset>

							{form.userId !== null && (
								<label className="flex items-center gap-2 text-sm">
									<input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
									{t("canLogIn")}
								</label>
							)}
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setForm(null)}>{tc("cancel")}</Button>
						<Button
							disabled={
								create.isPending || update.isPending || !form ||
								(form.userId === null && (!form.name || !form.email || form.password.length < 8)) ||
								(form.role === "admin" && form.modules.length === 0) ||
								(!form.allLocations && form.locationIds.length === 0)
							}
							onClick={submit}
						>
							{form?.userId === null ? t("create") : tc("save")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</Card>
	);
}
