import { MAX_IMAGE_BYTES } from "@/features/media/types";
import { receipt, suggestionRequest } from "@/mobile-api/v1/changes";
import { encodeChange, saved, type Change } from "../records/changes";
import { liveWebsite, testWebsite } from "../records/links";
import {
  loadRecords,
  loadArtwork,
  type Destination,
  type Artwork,
} from "../records/load";
import type { z } from "zod";
import {
  appleExchangeRequest,
  appleOptions,
  appleStartRequest,
  appleStartResponse,
  errorResponse,
  createdResponse,
  operationKey,
  googleOptions,
  googleStartRequest,
  googleStartResponse,
  sessionResponse,
  signInResponse,
} from "@/mobile-api/v1/contracts";

export type Session = z.infer<typeof sessionResponse>;
export type Failure =
  | z.infer<typeof errorResponse>["error"]["code"]
  | "google_canceled"
  | "apple_canceled"
  | "connection"
  | "storage"
  | "local_only"
  | "sent"
  | "password-setup"
  | "recovery";
export class RequestError extends Error {
  constructor(
    readonly code: Failure,
    readonly retryAt = 0,
  ) {
    super(code);
  }
}

export function apiOrigin(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.origin !== value ||
    url.username ||
    url.password
  )
    throw new Error("Expected an HTTPS origin without a path");
  return value;
}

export type Action =
  | "sessions"
  | "registration"
  | "verification"
  | "verification/resend"
  | "password-setup"
  | "recovery";

type Method = "GET" | "POST" | "DELETE";

export type OwnerMode = "read" | "create";

// Independent of the server check. Keyed saves have a separate, narrow allowlist.
function allowsOwnerRequest(
  mode: OwnerMode,
  method: Method,
  path: string,
  token?: string,
  key?: string,
) {
  if (key !== undefined)
    return (
      mode === "create" &&
      !!token &&
      !!key &&
      ((method === "GET" && path === "operations/current") ||
        (method === "POST" &&
          (path === "lists" || /^lists\/[\w-]+\/wishes$/.test(path))))
    );
  if (method === "POST") return path === "sessions" && token === undefined;
  if (!token) return false;
  if (path === "session") return true;
  if (method !== "GET") return false;
  return (
    /^(lists|reservations)\?page=\d+$/.test(path) ||
    /^lists\/[\w-]+(?:\/wishes(?:\?page=\d+|\/[\w-]+))?$/.test(path) ||
    /^media\/[\w-]+(?:\?w=\d+)?$/.test(path)
  );
}

export function createApi(
  origin: string,
  transport: typeof fetch,
  ownerMode?: OwnerMode,
) {
  const owner = ownerMode ?? (origin === liveWebsite ? "read" : undefined);
  if (owner && origin !== liveWebsite && origin !== testWebsite)
    throw new Error("Unexpected owner API origin");
  const base = `${apiOrigin(origin)}/api/v1`;
  async function send(
    path: string,
    method: Method,
    signal: AbortSignal,
    token?: string,
    body?: unknown,
    key?: string,
  ) {
    if (owner && !allowsOwnerRequest(owner, method, path, token, key))
      throw new RequestError("unavailable");
    const response = await transport(`${base}/${path}`, {
      method,
      signal,
      redirect: "error",
      credentials: "omit",
      headers: {
        Accept:
          path === "media/suggestion"
            ? "image/jpeg, image/png, image/webp"
            : path.startsWith("media/")
              ? "image/webp"
              : "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(key ? { "Idempotency-Key": operationKey.parse(key) } : {}),
        ...(body && !(body instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body:
        body instanceof FormData
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,
    });
    if (response.redirected) throw new RequestError("connection");
    if (!response.ok) {
      if (response.status === 401 && token)
        throw new RequestError("session_required");
      const { error } = errorResponse.parse(await response.json());
      const seconds = Number(response.headers.get("retry-after"));
      throw new RequestError(
        error.code,
        response.status === 429 && Number.isFinite(seconds)
          ? Date.now() + seconds * 1000
          : 0,
      );
    }
    return response;
  }
  function get(token: string | undefined, signal: AbortSignal) {
    return async (path: string) => {
      const response = await send(path, "GET", signal, token);
      if (response.status !== 200) throw new RequestError("connection");
      return response;
    };
  }
  return {
    async change(
      input: Change,
      key: string,
      token: string,
      signal: AbortSignal,
    ) {
      if (
        owner &&
        input.kind === "list" &&
        (input.input.access !== "PRIVATE" ||
          input.input.reservationsEnabled !== false ||
          (input.input.theme ?? "classic") !== "classic")
      )
        throw new RequestError("unavailable");
      const { path, body } = encodeChange(input);
      const response = await send(
        path,
        input.kind === "cancel" ? "DELETE" : "POST",
        signal,
        token,
        body,
        key,
      );
      if (input.kind === "cancel") {
        if (response.status !== 204) throw new RequestError("connection");
        return saved(input, input.reservationId);
      }
      if (response.status !== 201) throw new RequestError("connection");
      return saved(input, createdResponse.parse(await response.json()).id);
    },
    async lookup(key: string, token: string, signal: AbortSignal) {
      const response = await send(
        "operations/current",
        "GET",
        signal,
        token,
        undefined,
        key,
      );
      const result = receipt.parse(await response.json());
      if (owner && result.kind !== "list" && result.kind !== "wish")
        throw new RequestError("unavailable");
      return result;
    },
    async suggest(
      listId: string,
      url: string,
      token: string,
      signal: AbortSignal,
    ) {
      const response = await send(
        "media/suggestion",
        "POST",
        signal,
        token,
        suggestionRequest.parse({ listId, url }),
      );
      if (response.status === 204) return null;
      if (
        response.status !== 200 ||
        !/^image\/(jpeg|png|webp)$/.test(
          response.headers.get("content-type") ?? "",
        )
      )
        throw new RequestError("connection");
      const image = await response.blob();
      if (!image.size || image.size > MAX_IMAGE_BYTES)
        throw new RequestError("too_large");
      return image;
    },
    records: (
      target: Destination,
      token: string | undefined,
      signal: AbortSignal,
    ) => loadRecords(get(token, signal), target),
    artwork: (
      source: Artwork,
      size: number,
      token: string | undefined,
      signal: AbortSignal,
    ) => loadArtwork(get(token, signal), source, size),
    async appleOptions(signal: AbortSignal, token?: string) {
      const response = await send("apple", "GET", signal, token);
      return appleOptions.parse(await response.json()).action;
    },
    async appleStart(
      input: z.infer<typeof appleStartRequest>,
      signal: AbortSignal,
      token?: string,
    ) {
      const response = await send(
        "apple/start",
        "POST",
        signal,
        token,
        appleStartRequest.parse(input),
      );
      if (response.status !== 201) throw new RequestError("apple_failed");
      return appleStartResponse.parse(await response.json());
    },
    async appleExchange(
      input: z.infer<typeof appleExchangeRequest>,
      signal: AbortSignal,
      token?: string,
    ) {
      const response = await send(
        "apple/exchange",
        "POST",
        signal,
        token,
        appleExchangeRequest.parse(input),
      );
      if (response.status !== 201) throw new RequestError("apple_failed");
      return signInResponse.parse(await response.json());
    },
    async googleOptions(signal: AbortSignal, token?: string) {
      const response = await send("google", "GET", signal, token);
      return googleOptions.parse(await response.json());
    },
    async googleStart(
      input: z.infer<typeof googleStartRequest>,
      signal: AbortSignal,
      token?: string,
    ) {
      const response = await send(
        "google/start",
        "POST",
        signal,
        token,
        googleStartRequest.parse(input),
      );
      if (response.status !== 201) throw new RequestError("google_failed");
      return googleStartResponse.parse(await response.json());
    },
    async googleExchange(input: unknown, signal: AbortSignal, token?: string) {
      const response = await send(
        "google/exchange",
        "POST",
        signal,
        token,
        input,
      );
      if (response.status !== 201) throw new RequestError("google_failed");
      return signInResponse.parse(await response.json());
    },
    async read(token: string, signal: AbortSignal) {
      const response = await send("session", "GET", signal, token);
      if (response.status !== 200) throw new RequestError("connection");
      const current = sessionResponse.parse(await response.json());
      if (owner && !current.user.emailVerified)
        throw new RequestError("session_required");
      return current;
    },
    async submit(
      path: Action,
      body: unknown,
      signal: AbortSignal,
      token?: string,
    ) {
      const response = await send(path, "POST", signal, token, body);
      if (
        path === "verification/resend" ||
        path === "recovery" ||
        path === "password-setup"
      ) {
        if (response.status !== 204) throw new RequestError("connection");
        return null;
      }
      if (response.status !== 201) throw new RequestError("connection");
      const issued = signInResponse.parse(await response.json());
      if (owner && !issued.user.emailVerified)
        throw new RequestError("session_required");
      return issued;
    },
    async revoke(token: string, signal: AbortSignal) {
      const response = await send("session", "DELETE", signal, token);
      if (response.status !== 204) throw new RequestError("connection");
    },
  };
}
