import { describe, expect, it, vi } from "vitest";
import { apiOrigin, createApi, RequestError, type Session } from "./api";
import { deviceSession, type State } from "./session";
import { credentials } from "./storage";

const prompt = vi.hoisted(() => vi.fn());
vi.mock("./apple", () => ({ authorizeApple: prompt }));

const disk = vi.hoisted(() => ({ marker: "", keychain: "", reads: 0 }));
vi.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  File: class {
    get exists() {
      return !!disk.marker;
    }
    textSync() {
      return disk.marker;
    }
    write(value: string) {
      disk.marker = value;
    }
    delete() {
      disk.marker = "";
    }
  },
}));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async () => {
    disk.reads++;
    return disk.keychain;
  },
  setItemAsync: async (_key: string, token: string) => {
    disk.keychain = token;
  },
  deleteItemAsync: async () => {
    disk.keychain = "";
  },
}));
const origin = "https://dev.example.test";
const token = "a".repeat(32);
const session: Session = {
  expiresAt: "2027-01-03T00:00:00.000Z",
  user: { id: "user", username: "Aino", locale: "fi", emailVerified: true },
};
function setup() {
  let state: State = { status: "checking" };
  const store = {
    load: vi.fn<() => Promise<string | null>>().mockResolvedValue(token),
    save: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
  };
  const api = {
    records: vi.fn(),
    change: vi.fn(),
    lookup: vi.fn(),
    suggest: vi.fn(),
    artwork: vi.fn(),
    report: vi.fn(),
    postingRules: vi.fn(),
    blocks: vi.fn(),
    changeBlock: vi.fn(),
    links: vi.fn(),
    deletionReview: vi.fn(),
    deletionApple: vi.fn(),
    deleteAccount: vi.fn(),
    groupInbox: vi.fn(),
    group: vi.fn(),
    groupPeople: vi.fn(),
    startGroup: vi.fn(),
    changeGroup: vi.fn(),
    manageLinks: vi.fn(),
    card: vi.fn(),
    openGuest: vi.fn(),
    guestList: vi.fn(),
    guestWish: vi.fn(),
    guestImage: vi.fn(),
    sharing: vi.fn(),
    manageSharing: vi.fn(),
    incoming: vi.fn(),
    invitation: vi.fn(),
    join: vi.fn(),
    favorite: vi.fn(),
    reviewWish: vi.fn(),
    changeWish: vi.fn(),
    listSettings: vi.fn(),
    changeSettings: vi.fn(),
    leaveList: vi.fn(),
    profile: vi.fn(),
    saveProfile: vi.fn(),
    saveEmailLanguage: vi.fn(),
    passwordAction: vi.fn(),
    appleOptions: vi.fn(),
    appleStart: vi.fn(),
    appleExchange: vi.fn(),
    googleOptions: vi.fn(),
    googleStart: vi.fn(),
    googleExchange: vi.fn(),
    read: vi.fn().mockResolvedValue(session),
    submit: vi.fn().mockResolvedValue({ ...session, token }),
    revoke: vi.fn().mockResolvedValue(undefined),
  };
  const device = deviceSession(api, store, (value) => {
    state = value;
  });
  return { api, store, device, current: () => state };
}
describe("iPhone device sessions", () => {
  it("waits for a heart tap before loading Favorites, even when the response is lost", async () => {
    const { device, api } = setup();
    await device.restore();
    const pending = Promise.withResolvers<void>();
    api.favorite.mockReturnValue(pending.promise);
    const signal = new AbortController().signal;
    const write = device.favorite(
      { kind: "list", targetId: "list", saved: true },
      signal,
    );
    const read = device.records({ kind: "favorites", page: 1 }, signal);
    expect(api.records).not.toHaveBeenCalled();
    pending.reject(new Error("offline"));
    await expect(write).rejects.toThrow();
    await read;
    expect(api.records).toHaveBeenCalledTimes(1);
    expect(api.favorite).toHaveBeenCalledTimes(1);
  });

  it("sends only the email locale and requires a confirmed response", async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const api = createApi(origin, transport);
    const { signal } = new AbortController();
    await api.saveEmailLanguage("fi", token, signal);
    expect(transport).toHaveBeenCalledWith(
      `${origin}/api/v1/preferences`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
        body: JSON.stringify({ locale: "fi" }),
      }),
    );
    await expect(
      api.saveEmailLanguage("en", token, signal),
    ).rejects.toMatchObject({ code: "connection" });
  });
  it("only updates mail language after confirmation and reconciles a lost response by reading", async () => {
    const { api, device, current, store } = setup();
    const { signal } = new AbortController();
    await expect(device.emailLanguage(signal, "en")).rejects.toMatchObject({
      code: "session_required",
    });
    expect(api.saveEmailLanguage).not.toHaveBeenCalled();
    await device.restore();
    await expect(device.emailLanguage(signal, "en")).resolves.toBe("en");
    expect(api.saveEmailLanguage).toHaveBeenCalledWith("en", token, signal);
    expect(current().session?.user.locale).toBe("en");
    api.saveEmailLanguage.mockRejectedValueOnce(new RequestError("connection"));
    await expect(device.emailLanguage(signal, "fi")).rejects.toMatchObject({
      code: "connection",
    });
    expect(current().session?.user.locale).toBe("en");
    await expect(device.emailLanguage(signal)).resolves.toBe("fi");
    expect(current().session?.user).toEqual(session.user);
    expect(api.saveEmailLanguage).toHaveBeenCalledTimes(2);
    expect(store.save).not.toHaveBeenCalled();
    const cancelled = new AbortController();
    api.saveEmailLanguage.mockImplementationOnce(() => cancelled.abort());
    await expect(
      device.emailLanguage(cancelled.signal, "en"),
    ).rejects.toMatchObject({ code: "connection" });
    expect(current().session?.user.locale).toBe("fi");
  });
  it("discards a late email language confirmation after changing accounts", async () => {
    const { api, device, current, store } = setup();
    await device.restore();
    const pending = Promise.withResolvers<void>();
    api.saveEmailLanguage.mockReturnValueOnce(pending.promise);
    const result = device.emailLanguage(new AbortController().signal, "en");
    await device.signOut();
    const second = {
      ...session,
      user: { ...session.user, id: "another-user", username: "Emil" },
    };
    store.load.mockResolvedValueOnce("b".repeat(32));
    api.read.mockResolvedValueOnce(second);
    await device.restore();
    pending.resolve();
    await expect(result).rejects.toMatchObject({ code: "connection" });
    expect(current().session).toEqual(second);
  });
  it("only updates the active session after a confirmed profile save", async () => {
    const { api, device, current, store } = setup();
    const update = {
      username: "newname",
      name: "",
      description: "",
      previousName: null,
      previousDescription: null,
      previousImageId: null,
      previousShowPremiumBadge: false,
      showPremiumBadge: false,
      photoAction: "keep" as const,
      previousUsername: "Aino",
    };
    const controller = new AbortController();
    await expect(
      device.saveProfile(update, controller.signal),
    ).rejects.toMatchObject({ code: "session_required" });
    expect(api.saveProfile).not.toHaveBeenCalled();
    await device.restore();
    api.saveProfile.mockRejectedValueOnce(new RequestError("stale_version"));
    await expect(
      device.saveProfile(update, controller.signal),
    ).rejects.toMatchObject({ code: "stale_version" });
    expect(current().session?.user.username).toBe("Aino");
    await device.saveProfile(update, controller.signal);
    expect(api.saveProfile).toHaveBeenLastCalledWith(
      update,
      token,
      controller.signal,
    );
    expect(current().session?.user).toEqual({
      ...session.user,
      username: "newname",
    });
    expect(store.save).not.toHaveBeenCalled();
    api.saveProfile.mockImplementationOnce(() => controller.abort());
    await expect(
      device.saveProfile({ ...update, username: "ignored" }, controller.signal),
    ).rejects.toMatchObject({ code: "connection" });
    expect(current().session?.user.username).toBe("newname");
    api.profile.mockResolvedValueOnce({ username: "confirmed" });
    await device.profile(new AbortController().signal);
    expect(current().session?.user.username).toBe("confirmed");
  });
  it("only persists the Wishlist session after a completed Apple exchange", async () => {
    const { device, current, store, api } = setup();
    store.load.mockResolvedValueOnce(null);
    await device.restore();
    const flow = { state: "one", nonce: "two" };
    const proof = {
      state: flow.state,
      authorizationCode: "code",
      identityToken: "proof",
    };
    api.appleStart.mockResolvedValue(flow);
    api.appleExchange.mockResolvedValue({ ...session, token });
    prompt
      .mockRejectedValueOnce(new RequestError("apple_canceled"))
      .mockResolvedValueOnce(proof);
    const login = () => device.apple({ intent: "sign-in", locale: "fi" });
    await login();
    expect(current()).toMatchObject({
      status: "signedOut",
      notice: "apple_canceled",
      busy: false,
    });
    expect(api.appleExchange).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
    await login();
    expect(api.appleExchange).toHaveBeenCalledWith(
      proof,
      expect.any(AbortSignal),
      undefined,
    );
    expect(store.save).toHaveBeenCalledExactlyOnceWith(token);
    expect(current()).toEqual({ status: "signedIn", session });
  });
  const connection = {
    intent: "connect",
    locale: "fi",
    password: "example",
  } as const;
  const replacement = "b".repeat(32);
  it("rotates the session only after a same-account Apple connection", async () => {
    const { device, api, current, store } = setup();
    await device.restore();
    prompt.mockResolvedValueOnce({ identityToken: "proof" });
    api.appleExchange.mockResolvedValueOnce({ ...session, token: replacement });
    await device.apple(connection);
    expect(api.appleExchange).toHaveBeenCalledWith(
      { identityToken: "proof" },
      expect.any(AbortSignal),
      token,
    );
    expect(store.save).toHaveBeenCalledExactlyOnceWith(replacement);
    expect(current()).toEqual({ status: "signedIn", session });
    await device.appleOptions(new AbortController().signal);
    expect(api.appleOptions).toHaveBeenCalledWith(
      expect.any(AbortSignal),
      replacement,
    );
  });
  it.each([
    { ...session, token },
    {
      ...session,
      token: replacement,
      user: { ...session.user, id: "another" },
    },
    {
      ...session,
      token: replacement,
      user: { ...session.user, emailVerified: false },
    },
  ])(
    "rejects a mismatched Apple replacement and checks the saved session (%#)",
    async (result) => {
      const { device, api, current, store } = setup();
      await device.restore();
      prompt.mockResolvedValueOnce({});
      api.appleExchange.mockResolvedValueOnce(result);
      await device.apple(connection);
      expect(current()).toEqual({
        status: "locked",
        notice: "provider_uncertain",
      });
      expect(store.save).not.toHaveBeenCalled();
      await device.restore();
      expect(current()).toEqual({ status: "signedIn", session });
      expect(api.appleExchange).toHaveBeenCalledOnce();
    },
  );
  it("keeps a rejected password out of the Apple prompt and leaves the session alone", async () => {
    const { device, api, current, store } = setup();
    await device.restore();
    api.appleStart.mockRejectedValueOnce(
      new RequestError("incorrect_password"),
    );
    await device.apple(connection);
    expect(current()).toMatchObject({
      status: "signedIn",
      session,
      notice: "incorrect_password",
    });
    expect(prompt).not.toHaveBeenCalled();
    expect(api.appleExchange).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
  });
  it("rechecks an expired session while loading Apple settings", async () => {
    const { device, api, current, store } = setup();
    await device.restore();
    const expired = new RequestError("session_required");
    api.read.mockRejectedValueOnce(expired);
    api.appleOptions.mockRejectedValueOnce(expired);
    await expect(
      device.appleOptions(new AbortController().signal),
    ).rejects.toBe(expired);
    await vi.waitFor(() => expect(current().status).toBe("signedOut"));
    expect(store.clear).toHaveBeenCalledOnce();
  });
  it("ignores an Apple prompt that returns after sign-out", async () => {
    const { device, current, store, api } = setup();
    await device.restore();
    const pending = Promise.withResolvers<unknown>();
    prompt.mockReturnValueOnce(pending.promise);
    const link = {
      intent: "connect",
      locale: "en",
      password: "example",
    } as const;
    const linking = device.apple(link);
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledOnce());
    expect(api.appleStart).toHaveBeenCalledWith(
      link,
      expect.any(AbortSignal),
      token,
    );
    const logout = device.signOut();
    pending.resolve({});
    await Promise.all([linking, logout]);
    expect(api.appleExchange).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
    expect(current().status).toBe("signedOut");
  });
  it("only sends bearer credentials to the selected HTTPS origin without redirects or cookies", async () => {
    for (const invalid of [
      "http://localhost",
      `${origin}/path`,
      `${origin}?x=1`,
      "https://user@host",
      `${origin}#x`,
    ])
      expect(() => apiOrigin(invalid)).toThrow();
    const transport = vi
      .fn()
      .mockResolvedValueOnce(Response.json(session))
      .mockResolvedValueOnce(Response.json({ ...session, token }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    const api = createApi(origin, transport);
    const signal = new AbortController().signal;
    expect(await api.read(token, signal)).toEqual(session);
    expect(transport).toHaveBeenCalledWith(
      `${origin}/api/v1/session`,
      expect.objectContaining({
        credentials: "omit",
        redirect: "error",
        headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
      }),
    );
    await expect(api.read(token, signal)).rejects.toThrow();
    await expect(api.read(token, signal)).rejects.toMatchObject({
      code: "session_required",
    });
  });
  it("clears retained Keychain items on reinstall and before changing origin", async () => {
    const store = credentials(origin);
    await store.save(token);
    expect(await store.load()).toBe(token);
    disk.marker = "";
    expect(await store.load()).toBeNull();
    expect(disk.keychain).toBe("");
    await store.save(token);
    expect(await credentials("https://other.example.test").load()).toBeNull();
    expect(disk.keychain).toBe("");
    expect(disk.reads).toBe(1);
  });
  it("only persists a successfully issued token and validates again after backgrounding", async () => {
    const { device, current, store, api } = setup();
    store.load.mockResolvedValueOnce(null);
    await device.restore();
    await device.submit("sessions", {});
    expect(store.save).toHaveBeenCalledWith(token);
    expect(current()).toEqual({ status: "signedIn", session });
    device.suspend();
    expect(current()).toEqual({ status: "checking" });
    api.read
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new RequestError("session_required"));
    await device.restore();
    expect(current()).toEqual({ status: "locked", notice: "connection" });
    expect(store.clear).not.toHaveBeenCalled();
    await device.restore();
    expect(store.clear).toHaveBeenCalledOnce();
    expect(current()).toEqual({
      status: "signedOut",
      notice: "session_required",
    });
  });
  it("drops the previous account before revocation and distinguishes offline logout", async () => {
    const { device, current, api, store } = setup();
    await device.restore();
    api.revoke.mockRejectedValueOnce(new Error("offline"));
    const pending = device.signOut();
    expect(current()).toEqual({ status: "signingOut" });
    await pending;
    expect(store.clear).toHaveBeenCalledBefore(api.revoke);
    expect(current()).toEqual({ status: "signedOut", notice: "local_only" });
  });
  it("never restores a stale reply after sign-out", async () => {
    const { device, current, api, store } = setup();
    const slow = Promise.withResolvers<Session>();
    api.read.mockReturnValueOnce(slow.promise);
    const lookup = device.restore();
    await vi.waitFor(() => expect(api.read).toHaveBeenCalledOnce());
    const logout = device.signOut();
    slow.resolve(session);
    await Promise.all([lookup, logout]);
    expect(current()).toEqual({ status: "signedOut", notice: undefined });
    expect(store.clear).toHaveBeenCalledOnce();
  });
  it("honors Retry-After without blocking verification after a resend limit", async () => {
    const { device, api } = setup();
    await device.restore();
    api.submit.mockRejectedValueOnce(
      new RequestError("rate_limited", Date.now() + 60000),
    );
    await device.submit("verification/resend", {});
    await device.submit("verification/resend", {});
    expect(api.submit).toHaveBeenCalledOnce();
    await device.submit("verification", {});
    expect(api.submit).toHaveBeenCalledTimes(2);
  });
  it("replaces the saved credential only after a confirmed password change", async () => {
    const { device, api, current, store } = setup();
    await device.submit("password", {});
    api.read.mockResolvedValueOnce({
      ...session,
      user: { ...session.user, emailVerified: false },
    });
    await device.restore();
    await device.submit("password", {});
    expect(api.submit).not.toHaveBeenCalled();
    await device.restore();
    api.submit.mockRejectedValueOnce(new RequestError("incorrect_password"));
    await device.submit("password", {});
    expect(current()).toMatchObject({
      status: "signedIn",
      notice: "incorrect_password",
      session,
    });
    expect(store.save).not.toHaveBeenCalled();
    const replacement = "b".repeat(32);
    api.submit.mockResolvedValueOnce({ ...session, token: replacement });
    await Promise.all([
      device.submit("password", {}),
      device.submit("password", {}),
    ]);
    expect(api.submit).toHaveBeenCalledTimes(2);
    expect(store.save).toHaveBeenCalledExactlyOnceWith(replacement);
    expect(current()).toEqual({
      status: "signedIn",
      notice: "password_changed",
      session,
    });
    await device.signOut();
    expect(api.revoke).toHaveBeenCalledWith(
      replacement,
      expect.any(AbortSignal),
    );
  });
  it("checks a lost password response without resending or exposing the private workspace", async () => {
    const { device, api, current, store } = setup();
    await device.restore();
    api.submit.mockRejectedValueOnce(new RequestError("connection"));
    await device.submit("password", {});
    expect(current()).toEqual({
      status: "locked",
      notice: "password_uncertain",
    });
    await device.submit("password", {});
    api.read.mockRejectedValueOnce(new RequestError("session_required"));
    await device.restore();
    expect(current()).toEqual({
      status: "signedOut",
      notice: "session_required",
    });
    expect(api.submit).toHaveBeenCalledOnce();
    expect(store.clear).toHaveBeenCalledOnce();
    expect(store.save).not.toHaveBeenCalled();
  });
  it("refuses a password reply for a different account or an unchanged token", async () => {
    for (const result of [
      { ...session, token },
      {
        ...session,
        user: { ...session.user, id: "other" },
        token: "b".repeat(32),
      },
    ]) {
      const { device, api, current, store } = setup();
      await device.restore();
      api.submit.mockResolvedValueOnce(result);
      await device.submit("password", {});
      expect(current().status).toBe("locked");
      expect(store.save).not.toHaveBeenCalled();
    }
  });
  it("requests password setup only for a verified session and prevents immediate resends", async () => {
    const { device, api, store, current } = setup();
    store.load.mockResolvedValueOnce(null);
    await device.restore();
    await device.submit("password-setup", {});
    api.read.mockResolvedValueOnce({
      ...session,
      user: { ...session.user, emailVerified: false },
    });
    await device.restore();
    await device.submit("password-setup", {});
    expect(api.submit).not.toHaveBeenCalled();
    await device.restore();
    api.submit.mockResolvedValueOnce(null);
    await device.submit("password-setup", {});
    await device.submit("password-setup", {});
    expect(api.submit).toHaveBeenCalledOnce();
    expect(api.submit).toHaveBeenCalledWith(
      "password-setup",
      {},
      expect.any(AbortSignal),
      token,
    );
    expect(current()).toMatchObject({
      status: "signedIn",
      session,
      notice: "password-setup",
      limitedAction: "password-setup",
    });
    expect(store.save).not.toHaveBeenCalled();
    api.read.mockRejectedValueOnce(new RequestError("session_required"));
    await device.resume();
    expect(current()).toEqual({
      status: "signedOut",
      notice: "session_required",
    });
    expect(store.clear).toHaveBeenCalledOnce();
  });
  it("revokes a newly issued session if storage fails", async () => {
    const { device, current, api, store } = setup();
    store.load.mockResolvedValueOnce(null);
    store.save.mockRejectedValueOnce(new Error("storage"));
    await device.restore();
    await device.submit("sessions", {});
    expect(api.revoke).toHaveBeenCalledWith(token, expect.any(AbortSignal));
    expect(current()).toEqual({ status: "locked", notice: "storage" });
  });
});

const browser = vi.hoisted(() => ({
  openAuthSessionAsync: vi.fn(),
  dismissAuthSession: vi.fn(),
}));
vi.mock("expo-web-browser", () => browser);

describe("Google sign-in on iPhone", () => {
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
  const flow = {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
    state,
    verifier,
  };
  const input = { intent: "sign-in", locale: "en" } as const;
  it("only shows a configured client matching this build", async () => {
    const { api, device, store } = setup();
    store.load.mockResolvedValueOnce(null);
    await device.restore();
    api.googleOptions.mockResolvedValue({ clientId, account: null });
    const signal = new AbortController().signal;
    expect(await device.googleOptions("different", signal)).toBeNull();
    expect(await device.googleOptions(clientId, signal)).toEqual({
      clientId,
      account: null,
    });
  });
  it("finishes a single browser sign-in across an inactive to active transition", async () => {
    const { api, device, store, current } = setup();
    store.load.mockResolvedValueOnce(null);
    await device.restore();
    api.googleStart.mockResolvedValue(flow);
    const result = Promise.withResolvers<unknown>();
    browser.openAuthSessionAsync.mockReturnValueOnce(result.promise);
    api.googleExchange.mockResolvedValue({ ...session, token });
    const login = device.google(clientId, input);
    await vi.waitFor(() =>
      expect(browser.openAuthSessionAsync).toHaveBeenCalledOnce(),
    );
    const resume = device.resume();
    const duplicate = device.google(clientId, input);
    result.resolve({
      type: "success",
      url: `${redirect}?state=${state}&code=abc`,
    });
    await Promise.all([login, resume, duplicate]);
    expect(api.googleStart).toHaveBeenCalledOnce();
    expect(api.googleExchange).toHaveBeenCalledWith(
      { state, verifier, code: "abc" },
      expect.any(AbortSignal),
      undefined,
    );
    expect(store.save).toHaveBeenCalledWith(token);
    expect(current()).toEqual({ status: "signedIn", session });
  });
  it("holds an external Google sign-in at verification before loading private records", async () => {
    const { device, api, current, store } = setup();
    store.load.mockResolvedValueOnce(null);
    await device.restore();
    api.googleStart.mockResolvedValueOnce(flow);
    browser.openAuthSessionAsync.mockResolvedValueOnce({
      type: "success",
      url: `${redirect}?state=${state}&code=abc`,
    });
    const unverified = {
      ...session,
      user: { ...session.user, emailVerified: false },
    };
    api.googleExchange.mockResolvedValueOnce({ ...unverified, token });
    await device.google(clientId, input);
    expect(current().session).toEqual(unverified);
    const read = () =>
      device.records({ kind: "lists", page: 1 }, new AbortController().signal);
    await expect(read()).rejects.toMatchObject({ code: "session_required" });
    expect(api.records).not.toHaveBeenCalled();
    await device.submit("verification", { code: "ABCDEFGH" });
    expect(current().session).toEqual(session);
    await read();
    expect(api.records).toHaveBeenCalledOnce();
  });
  it("checks a lost Google exchange without replaying it or showing private data", async () => {
    const { device, api, current, store } = setup();
    await device.restore();
    api.googleStart.mockResolvedValue(flow);
    browser.openAuthSessionAsync.mockResolvedValueOnce({
      type: "success",
      url: `${redirect}?state=${state}&code=abc`,
    });
    api.googleExchange.mockRejectedValueOnce(new TypeError("disconnected"));
    await device.google(clientId, {
      intent: "connect",
      locale: "en",
      password: "example",
    });
    expect(current()).toEqual({
      status: "locked",
      notice: "provider_uncertain",
    });
    expect(store.save).not.toHaveBeenCalled();
    api.read.mockRejectedValueOnce(new RequestError("session_required"));
    await device.restore();
    expect(current().status).toBe("signedOut");
    expect(api.googleExchange).toHaveBeenCalledOnce();
    expect(store.clear).toHaveBeenCalledOnce();
  });
  it("keeps the existing session if linking is canceled", async () => {
    const { api, device, store, current } = setup();
    await device.restore();
    api.googleStart.mockResolvedValue(flow);
    browser.openAuthSessionAsync.mockResolvedValueOnce({ type: "cancel" });
    await device.google(clientId, {
      intent: "connect",
      locale: "fi",
      password: "test",
    });
    expect(current()).toMatchObject({
      status: "signedIn",
      session,
      busy: false,
      notice: "google_canceled",
    });
    expect(api.googleExchange).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
  });
});

describe("account deletion", () => {
  const input = {
    method: "password",
    password: "current",
    confirmation: "DELETE",
    impactToken: "a".repeat(64),
  } as const;
  it("clears the credential and drops all private session state on confirmation", async () => {
    const { api, device, current, store } = setup();
    await device.restore();
    await Promise.all([
      device.deleteAccount(input),
      device.deleteAccount(input),
    ]);
    expect(api.deleteAccount).toHaveBeenCalledOnce();
    expect(store.clear).toHaveBeenCalledOnce();
    expect(current()).toEqual({
      status: "signedOut",
      notice: "account_deleted",
    });
    await expect(
      device.deletionReview(new AbortController().signal),
    ).rejects.toMatchObject({ code: "session_required" });
    expect(api.deletionReview).not.toHaveBeenCalled();
  });
  it("hides private data after an interrupted deletion without replaying it", async () => {
    const { api, device, current } = setup();
    await device.restore();
    api.deleteAccount.mockRejectedValueOnce(new RequestError("connection"));
    await device.deleteAccount(input);
    expect(current()).toEqual({
      status: "locked",
      notice: "deletion_uncertain",
    });
    await device.deleteAccount(input);
    api.read.mockRejectedValueOnce(new RequestError("session_required"));
    await device.restore();
    expect(current().status).toBe("signedOut");
    expect(api.deleteAccount).toHaveBeenCalledOnce();
  });
  it("leaves the account signed in after a stale review", async () => {
    const { api, device, current, store } = setup();
    await device.restore();
    api.deleteAccount.mockRejectedValueOnce(new RequestError("stale_version"));
    await device.deleteAccount(input);
    expect(current()).toMatchObject({
      status: "signedIn",
      notice: "stale_version",
    });
    expect(store.clear).not.toHaveBeenCalled();
  });
});
describe("group reservation sessions", () => {
  it("discards a late roster and prevents further reads after sign-out", async () => {
    const { device, api } = setup();
    await device.restore();
    const pending = Promise.withResolvers<unknown>();
    api.group.mockReturnValueOnce(pending.promise);
    const signal = new AbortController().signal;
    const result = device.group("group-1", signal);
    await device.signOut();
    pending.resolve({ role: "organizer", people: [{ username: "private" }] });
    await expect(result).rejects.toMatchObject({ code: "connection" });
    await expect(device.groupInbox(1, signal)).rejects.toMatchObject({
      code: "session_required",
    });
    expect(api.groupInbox).not.toHaveBeenCalled();
  });
  it("never replays a lost group start or a canceled invitation response", async () => {
    const { device, api } = setup();
    await device.restore();
    const task = new AbortController();
    api.startGroup.mockRejectedValueOnce(new RequestError("connection"));
    await expect(
      device.startGroup(
        { wishId: "wish-1", listId: "list-1", consent: true },
        task.signal,
      ),
    ).rejects.toMatchObject({ code: "connection" });
    const pending = Promise.withResolvers<void>();
    api.changeGroup.mockReturnValueOnce(pending.promise);
    const change = device.changeGroup(
      "group-1",
      { action: "accept", invitationId: "invite-1", consent: true },
      task.signal,
    );
    task.abort();
    pending.resolve();
    await expect(change).rejects.toMatchObject({ code: "connection" });
    expect(api.startGroup).toHaveBeenCalledOnce();
    expect(api.changeGroup).toHaveBeenCalledOnce();
  });
});

describe("signed-in record reads", () => {
  const target = { kind: "lists", page: 1 } as const;
  it("discards a delayed private page after sign-out", async () => {
    const { device, api, current } = setup();
    await device.restore();
    const pending = Promise.withResolvers<unknown>();
    api.records.mockReturnValueOnce(pending.promise);
    const result = device.records(target, new AbortController().signal);
    await device.signOut();
    pending.resolve({ kind: "lists", collection: { items: [] } });
    await expect(result).rejects.toMatchObject({ code: "connection" });
    expect(current().status).toBe("signedOut");
  });
  it("rechecks the device session on revocation and clears invalid credentials", async () => {
    const { device, api, current, store } = setup();
    await device.restore();
    api.records.mockRejectedValueOnce(new RequestError("session_required"));
    api.read.mockRejectedValueOnce(new RequestError("session_required"));
    await expect(
      device.records(target, new AbortController().signal),
    ).rejects.toThrow();
    await vi.waitFor(() => expect(current().status).toBe("signedOut"));
    expect(store.clear).toHaveBeenCalledOnce();
  });
  it("accepts only the hidden flag and own membership reference on a hidden card", async () => {
    const row = { hidden: true, membershipId: "member-1" };
    const page = (item: unknown) =>
      Response.json({
        items: [item],
        page: 1,
        totalPages: 1,
        hasNextPage: false,
      });
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(page(row))
      .mockResolvedValueOnce(page({ ...row, title: "Hidden" }))
      .mockRejectedValueOnce(new Error("lost reply"));
    const api = createApi(origin, transport);
    const signal = new AbortController().signal;
    const shared = { ...target, shared: true };
    expect(await api.records(shared, token, signal)).toMatchObject({
      collection: { items: [row] },
    });
    expect(
      new Headers(transport.mock.calls[0][1]?.headers).get(
        "X-Wishlist-Membership",
      ),
    ).toBe("1");
    expect(
      new Headers(transport.mock.calls[0][1]?.headers).get(
        "X-Wishlist-Previews",
      ),
    ).toBe("1");
    await expect(api.records(shared, token, signal)).rejects.toThrow();
    const input = {
      membershipId: row.membershipId,
      access: "HIDDEN",
      canManage: false,
      confirmed: true,
    } as const;
    await expect(api.leaveList(input, token, signal)).rejects.toThrow(
      "lost reply",
    );
    expect(transport).toHaveBeenCalledTimes(3);
    expect(transport).toHaveBeenLastCalledWith(
      origin + "/api/v1/library/leave",
      expect.objectContaining({ method: "POST", body: JSON.stringify(input) }),
    );
  });
  it("sends the same device authorization for private images and JSON", async () => {
    const page = { items: [], page: 1, totalPages: 1, hasNextPage: false };
    const transport = vi
      .fn()
      .mockResolvedValueOnce(Response.json(page))
      .mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { "Content-Type": "image/webp" },
        }),
      );
    const api = createApi(origin, transport);
    const signal = new AbortController().signal;
    expect(await api.records(target, token, signal)).toEqual({
      kind: "lists",
      collection: page,
    });
    const image = await api.artwork(
      {
        id: "art",
        alt: "Photo",
        width: 800,
        height: 640,
        variantWidths: [400, 200],
      },
      200,
      token,
      signal,
    );
    expect(image).toBe("data:image/webp;base64,AQID");
    for (const path of ["lists?page=1", "media/art?w=200"])
      expect(transport).toHaveBeenCalledWith(
        `${origin}/api/v1/${path}`,
        expect.objectContaining({
          credentials: "omit",
          redirect: "error",
          headers: expect.objectContaining({
            Authorization: `Bearer ${token}`,
          }),
        }),
      );
  });
  it("refuses ambiguous paths, wrong parents, unsafe links and extra fields", async () => {
    const transport = vi.fn();
    const api = createApi(origin, transport);
    const signal = new AbortController().signal;
    const wish = { kind: "wish", listId: "list", wishId: "wish" } as const;
    await expect(
      api.records({ ...wish, listId: "../other" }, token, signal),
    ).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
    const record = {
      id: "wish",
      title: "Book",
      image: null,
      priceMinor: 0,
      currency: "EUR",
      priority: null,
      management: null,
      reservation: { state: "available" },
      wishlist: { id: "list", title: "Weekend" },
      description: null,
      externalUrl: null,
    };
    for (const invalid of [
      { wishlist: { id: "other", title: "Other" } },
      { externalUrl: "javascript:alert(1)" },
      { externalUrl: "https://user:password@example.test/" },
      { email: "secret@example.test" },
    ]) {
      transport.mockResolvedValueOnce(Response.json({ ...record, ...invalid }));
      await expect(api.records(wish, token, signal)).rejects.toThrow();
    }
    transport.mockResolvedValueOnce(Response.json(record));
    expect(await api.records(wish, token, signal)).toEqual({
      kind: "wish",
      wish: record,
    });
    transport.mockResolvedValueOnce(
      Response.json(record, {
        headers: { "X-Wishlist-Access": "hidden-list" },
      }),
    );
    expect(await api.records(wish, token, signal, "fi")).toEqual({
      kind: "wish",
      wish: record,
      hiddenList: true,
    });
    const reserved = {
      ...record,
      reservation: { state: "mine", reservationId: "booking" },
    };
    transport.mockResolvedValueOnce(
      Response.json(reserved, {
        headers: { "X-Wishlist-Access": "wish-only" },
      }),
    );
    expect(await api.records(wish, token, signal)).toEqual({
      kind: "wish",
      wish: reserved,
      wishOnly: true,
    });
  });
});
