import { defineConfig } from "drizzle-kit";

// Hosted Postgres when DATABASE_URL is set; embedded PGLite otherwise.
export default process.env.DATABASE_URL
	? defineConfig({
			dialect: "postgresql",
			out: "./drizzle",
			schema: "./src/lib/db/schema.ts",
			dbCredentials: { url: process.env.DATABASE_URL },
		})
	: defineConfig({
			dialect: "postgresql",
			out: "./drizzle",
			driver: "pglite",
			schema: "./src/lib/db/schema.ts",
			dbCredentials: { url: "./data/pglite" },
		});
