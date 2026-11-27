import {
  router,
  createCallerFactory,
  publicProcedure,
  protectedProcedure,
  type TRPCContext,
} from "@finopenpos/api";
import { TRPCError } from "@trpc/server";
import { getAuthUser } from "@/lib/auth-guard";
import { getMembership } from "@/lib/business";
import { MODULES, type Module } from "@/lib/permissions";

export { router, createCallerFactory, publicProcedure, protectedProcedure };
export type { TRPCContext };

/**
 * Every signed-in member acts for the one business: ctx.user.id is the
 * business uid (the owner's id) that all data is stored under, and
 * ctx.actor is the person who is actually signed in, with their access.
 */
export const createTRPCContext = async (): Promise<TRPCContext> => {
  const authUser = await getAuthUser();
  if (!authUser) return { user: null, actor: null };
  const m = await getMembership(authUser.id);
  if (!m) return { user: null, actor: null };
  return {
    user: { id: m.businessUid, name: authUser.name, email: authUser.email },
    actor: {
      id: authUser.id,
      name: authUser.name,
      email: authUser.email,
      role: m.role,
      modules: m.modules,
      locationIds: m.locationIds,
    },
  };
};

/**
 * Access of the caller. Without an actor (tests, server scripts, API
 * clients authenticated as the business) everything is allowed.
 */
export function accessOf(ctx: TRPCContext): { modules: Module[]; locationIds: number[] | null; role: string } {
  const a = ctx.actor;
  if (!a) return { modules: [...MODULES], locationIds: null, role: "owner" };
  return { modules: a.modules as Module[], locationIds: a.locationIds, role: a.role };
}

/** Procedure for callers holding at least one of the given modules. */
export const moduleProcedure = (...anyOf: Module[]) =>
  protectedProcedure.use(({ ctx, next }) => {
    const { modules } = accessOf(ctx);
    if (!anyOf.some((m) => modules.includes(m))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to this." });
    }
    return next({ ctx });
  });

/** Throws unless the caller may see/act on this location. */
export function assertLocation(ctx: TRPCContext, locationId: number | null | undefined) {
  const { locationIds } = accessOf(ctx);
  if (locationIds === null) return;
  if (locationId === null || locationId === undefined || !locationIds.includes(locationId)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "That location is outside your access." });
  }
}

/** Location filter for lists: null = no filter. */
export function scopeOf(ctx: TRPCContext): Set<number> | null {
  const { locationIds } = accessOf(ctx);
  return locationIds === null ? null : new Set(locationIds);
}
