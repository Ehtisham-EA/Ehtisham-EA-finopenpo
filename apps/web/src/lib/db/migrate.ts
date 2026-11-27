import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pglite } from ".";

/**
 * Applies the SQL migrations in ./drizzle to a hosted Postgres database at boot.
 * Skipped for databases that were set up with `drizzle-kit push` (tables exist
 * but no migration journal), so existing installs are left untouched.
 */
export async function runMigrations(): Promise<void> {
	const res = await pglite.query<{ events: string | null; journal: string | null }>(
		"SELECT to_regclass('public.events')::text AS events, to_regclass('drizzle.__drizzle_migrations')::text AS journal",
	);
	const { events, journal } = res.rows[0] ?? {};
	if (events && !journal) {
		console.log("[db] schema already present (db:push); skipping migrations");
		return;
	}
	await migrate(db as never, {
		migrationsFolder: path.join(process.cwd(), "drizzle"),
	});
	console.log("[db] migrations applied");
}
