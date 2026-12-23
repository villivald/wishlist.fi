import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApi, type Session } from "./api";
import type { Change } from "../records/changes";
import { liveWebsite, testWebsite } from "../records/links";

const token = "a".repeat(32);
const signal = new AbortController().signal;
const session: Session = {
  user: { id: "owner", username: "Aino", locale: "fi", emailVerified: true },
  expiresAt: "2027-01-03T00:00:00.000Z",
};
const wish = { listId: "list-1", wishId: "wish_1" };
const listEdit = {
  action: "delete",
  confirmed: true,
  version: "a".repeat(64),
} as const;
const image = {
  id: "photo",
  width: 400,
  height: 400,
  alt: "",
  variantWidths: [200] as 200[],
};

it("rejects other origins for an owner build", () => {
  for (const origin of [
    "https://dev.example.test",
    liveWebsite + "/test",
    liveWebsite + ".example.test",
  ]) {
    expect(() => createApi(origin, vi.fn(), "read")).toThrow(
      "Unexpected owner API origin",
    );
  }
});

describe.each([
  [testWebsite, "read"],
  [liveWebsite, "read"],
  [liveWebsite, undefined],
] as const)("owner requests to %s (explicit flag %s)", (origin, flag) => {
  it("allows only the session lifecycle and authenticated record and image reads", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ ...session, token }, { status: 201 }),
      )
      .mockResolvedValueOnce(Response.json(session))
      .mockRejectedValue(new Error("reached transport"));
    const api = createApi(origin, transport, flag);
    await expect(api.submit("sessions", {}, signal)).resolves.toEqual({
      ...session,
      token,
    });
    await expect(api.read(token, signal)).resolves.toEqual(session);
    for (const target of [
      { kind: "lists", page: 1 },
      { kind: "list", listId: wish.listId, page: 2 },
      { kind: "wish", ...wish },
      { kind: "reservations", page: 1 },
    ] as const) {
      await expect(api.records(target, token, signal)).rejects.toThrow(
        "reached transport",
      );
    }
    await expect(api.artwork(image, 120, token, signal)).rejects.toThrow(
      "reached transport",
    );
    transport.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await api.revoke(token, signal);
    const base = `${origin}/api/v1/`;
    expect(
      transport.mock.calls.map(([url, init]) => [
        init?.method,
        String(url).slice(base.length),
      ]),
    ).toEqual([
      ["POST", "sessions"],
      ["GET", "session"],
      ["GET", "lists?page=1"],
      ["GET", "lists/list-1"],
      ["GET", "lists/list-1/wishes?page=2"],
      ["GET", "lists/list-1/wishes/wish_1"],
      ["GET", "reservations?page=1"],
      ["GET", "media/photo?w=200"],
      ["DELETE", "session"],
    ]);
    for (const [url, init] of transport.mock.calls) {
      expect(new Headers(init?.headers).has("X-Wishlist-Counts")).toBe(false);
      expect(String(url).startsWith(base)).toBe(true);
      expect(init).toMatchObject({ credentials: "omit", redirect: "error" });
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        init?.method === "POST" ? null : `Bearer ${token}`,
      );
    }
  });

  it("blocks writes, unsupported account actions and anonymous reads before sending", async () => {
    const transport = vi.fn<typeof fetch>();
    const api = createApi(origin, transport, flag);
    const key = randomUUID();
    const changes: Change[] = [
      {
        kind: "list",
        input: {
          title: "Test",
          description: "",
          access: "HIDDEN",
          reservationsEnabled: true,
        },
      },
      {
        kind: "wish",
        listId: wish.listId,
        input: { title: "Book", price: "1", currency: "EUR" },
      },
      { kind: "reserve", ...wish },
      { kind: "revoke", ...wish, reservationId: "booking" },
      { kind: "cancel", ...wish, reservationId: "reserved" },
    ];
    const actions = [
      "registration",
      "recovery",
      "password-setup",
      "verification",
      "verification/resend",
    ] as const;
    await Promise.all(
      [
        ...changes.map((change) => api.change(change, key, token, signal)),
        ...actions.map((action) => api.submit(action, {}, signal)),
        api.submit("sessions", {}, signal, token),
        api.appleOptions(signal, token),
        api.googleOptions(signal),
        api.profile(token, signal),
        api.deletionReview(token, signal),
        api.deletionApple("fi", token, signal),
        api.deleteAccount(
          {
            method: "google",
            confirmation: "DELETE",
            impactToken: "a".repeat(64),
          },
          token,
          signal,
        ),
        api.saveEmailLanguage("fi", token, signal),
        api.blocks(undefined, token, signal),
        api.listSettings(wish.listId, token, signal),
        api.changeSettings(wish.listId, listEdit, token, signal),
        api.reviewWish(wish, "manage", token, signal),
        api.changeWish(wish, listEdit, token, signal),
        api.leaveList(
          {
            membershipId: "row",
            access: "PRIVATE",
            canManage: false,
            confirmed: true,
          },
          token,
          signal,
        ),
        api.changeBlock({ action: "unblock", id: "row" }, token, signal),
        api.report(
          { kind: "list", targetId: "list-1", reason: "spam", note: "" },
          token,
          signal,
        ),
        api.passwordAction(token, signal),
        api.submit(
          "password",
          {
            currentPassword: "test",
            password: "Fixture-only-password!",
            confirmPassword: "Fixture-only-password!",
          },
          signal,
          token,
        ),
        api.saveProfile(
          {
            username: "newname",
            name: "",
            description: "",
            previousImageId: null,
            previousShowPremiumBadge: false,
            showPremiumBadge: false,
            photoAction: "keep" as const,
            previousUsername: "oldname",
            previousName: null,
            previousDescription: null,
          },
          token,
          signal,
        ),
        api.records({ kind: "lists", shared: true, page: 1 }, token, signal),
        api.records({ kind: "picks" }, token, signal, "en"),
        api.records(
          { kind: "person", username: "aino", page: 1 },
          token,
          signal,
          "fi",
        ),
        api.records({ kind: "browse", page: 1 }, token, signal),
        api.records({ kind: "favorites", page: 1 }, token, signal),
        api.favorite(
          { kind: "list", targetId: "list", saved: true },
          token,
          signal,
        ),
        api.lookup(key, token, signal),
        api.suggest(wish.listId, "https://example.test/book", token, signal),
        api.records({ kind: "wish", ...wish }, undefined, signal),
        api.artwork(image, 120, undefined, signal),
        api.revoke("", signal),
      ].map((request) =>
        expect(request).rejects.toMatchObject({ code: "unavailable" }),
      ),
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects unverified accounts at sign-in and on restart", async () => {
    const unverified = {
      ...session,
      user: { ...session.user, emailVerified: false },
    };
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ ...unverified, token }, { status: 201 }),
      )
      .mockResolvedValueOnce(Response.json(unverified));
    const api = createApi(origin, transport, flag);
    await expect(api.submit("sessions", {}, signal)).rejects.toMatchObject({
      code: "session_required",
    });
    await expect(api.read(token, signal)).rejects.toMatchObject({
      code: "session_required",
    });
  });
});

it.each([testWebsite, liveWebsite])(
  "adds only private saves and lookup in the creation build at %s",
  async (origin) => {
    const listKey = randomUUID(),
      wishKey = randomUUID();
    const result = { kind: "wish", ...wish, id: wish.wishId };
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ id: wish.listId }, { status: 201 }),
      )
      .mockResolvedValueOnce(
        Response.json({ id: wish.wishId }, { status: 201 }),
      )
      .mockResolvedValueOnce(Response.json(result));
    const api = createApi(origin, transport, "create");
    const input = {
      title: "Reading",
      description: "",
      access: "PRIVATE",
      reservationsEnabled: false,
    } as const;
    const book: Change = {
      kind: "wish",
      listId: wish.listId,
      input: { title: "Book" },
    };
    await api.change({ kind: "list", input }, listKey, token, signal);
    await expect(api.change(book, wishKey, token, signal)).resolves.toEqual(
      result,
    );
    await expect(api.lookup(wishKey, token, signal)).resolves.toEqual(result);
    expect(
      transport.mock.calls.map(([url, options]) => [
        options?.method,
        url,
        new Headers(options?.headers).get("idempotency-key"),
        new Headers(options?.headers).get("authorization"),
      ]),
    ).toEqual([
      ["POST", origin + "/api/v1/lists", listKey, "Bearer " + token],
      [
        "POST",
        origin + "/api/v1/lists/list-1/wishes",
        wishKey,
        "Bearer " + token,
      ],
      [
        "GET",
        origin + "/api/v1/operations/current",
        wishKey,
        "Bearer " + token,
      ],
    ]);
    transport.mockClear();
    await expect(
      api.leaveList(
        {
          membershipId: "row",
          access: "PRIVATE",
          canManage: false,
          confirmed: true,
        },
        token,
        signal,
      ),
    ).rejects.toMatchObject({ code: "unavailable" });
    const blocked: Change[] = [
      { kind: "list", input: { ...input, access: "PUBLIC" } },
      { kind: "list", input: { ...input, access: "HIDDEN" } },
      { kind: "list", input: { ...input, reservationsEnabled: true } },
      { kind: "list", input: { ...input, theme: "cosmic" } },
      { kind: "reserve", ...wish },
      { kind: "revoke", ...wish, reservationId: "booking" },
      { kind: "cancel", ...wish, reservationId: "reservation" },
    ];
    for (const action of [
      api.listSettings(wish.listId, token, signal),
      api.changeSettings(wish.listId, listEdit, token, signal),
      api.reviewWish(wish, "manage", token, signal),
      api.changeWish(wish, listEdit, token, signal),
      api.change(
        { kind: "list", input, photo: { file: new Blob(["x"]), alt: "Cover" } },
        randomUUID(),
        token,
        signal,
      ),
      ...blocked.map((change) =>
        api.change(change, randomUUID(), token, signal),
      ),
      api.change(book, wishKey, "", signal),
      api.lookup(wishKey, "", signal),
      api.suggest(wish.listId, "https://example.test/book", token, signal),
      api.submit("registration", {}, signal),
      api.googleOptions(signal),
      api.appleOptions(signal),
      api.records({ kind: "lists", page: 1 }, undefined, signal),
      api.profile(token, signal),
      api.saveEmailLanguage("fi", token, signal),
      api.passwordAction(token, signal),
      api.submit(
        "password",
        {
          currentPassword: "test",
          password: "Fixture-only-password!",
          confirmPassword: "Fixture-only-password!",
        },
        signal,
        token,
      ),
      api.saveProfile(
        {
          username: "newname",
          name: "",
          description: "",
          previousImageId: null,
          previousShowPremiumBadge: false,
          showPremiumBadge: false,
          photoAction: "keep" as const,
          previousUsername: "oldname",
          previousName: null,
          previousDescription: null,
        },
        token,
        signal,
      ),
      api.records({ kind: "lists", shared: true, page: 1 }, token, signal),
      api.records({ kind: "picks" }, token, signal, "en"),
      api.records(
        { kind: "person", username: "aino", page: 1 },
        token,
        signal,
        "fi",
      ),
      api.records({ kind: "browse", page: 1 }, token, signal),
      api.records({ kind: "favorites", page: 1 }, token, signal),
      api.favorite(
        { kind: "list", targetId: "list", saved: true },
        token,
        signal,
      ),
    ])
      await expect(action).rejects.toMatchObject({ code: "unavailable" });
    expect(transport).not.toHaveBeenCalled();
  },
);

it.each([testWebsite, liveWebsite])(
  "allows authenticated daily actions but keeps account changes and guest sessions closed at %s",
  async (origin) => {
    const transport = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response(null, { status: 204 }));
    const api = createApi(origin, transport, "daily");
    for (const action of [
      api.records({ kind: "browse", page: 1 }, undefined, signal),
      api.groupInbox(1, "", signal),
      api.openGuest("a".repeat(32), signal),
      api.saveEmailLanguage("fi", token, signal),
      api.passwordAction(token, signal),
      api.deletionReview(token, signal),
      api.appleOptions(signal),
      api.googleOptions(signal),
      api.submit("registration", {}, signal),
      api.submit("recovery", {}, signal),
      api.submit("sessions", {}, signal, token),
    ])
      await expect(action).rejects.toMatchObject({ code: "unavailable" });
    expect(transport).not.toHaveBeenCalled();
    const email = "guest@example.test";
    await api.manageSharing(
      wish.listId,
      {
        action: "invite",
        email,
        role: "MEMBER",
        expectedAccess: "PRIVATE",
        shareAccess: "KEEP",
        confirmed: true,
        locale: "fi",
      },
      token,
      signal,
    );
    await api.changeGroup(
      "booking",
      { action: "email", email, confirmed: true },
      token,
      signal,
    );
    await api.manageLinks(
      wish.listId,
      { action: "revoke", id: "link", confirmed: true },
      token,
      signal,
    );
    await api.favorite(
      { kind: "list", targetId: "list", saved: true },
      token,
      signal,
    );
    const key = randomUUID();
    await api.change(
      { kind: "cancel", ...wish, reservationId: "booking" },
      key,
      token,
      signal,
    );
    expect(transport.mock.calls.map(([url]) => url)).toEqual(
      [
        "lists/list-1/sharing",
        "groups/booking",
        "lists/list-1/guest-links",
        "favorites",
        "lists/list-1/wishes/wish_1/reservations/booking",
      ].map((path) => `${origin}/api/v1/${path}`),
    );
    for (const [, init] of transport.mock.calls)
      expect(init).toMatchObject({
        headers: { Authorization: `Bearer ${token}` },
        credentials: "omit",
        redirect: "error",
      });
    expect(transport.mock.calls.at(-1)?.[1]).toMatchObject({
      method: "DELETE",
      headers: { "Idempotency-Key": key },
    });
  },
);
