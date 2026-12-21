import { describe, expect, it, vi } from "vitest";
import { authorizeGoogle } from "./google";

const clientId = "123456-mobile.apps.googleusercontent.com";
const redirect = "com.googleusercontent.apps.123456-mobile:/oauthredirect";
const state = "a".repeat(32);
const verifier = "b".repeat(43);
const params = new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirect,
  response_type: "code",
  scope: "openid email",
  state,
  code_challenge_method: "S256",
  code_challenge: "challenge",
  nonce: "nonce",
});
const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
const signal = new AbortController().signal;
const flow = { url, verifier, state };
const callback = `${redirect}?state=${state}&code=abc%2F123`;

describe("iOS Google authorization", () => {
  it("keeps the verifier out of the browser and returns it with the code", async () => {
    const open = vi.fn().mockResolvedValue(callback);
    await expect(
      authorizeGoogle(flow, clientId, signal, open),
    ).resolves.toEqual({ state, verifier, code: "abc/123" });
    expect(open).toHaveBeenCalledWith(url, redirect, signal);
    expect(url).not.toContain(verifier);
  });
  it.each([
    url.replace("accounts.google.com", "accounts.google.com.example.org"),
    url.replace(clientId, "another"),
    url.replace("oauthredirect", "other"),
    url.replace("S256", "plain"),
    `${url}&scope=anything`,
    `${url}&nonce=another`,
    `${url}&state=${state}`,
  ])(
    "rejects malformed or mismatched authorization URLs before opening the browser (%#)",
    async (invalid) => {
      const open = vi.fn();
      await expect(
        authorizeGoogle({ ...flow, url: invalid }, clientId, signal, open),
      ).rejects.toMatchObject({ code: "google_failed" });
      expect(open).not.toHaveBeenCalled();
    },
  );
  it.each([
    callback.replace(state, "different"),
    callback.replace(redirect, "another:/oauthredirect"),
    `${callback}&code=other`,
    `${callback}&state=${state}`,
    `${callback}#fragment`,
    `${callback}&error=server_error`,
    `${callback}&error=access_denied`,
    `${redirect}?state=${state}&error=access_denied&error=access_denied`,
    `${redirect}?state=${state}&code=`,
  ])("rejects ambiguous or unrelated callbacks (%#)", async (invalid) => {
    await expect(
      authorizeGoogle(flow, clientId, signal, async () => invalid),
    ).rejects.toMatchObject({ code: "google_failed" });
  });
  it.each([undefined, `${redirect}?state=${state}&error=access_denied`])(
    "handles cancellation (%#)",
    async (value) => {
      await expect(
        authorizeGoogle(flow, clientId, signal, async () => value),
      ).rejects.toMatchObject({ code: "google_canceled" });
    },
  );
  it("reports a browser failure separately from user cancellation", async () => {
    await expect(
      authorizeGoogle(flow, clientId, signal, async () => {
        throw new Error("Cannot present authentication sheet");
      }),
    ).rejects.toMatchObject({ code: "google_failed" });
  });
  it("ignores a late callback after leaving the app", async () => {
    const controller = new AbortController();
    await expect(
      authorizeGoogle(flow, clientId, controller.signal, async () => {
        controller.abort();
        return callback;
      }),
    ).rejects.toMatchObject({ code: "google_canceled" });
  });
});
