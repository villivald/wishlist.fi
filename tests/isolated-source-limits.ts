import { randomUUID } from "node:crypto";
import { vi } from "vitest";

// Use the real source limits in a separate bucket so this suite can run
// alongside a phone or browser review on the same local API.
vi.mock("@/features/auth/service/request-limit", async (importOriginal) => {
  const limits =
    await importOriginal<
      typeof import("@/features/auth/service/request-limit")
    >();
  const run = randomUUID();
  return {
    ...limits,
    limitSourceRequest: (scope: string, limit?: number, windowMs?: number) =>
      limits.limitSourceRequest(`${run}:${scope}`, limit, windowMs),
  };
});
