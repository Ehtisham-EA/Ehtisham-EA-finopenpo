import { initTRPC, TRPCError } from "@trpc/server";
import type { OpenApiMeta } from "trpc-to-openapi";
import superjson from "superjson";

export interface BaseUser {
  id: string;
  name: string;
  email: string;
}

/** The person actually signed in (ctx.user is the business they act for). */
export interface Actor extends BaseUser {
  role: "owner" | "admin" | "finance" | "operations" | "cashier";
  /** Modules this person may use (see apps/web/src/lib/permissions.ts). */
  modules: string[];
  /** Locations this person may see; null = all. */
  locationIds: number[] | null;
}

export interface TRPCContext {
  /** The business: id is the business uid all data is stored under. */
  user: BaseUser | null;
  actor?: Actor | null;
}

const t = initTRPC.context<TRPCContext>().meta<OpenApiMeta>().create({
  transformer: superjson,
});

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;
export const publicProcedure = t.procedure;

export const protectedProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});

export type { OpenApiMeta };
