import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";

type DrizzleDb = Parameters<typeof drizzleAdapter>[0];

interface AuthOptions {
  db: DrizzleDb;
  baseURL?: string;
  trustedOrigins?: string[];
  /**
   * Called before email sign-up. Return false to refuse it (e.g. once the
   * business owner exists, staff accounts are created by the owner instead).
   */
  canSignUp?: () => Promise<boolean>;
}

export function createAuth({ db, baseURL, trustedOrigins, canSignUp }: AuthOptions) {
  return betterAuth({
    baseURL,
    database: drizzleAdapter(db, { provider: "pg" }),
    emailAndPassword: { enabled: true },
    trustedOrigins,
    plugins: [nextCookies()],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-up/email" && canSignUp && !(await canSignUp())) {
          throw new APIError("FORBIDDEN", {
            message: "Sign-up is closed. Ask the owner to create your account.",
          });
        }
      }),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
