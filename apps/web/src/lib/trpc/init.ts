import {
  router,
  createCallerFactory,
  publicProcedure,
  protectedProcedure,
  type TRPCContext,
} from "@finopenpos/api";
import { TRPCError } from "@trpc/server";
import { getAuthUser } from "@/lib/auth-guard";
import { getMembership, type Role } from "@/lib/business";

export { router, createCallerFactory, publicProcedure, protectedProcedure };
export type { TRPCContext };

/**
 * Every signed-in member acts for the one business: ctx.user.id is the
 * business uid (the owner's id) that all data is stored under, and
 * ctx.actor is the person who is actually signed in, with their role.
 */
export const createTRPCContext = async (): Promise<TRPCContext> => {
  const authUser = await getAuthUser();
  if (!authUser) return { user: null, actor: null };
  const membership = await getMembership(authUser.id);
  if (!membership) return { user: null, actor: null };
  return {
    user: { id: membership.businessUid, name: authUser.name, email: authUser.email },
    actor: {
      id: authUser.id,
      name: authUser.name,
      email: authUser.email,
      role: membership.role,
      locationId: membership.locationId,
    },
  };
};

/** Procedure limited to some roles. Without an actor (tests, scripts) it acts as owner. */
export const roleProcedure = (...roles: Role[]) =>
  protectedProcedure.use(({ ctx, next }) => {
    const role = ctx.actor?.role ?? "owner";
    if (!roles.includes(role)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Your role cannot do this." });
    }
    return next({ ctx });
  });

export const managerProcedure = roleProcedure("owner", "manager");
export const ownerProcedure = roleProcedure("owner");
