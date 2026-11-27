import { field, secretString } from "@prisma/composer/arktype";
import nextjs from "@prisma/composer/nextjs";
import { compute, rawPostgres } from "@prisma/composer-prisma-cloud";
import { type } from "arktype";

/**
 * Prisma Compute declaration for the web app (Next.js standalone build).
 * Runtime values are read in src/lib/runtime-config.ts via service.load()/input().
 */
export default compute({
	name: "web",
	deps: { db: rawPostgres() },
	input: type({
		authSecret: secretString(),
		authUrl: field(type("string")),
	}),
	build: nextjs({ module: import.meta.url, appDir: "." }),
});
