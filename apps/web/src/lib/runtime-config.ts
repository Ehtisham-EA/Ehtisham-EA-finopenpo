/**
 * Bridges Prisma Compute runtime values into the environment variables the
 * app already reads (DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL).
 *
 * Outside Prisma Compute (local dev, Docker, tests) service.load() is not
 * available, and the app keeps using its normal environment variables.
 */
export async function applyComputeRuntimeConfig(): Promise<boolean> {
	try {
		const { default: service } = await import("../../service");
		const { db } = service.load();
		const input = service.input();
		process.env.DATABASE_URL ??= db.url;
		process.env.BETTER_AUTH_SECRET ??= input.authSecret.expose();
		process.env.BETTER_AUTH_URL ??= String(input.authUrl);
		(process.env as Record<string, string | undefined>).NODE_ENV ??= "production";
		console.log("[runtime-config] using Prisma Compute database and auth settings");
		return true;
	} catch (err) {
		// Expected outside Prisma Compute; logged so a misconfiguration is visible.
		console.log(
			"[runtime-config] Prisma Compute settings not available:",
			err instanceof Error ? err.message : err,
		);
		return false;
	}
}
