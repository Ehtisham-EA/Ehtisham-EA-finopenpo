import { createAuth } from "@finopenpos/auth";
import { db } from "./db";
import { serverUrls } from "@finopenpos/env/server";

export const auth = createAuth({
  db: db as any,
  baseURL: serverUrls.betterAuthUrl,
  // Only the first account (the owner) may sign up; staff are added by the owner.
  canSignUp: async () => {
    const { isFirstSignup } = await import("./business");
    return isFirstSignup();
  },
});
