import type { z } from "zod";
import {
  googleExchangeRequest,
  type googleStartResponse,
} from "@/mobile-api/v1/contracts";
import { RequestError } from "./api";

type Flow = z.infer<typeof googleStartResponse>;
type Browser = (
  url: string,
  redirect: string,
  signal: AbortSignal,
) => Promise<string | undefined>;

const openBrowser: Browser = async (url, redirect, signal) => {
  const browser = await import("expo-web-browser");
  if (signal.aborted) throw new RequestError("google_canceled");
  const dismiss = () => browser.dismissAuthSession();
  signal.addEventListener("abort", dismiss, { once: true });
  try {
    const result = await browser.openAuthSessionAsync(url, redirect);
    return result.type === "success" ? result.url : undefined;
  } finally {
    signal.removeEventListener("abort", dismiss);
  }
};

export async function authorizeGoogle(
  flow: Flow,
  clientId: string,
  signal: AbortSignal,
  open: Browser = openBrowser,
) {
  if (signal.aborted) throw new RequestError("google_canceled");
  const start = new URL(flow.url);
  const redirect = `${clientId.split(".").reverse().join(".")}:/oauthredirect`;
  const params = start.searchParams;
  if (
    start.origin !== "https://accounts.google.com" ||
    start.pathname !== "/o/oauth2/v2/auth" ||
    start.username ||
    start.password ||
    start.hash ||
    Object.entries({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: "code",
      scope: "openid email",
      state: flow.state,
      code_challenge_method: "S256",
    }).some(
      ([name, value]) =>
        params.getAll(name).length !== 1 || params.get(name) !== value,
    ) ||
    ["code_challenge", "nonce"].some(
      (name) => params.getAll(name).length !== 1 || !params.get(name),
    )
  )
    throw new RequestError("google_failed");
  const result = await open(flow.url, redirect, signal).catch(() => {
    throw new RequestError(
      signal.aborted ? "google_canceled" : "google_failed",
    );
  });
  if (!result || signal.aborted) throw new RequestError("google_canceled");
  if (!result.startsWith(`${redirect}?`) || result.includes("#"))
    throw new RequestError("google_failed");
  const query = new URLSearchParams(result.slice(redirect.length + 1));
  if (query.getAll("state").length !== 1 || query.get("state") !== flow.state)
    throw new RequestError("google_failed");
  if (query.has("error") || query.getAll("code").length !== 1)
    throw new RequestError(
      query.getAll("error").length === 1 &&
        !query.has("code") &&
        query.get("error") === "access_denied"
        ? "google_canceled"
        : "google_failed",
    );
  const proof = googleExchangeRequest.safeParse({
    state: flow.state,
    verifier: flow.verifier,
    code: query.get("code"),
  });
  if (!proof.success) throw new RequestError("google_failed");
  return proof.data;
}
