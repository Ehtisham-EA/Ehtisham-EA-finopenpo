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
		process.env.NODE_ENV ??= "production";
		return true;
	} catch {
		return false;
	}
}
