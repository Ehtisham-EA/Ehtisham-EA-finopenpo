"use client";

import { Badge } from "@finopenpos/ui/components/badge";
import { Button } from "@finopenpos/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@finopenpos/ui/components/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@finopenpos/ui/components/dialog";
import { Input } from "@finopenpos/ui/components/input";
import { Label } from "@finopenpos/ui/components/label";
import { Skeleton } from "@finopenpos/ui/components/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@finopenpos/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useTRPC } from "@/lib/trpc/client";

type StaffRole = "manager" | "staff";

export default function StaffPage() {
	const trpc = useTRPC();
	const qc = useQueryClient();
	const t = useTranslations("staff");
	const tc = useTranslations("common");
	const { data: staff = [], isLoading, error } = useQuery(trpc.staff.list.queryOptions());
	const { data: locations = [] } = useQuery(trpc.locations.list.queryOptions());
	const [form, setForm] = useState<{ name: string; email: string; password: string; role: StaffRole; locationId: string } | null>(null);

	const refresh = () => qc.invalidateQueries(trpc.staff.list.queryOptions());
	const create = useMutation(
		trpc.staff.create.mutationOptions({
			onSuccess: () => { refresh(); setForm(null); toast.success(t("created")); },
			onError: (e) => toast.error(e.message),
		}),
	);
	const update = useMutation(
		trpc.staff.update.mutationOptions({ onSuccess: () => refresh(), onError: (e) => toast.error(e.message) }),
	);

	const locName = (id: number | null) => (id === null ? t("anyLocation") : (locations.find((l) => l.id === id)?.name ?? "—"));

	if (error) return <Card><CardContent className="p-6 text-sm text-muted-foreground">{t("ownerOnly")}</CardContent></Card>;

	return (
		<Card>
			<CardHeader className="flex flex-row items-center justify-between">
				<CardTitle>{t("title")}</CardTitle>
				<Button size="sm" onClick={() => setForm({ name: "", email: "", password: "", role: "staff", locationId: String(locations.find((l) => l.kind === "shop")?.id ?? "") })}>
					<PlusCircle className="mr-2 h-4 w-4" /> {t("add")}
				</Button>
			</CardHeader>
			<CardContent>
				<p className="mb-4 text-sm text-muted-foreground">{t("explainer")}</p>
				{isLoading ? (
					<Skeleton className="h-32" />
				) : (
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>{tc("name")}</TableHead>
								<TableHead>{tc("email")}</TableHead>
								<TableHead>{t("role")}</TableHead>
								<TableHead>{t("location")}</TableHead>
								<TableHead>{t("access")}</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{staff.map((m) => (
								<TableRow key={m.userId}>
									<TableCell className="font-medium">{m.name}</TableCell>
									<TableCell>{m.email}</TableCell>
									<TableCell>
										{m.role === "owner" ? (
											<Badge>{t("owner")}</Badge>
										) : (
											<select aria-label={t("role")} className="h-8 rounded-md border bg-background px-2 text-sm" value={m.role} onChange={(e) => update.mutate({ userId: m.userId, role: e.target.value as StaffRole })}>
												<option value="staff">{t("staffRole")}</option>
												<option value="manager">{t("manager")}</option>
											</select>
										)}
									</TableCell>
									<TableCell>
										{m.role === "owner" ? (
											locName(null)
										) : (
											<select aria-label={t("location")} className="h-8 rounded-md border bg-background px-2 text-sm" value={m.locationId ?? ""} onChange={(e) => update.mutate({ userId: m.userId, locationId: e.target.value ? Number(e.target.value) : null })}>
												<option value="">{t("anyLocation")}</option>
												{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
											</select>
										)}
									</TableCell>
									<TableCell>
										{m.role === "owner" ? (
											"—"
										) : (
											<Button size="sm" variant={m.active ? "outline" : "default"} onClick={() => update.mutate({ userId: m.userId, active: !m.active })}>
												{m.active ? t("disable") : t("enable")}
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
				<DialogContent>
					<DialogHeader><DialogTitle>{t("add")}</DialogTitle></DialogHeader>
					{form && (
						<div className="grid gap-3">
							<div className="grid gap-1"><Label htmlFor="s-name">{tc("name")}</Label><Input id="s-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
							<div className="grid gap-1"><Label htmlFor="s-email">{tc("email")}</Label><Input id="s-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
							<div className="grid gap-1"><Label htmlFor="s-pass">{t("password")}</Label><Input id="s-pass" type="text" autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={t("passwordHint")} /></div>
							<div className="grid gap-1">
								<Label htmlFor="s-role">{t("role")}</Label>
								<select id="s-role" className="h-9 rounded-md border bg-background px-2 text-sm" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole })}>
									<option value="staff">{t("staffRole")}</option>
									<option value="manager">{t("manager")}</option>
								</select>
							</div>
							<div className="grid gap-1">
								<Label htmlFor="s-loc">{t("location")}</Label>
								<select id="s-loc" className="h-9 rounded-md border bg-background px-2 text-sm" value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })}>
									<option value="">{t("anyLocation")}</option>
									{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
								</select>
							</div>
						</div>
					)}
					<DialogFooter>
						<Button variant="outline" onClick={() => setForm(null)}>{tc("cancel")}</Button>
						<Button
							disabled={create.isPending || !form || !form.name || !form.email || form.password.length < 8}
							onClick={() => form && create.mutate({ name: form.name, email: form.email, password: form.password, role: form.role, locationId: form.locationId ? Number(form.locationId) : null })}
						>
							{t("create")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</Card>
	);
}
