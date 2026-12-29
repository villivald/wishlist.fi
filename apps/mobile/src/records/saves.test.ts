import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { RequestError, createApi } from "../auth/api";
import { retryWindow } from "@/mobile-api/v1/changes";
import { type Handle, type Change, encodeChange } from "./changes";
import { saves, type SaveState } from "./saves";

const input: Change = {
  kind: "list",
  input: {
    title: "Birthday",
    description: "",
    reservationsEnabled: true,
    access: "HIDDEN",
  },
};
const result = {
  kind: "list" as const,
  id: "one",
  listId: "one",
  wishId: null,
};
const origin = "https://test.example";
function setup() {
  const client = {
    records: vi.fn(),
    change: vi.fn().mockResolvedValue(result),
    lookup: vi.fn().mockRejectedValue(new RequestError("not_found")),
  };
  let stored: Handle | null = null;
  let state: SaveState;
  const store = {
    load: () => stored,
    save: (item: Handle) => {
      stored = item;
    },
    clear: () => {
      stored = null;
    },
  };
  const start = () =>
    saves(origin, "user", client, store, randomUUID, (s) => {
      state = s;
    });
  const controller = start();
  controller.restore();
  return { client, store, start, controller, state: () => state };
}
it("removes only the matching share draft after recovering a confirmed wish", async () => {
  const { controller, client, state, store, start } = setup();
  const draftId = randomUUID();
  const receipt = { kind: "wish", id: "wish", listId: "one", wishId: "wish" };
  client.change.mockRejectedValue(new Error());
  client.lookup.mockRejectedValueOnce(new Error()).mockResolvedValue(receipt);
  await controller.submit(
    { kind: "wish", listId: "one", input: { title: "Local photo" } },
    draftId,
  );
  expect(state().status).toBe("unknown");
  expect(store.load()?.draftId).toBe(draftId);
  expect(JSON.stringify(store.load())).not.toContain("Local photo");
  await start().restore();
  expect(state()).toEqual({ status: "saved", receipt, draftId });
  expect(client.change).toHaveBeenCalledTimes(1);
});
it("keeps an in-flight save and delivers its result to the current language listener", async () => {
  const { controller, client, store } = setup();
  const attempt = controller.submit(input);
  const listener = vi.fn();
  controller.setListener(listener);
  await attempt;
  expect(listener).toHaveBeenCalledWith({ status: "saved", receipt: result });
  expect(client.change).toHaveBeenCalledTimes(1);
  expect(store.load()).toBeNull();
});
it("checks a lost reply once, ignores double taps and stores no form fields", async () => {
  const { controller, client, state, store } = setup();
  client.change.mockRejectedValueOnce(new Error());
  client.lookup.mockResolvedValue(result);
  const attempt = controller.submit(input);
  expect(Object.keys(store.load()!).sort()).toEqual([
    "key",
    "kind",
    "origin",
    "started",
    "userId",
  ]);
  await controller.submit(input);
  await attempt;
  expect(client.change).toHaveBeenCalledTimes(1);
  expect(state()).toEqual({ status: "saved", receipt: result });
  expect(store.load()).toBeNull();
});
it("only retries explicitly with the original key, after checking again", async () => {
  const { controller, client, state } = setup();
  client.change.mockRejectedValueOnce(new Error());
  await controller.submit(input);
  expect(state()).toMatchObject({ status: "unknown", retry: true });
  await controller.retry();
  expect(client.lookup).toHaveBeenCalledTimes(2);
  expect(client.change.mock.calls[0][1]).toBe(client.change.mock.calls[1][1]);
  expect(state().status).toBe("saved");
});
it("keeps a disconnected save pending and reconciles once on reconnect", async () => {
  const { controller, client, state, store } = setup();
  client.change.mockRejectedValueOnce(new Error());
  client.lookup
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(result);
  await controller.submit(input);
  expect(state()).toMatchObject({
    status: "unknown",
    disconnected: true,
    retry: false,
  });
  const key = store.load()!.key;
  await controller.submit(input);
  await Promise.all([controller.check(), controller.check()]);
  expect(client.lookup).toHaveBeenCalledTimes(2);
  expect(client.lookup.mock.calls[1][0]).toBe(key);
  expect(client.change).toHaveBeenCalledTimes(1);
  expect(state()).toEqual({ status: "saved", receipt: result });
  expect(store.load()).toBeNull();
});
it("keeps the original reference when a retry hits a rate limit", async () => {
  const { controller, client, state, store } = setup();
  const retryAt = Date.now() + 45000;
  client.change
    .mockRejectedValueOnce(new Error())
    .mockRejectedValueOnce(new RequestError("rate_limited", retryAt));
  await controller.submit(input);
  const original = store.load()!;
  await controller.retry();
  expect(state()).toMatchObject({ status: "unknown", retry: false, retryAt });
  expect(store.load()).toEqual(original);
  client.lookup.mockResolvedValueOnce(result);
  await controller.check();
  expect(state()).toEqual({ status: "saved", receipt: result });
  expect(client.change).toHaveBeenCalledTimes(2);
});
it("reports an unavailable reservation without retrying or disclosing the winner", async () => {
  const { controller, client, state, store } = setup();
  client.change.mockRejectedValueOnce(new RequestError("unavailable"));
  await controller.submit({ kind: "reserve", listId: "one", wishId: "wish" });
  expect(state()).toEqual({
    status: "ready",
    kind: "reserve",
    error: new RequestError("unavailable"),
  });
  expect(client.lookup).not.toHaveBeenCalled();
  expect(store.load()).toBeNull();
});
it("recovers after restart without submitting a body and stops at expiry", async () => {
  const { controller, client, state, store, start } = setup();
  client.change.mockRejectedValue(new Error());
  await controller.submit(input);
  controller.stop();
  const restarted = start();
  await restarted.restore();
  expect(state()).toMatchObject({ status: "unknown", retry: false });
  const item = store.load()!;
  store.save({ ...item, started: Date.now() - retryWindow });
  await start().restore();
  expect(state()).toMatchObject({ status: "unknown", expired: true });
  store.save(item);
  client.lookup.mockResolvedValue(result);
  await start().restore();
  expect(state()).toEqual({ status: "saved", receipt: result });
  expect(client.change).toHaveBeenCalledTimes(1);
});
it("does not send if the handle cannot be stored", async () => {
  const { controller, client, store, state } = setup();
  store.save = () => {
    throw new Error();
  };
  await controller.submit(input);
  expect(client.change).not.toHaveBeenCalled();
  expect(state()).toMatchObject({
    status: "ready",
    error: { code: "storage" },
  });
});
it("sends a scoped key and keeps raw decimals and only explicitly selected photos", async () => {
  const change: Change = {
    kind: "wish",
    listId: "one",
    input: { title: "Blue", price: "0,20", currency: "EUR" },
  };
  expect(encodeChange(change).body).toEqual(change.input);
  const key = randomUUID();
  const transport = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ id: "wish" }, { status: 201 }));
  await createApi(origin, transport).change(
    { ...change, photo: { file: new Blob(["x"]), alt: "Blue" } },
    key,
    "token",
    new AbortController().signal,
  );
  const [url, options] = transport.mock.calls[0];
  expect(url).toBe(origin + "/api/v1/lists/one/wishes");
  expect(options?.headers).toMatchObject({ "Idempotency-Key": key });
  expect(options?.headers).not.toHaveProperty("Content-Type");
  const data = options?.body as FormData;
  expect(data.get("wish")).toBe(JSON.stringify(change.input));
  expect(data.get("image")).toBeInstanceOf(Blob);
});

it("checks both reservation views and will not retry against a replacement", async () => {
  const { controller, client, state } = setup();
  client.change.mockRejectedValue(new Error());
  client.records.mockImplementation(async ({ kind }) =>
    kind === "wish"
      ? { kind, wish: { reservation: { state: "mine", reservationId: "new" } } }
      : { kind, collection: { items: [{ id: "new", wish: { id: "wish" } }] } },
  );
  await controller.submit({
    kind: "cancel",
    reservationId: "old",
    wishId: "wish",
    listId: "one",
  });
  expect(client.records).toHaveBeenCalledTimes(2);
  expect(state()).toMatchObject({ status: "unknown", retry: false });
  await controller.retry();
  expect(client.change).toHaveBeenCalledTimes(1);
});
it("offers the same reservation only while the current wish is still available", async () => {
  const { controller, client, state } = setup();
  client.change.mockRejectedValueOnce(new Error());
  client.records.mockImplementation(async ({ kind }) =>
    kind === "wish"
      ? { kind, wish: { reservation: { state: "available" } } }
      : { kind, collection: { items: [] } },
  );
  await controller.submit({ kind: "reserve", wishId: "wish", listId: "one" });
  expect(state()).toMatchObject({ status: "unknown", retry: true });
  client.change.mockResolvedValueOnce({
    kind: "reserve",
    id: "id",
    listId: "one",
    wishId: "wish",
  });
  await controller.retry();
  expect(client.records).toHaveBeenCalledTimes(4);
  expect(client.change.mock.calls[0][1]).toBe(client.change.mock.calls[1][1]);
  expect(state().status).toBe("saved");
});

it("only retries revocation of the reviewed reservation by a current admin", async () => {
  const { controller, client, state } = setup();
  client.change.mockRejectedValue(new Error());
  let current = "first";
  client.records.mockImplementation(async ({ kind }) =>
    kind === "wish"
      ? {
          kind,
          wish: {
            management: {},
            reservation: { state: "reserved", reservationId: current },
          },
        }
      : { kind, collection: { items: [] } },
  );
  const revoke = {
    kind: "revoke",
    reservationId: "first",
    listId: "one",
    wishId: "wish",
  } as const;
  expect(encodeChange(revoke)).toEqual({
    path: "lists/one/wishes/wish/reservations/first/revoke",
    body: { confirmed: true },
  });
  await controller.submit(revoke);
  expect(state()).toMatchObject({ status: "unknown", retry: true });
  current = "replacement";
  await controller.retry();
  expect(state()).toMatchObject({ status: "unknown", retry: false });
  expect(client.change).toHaveBeenCalledTimes(1);
});
