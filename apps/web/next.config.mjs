import path from "node:path";
import { fileURLToPath } from "node:url";
import createNextIntlPlugin from "next-intl/plugin";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server for hosting (e.g. Prisma Compute). Opt-in so the
  // Docker setup that runs `next start` keeps working.
  ...(process.env.NEXT_OUTPUT_STANDALONE === "1"
    ? {
        output: "standalone",
        outputFileTracingRoot: path.join(__dirname, "../.."),
        // SQL migrations are read from disk at boot (src/lib/db/migrate.ts).
        outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
      }
    : {}),
  basePath: process.env.BASE_PATH || "",
  env: {
    NEXT_PUBLIC_BASE_PATH: process.env.BASE_PATH || "",
  },
  serverExternalPackages: [
    "@electric-sql/pglite",
    "pg",
    "@prisma/composer",
    "@prisma/composer-prisma-cloud",
    // one shared copy for service.input() schema validation
    "arktype",
    "@ark/schema",
    "@ark/util",
  ],
  typescript: {
    ignoreBuildErrors: true,
  },
};

export default withNextIntl(nextConfig);
