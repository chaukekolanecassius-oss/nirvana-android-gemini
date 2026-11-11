import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    const { accountHeaders } = await import("./account");
    return next({ headers: await accountHeaders() });
  },
);

export const requireSupabaseAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const auth = getRequest().headers.get("authorization");
    if (!auth?.startsWith("Bearer ")) throw new Error("Please sign in to use private connections.");
    const { verifyAccountToken } = await import("./account.server");
    return next({ context: { userId: await verifyAccountToken(auth.slice(7)) } });
  },
);
