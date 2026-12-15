import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { routeTree } from "@/routeTree.gen";

describe("GCUI & Gateway Routing Isolation & Pre-Render Contract", () => {
  it("matches /dashboard gateway, explicit /classic, /gcui, and /gcui/dashboard cleanly", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes("/").at(-1)?.routeId).not.toBe(rootRouteId);
    expect(router.matchRoutes("/dashboard").at(-1)?.routeId).toBe("/dashboard");
    expect(router.matchRoutes("/classic").at(-1)?.routeId).toBe("/classic");
    expect(router.matchRoutes("/gcui").at(-1)?.routeId).toBe("/gcui/");
    expect(router.matchRoutes("/gcui/dashboard").at(-1)?.routeId).toBe("/gcui/dashboard");
  });
});
