export async function register() {
	if (process.env.NEXT_RUNTIME === "nodejs") {
		// On Prisma Compute: expose the platform's DB URL and auth settings as env vars.
		const { applyComputeRuntimeConfig } = await import("@/lib/runtime-config");
		await applyComputeRuntimeConfig();

		// Hosted Postgres: create/upgrade tables before anything queries them.
		if (process.env.DATABASE_URL) {
			const { runMigrations } = await import("@/lib/db/migrate");
			await runMigrations();
		}

		// Boot dos addons antes de qualquer request (setup + contexto)
		const { bootAddons, seedInstalledAddons } = await import(
			"@/lib/addons/bootstrap"
		);
		await bootAddons();

		const { seed } = await import("@/lib/db/seed");
		await seed();

		// Locations + per-location stock ledger (idempotent one-time setup)
		const { getBusinessUid } = await import("@/lib/business");
		const businessUid = await getBusinessUid();
		if (businessUid) {
			const { ensureLocationSetup } = await import("@/lib/es/setup");
			await ensureLocationSetup(businessUid);
			const { ensureDemoTeam } = await import("@/lib/es/setup");
			await ensureDemoTeam(businessUid);

			// Creates this month's instance of each recurring expense (rent, payroll, ...).
			const { materialiseRecurringExpenses } = await import("@/lib/es/expenses");
			const created = await materialiseRecurringExpenses(businessUid);
			if (created > 0) console.log(`[setup] ${created} recurring expense(s) created for this month`);
		}

		// Seeds dos addons (dados de referência, ex.: municípios IBGE)
		await seedInstalledAddons();
	}
}
