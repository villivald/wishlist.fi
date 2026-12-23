import type { z } from "zod";
import { RateLimitError } from "@/features/auth/service/security";
import { PostingError } from "@/features/moderation/posting-rules";
import { validateSession } from "@/lib/lucia";
import { acceptsDeviceUser, mobileAccess } from "./access";
import type { errorResponse } from "./contracts";

type ErrorCode = z.infer<typeof errorResponse>["error"]["code"];
const headers = { "Cache-Control": "private, no-store" };
export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
export const done = () => new Response(null, { status: 204, headers });

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
  ) {
    super(code);
  }
}

// New handlers default to the isolated test environment. Each owner scope
// must explicitly opt in to its production modes.
const createEndpoint =
  (scope: "test" | "pilot" | "create" | "daily") =>
  <Args extends unknown[]>(
    handle: (request: Request, ...args: Args) => Promise<Response>,
    query?: "page" | "w" | readonly string[],
  ) =>
  async (request: Request, ...args: Args) => {
    try {
      const access = mobileAccess();
      if (
        access.mode === "off" ||
        (access.mode !== "test" &&
          (scope === "test" ||
            (scope === "create" &&
              access.mode !== "owner-create" &&
              access.mode !== "owner-daily") ||
            (scope === "daily" && access.mode !== "owner-daily") ||
            request.headers.get("host") !== "wishlist.fi"))
      )
        throw new ApiError(404, "not_found");
      const url = new URL(request.url);
      const allowed = typeof query === "string" ? [query] : query;
      for (const key of url.searchParams.keys()) {
        if (
          !allowed?.includes(key) ||
          url.searchParams.getAll(key).length !== 1
        )
          throw new ApiError(400, "invalid_request");
      }
      if (url.search && !url.searchParams.size)
        throw new ApiError(400, "invalid_request");
      // Next.js can supply an empty stream for a bodyless DELETE.
      if (request.method !== "POST" && request.body) {
        const reader = request.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value.length) {
            void reader.cancel().catch(() => undefined);
            throw new ApiError(400, "invalid_request");
          }
        }
      }
      return await handle(request, ...args);
    } catch (error) {
      if (error instanceof PostingError)
        return json(
          { error: { code: error.code } },
          error.code === "rules_required" ? 403 : 422,
        );
      if (error instanceof RateLimitError) {
        const response = json({ error: { code: "rate_limited" } }, 429);
        response.headers.set(
          "Retry-After",
          String(
            Math.max(
              1,
              Math.ceil((error.retryAt.getTime() - Date.now()) / 1000),
            ),
          ),
        );
        return response;
      }
      if (error instanceof ApiError)
        return json({ error: { code: error.code } }, error.status);
      return json({ error: { code: "server_error" } }, 500);
    }
  };

export function supportsDailyUse() {
  const { mode } = mobileAccess();
  return mode === "test" || mode === "owner-daily";
}

export const dailyEndpoint = createEndpoint("daily");

// Installed clients validate strict JSON. Extend only the requested views.
export const includesFavorites = (request: Request) =>
  request.headers.get("X-Wishlist-Favorites") === "1" && supportsDailyUse();
export const includesWishCounts = (request: Request) =>
  request.headers.get("X-Wishlist-Counts") === "1" && supportsDailyUse();
export const includesProfileSettings = (request: Request) =>
  request.headers.get("X-Wishlist-Profile") === "2";
export const endpoint = createEndpoint("test");
export const creationEndpoint = createEndpoint("create");
const pilotEndpoint = createEndpoint("pilot");
export const signInEndpoint = (
  handle: (request: Request) => Promise<Response>,
) =>
  pilotEndpoint(async (request) => {
    await requireAnonymous(request);
    return handle(request);
  });

type Device = Awaited<ReturnType<typeof deviceSession>>;
export function ownerEndpoint<Args extends unknown[]>(
  handle: (
    device: Device,
    request: Request,
    ...args: Args
  ) => Promise<Response>,
  query?: "page" | "w",
) {
  return pilotEndpoint(
    async (request, ...args: Args) =>
      handle(await deviceSession(request), request, ...args),
    query,
  );
}

// Only the test environment supports signed-out visits. An invalid credential
// must never silently downgrade a request to a public view.
export async function viewer(request: Request) {
  if (mobileAccess().mode === "test" && !request.headers.has("authorization"))
    return null;
  const { user } = await deviceSession(request);
  return user.emailVerified ? user.id : null;
}

export function viewingEndpoint<Args extends unknown[]>(
  handle: (
    userId: string | null,
    request: Request,
    ...args: Args
  ) => Promise<Response>,
  query?: "page" | "w" | readonly string[],
) {
  return pilotEndpoint(
    async (request, ...args: Args) =>
      handle(await viewer(request), request, ...args),
    query,
  );
}

export async function readJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = 8192,
): Promise<T> {
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      request.headers.get("content-type") ?? "",
    )
  )
    throw new ApiError(415, "unsupported_media_type");
  const bytes = await readBytes(request, maxBytes);
  try {
    return parseFlatJson(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      schema,
    );
  } catch {
    throw new ApiError(400, "invalid_request");
  }
}

export async function readBytes(request: Request, maxBytes: number) {
  if (Number(request.headers.get("content-length")) > maxBytes)
    throw new ApiError(413, "too_large");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "invalid_request");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw new ApiError(413, "too_large");
      }
      chunks.push(value);
      length += value.length;
    }
    return Buffer.concat(chunks, length);
  } finally {
    reader.releaseLock();
  }
}

export function parseFlatJson<T>(text: string, schema: z.ZodType<T>): T {
  try {
    const input = JSON.parse(text);
    const parsed = schema.safeParse(input);
    // Request bodies are flat. Count key strings before JSON.parse's last-key-wins
    // behavior can hide duplicates, including escaped forms of the same key.
    const keys = text.match(/"(?:[^"\\]|\\.)*"\s*(?=:)/g);
    if (parsed.success && (keys?.length ?? 0) === Object.keys(input).length)
      return parsed.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
  }
  throw new ApiError(400, "invalid_request");
}

export async function deviceSession(request: Request) {
  const match = /^Bearer ([a-z2-7]{32})$/.exec(
    request.headers.get("authorization") ?? "",
  );
  if (match) {
    const auth = await validateSession(match[1], "MOBILE");
    if (auth.user && acceptsDeviceUser(auth.user)) return auth;
  }
  throw new ApiError(401, "session_required");
}

export async function requireAnonymous(request: Request) {
  if (request.headers.has("authorization")) {
    await deviceSession(request);
    throw new ApiError(400, "invalid_request");
  }
}
