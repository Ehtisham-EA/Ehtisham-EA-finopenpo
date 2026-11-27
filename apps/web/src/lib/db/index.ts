import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * Database client.
 *
 * - With DATABASE_URL set (production / hosted Postgres): node-postgres pool.
 * - Without it (local dev): embedded PGLite stored in ./data/pglite.
 *
 * `pglite` is kept as the export name for the raw SQL client used by the event
 * store (and mocked by tests); both drivers expose `query(sql, params) -> { rows }`.
 */
type SqlClient = {
	query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

const globalForDb = globalThis as unknown as {
	sqlClient: SqlClient | undefined;
};

function createClient(): SqlClient {
	const url = process.env.DATABASE_URL;
	if (url) {
		return new Pool({
			connectionString: url,
			max: Number(process.env.DB_POOL_MAX ?? 5),
			idleTimeoutMillis: 30_000,
		}) as unknown as SqlClient;
	}
	return new PGlite("./data/pglite") as unknown as SqlClient;
}

export const pglite: SqlClient = globalForDb.sqlClient ?? createClient();
globalForDb.sqlClient = pglite;

export const db = process.env.DATABASE_URL
	? drizzlePg({ client: pglite as unknown as Pool, schema })
	: drizzlePglite({ client: pglite as unknown as PGlite, schema });
