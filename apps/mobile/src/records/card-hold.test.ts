import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Reader } from "./artwork";
import type { Artwork } from "./load";
import { cardHold, cardMenuReader, type CardHold } from "./card-hold";

const target = { kind: "wish", listId: "list", wishId: "first" } as const;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("ignores short taps and scrolls without starting a read", () => {
  const change = vi.fn();
  const { press } = cardHold(change);
  press("start", target);
  vi.advanceTimersByTime(140);
  press("release", { ...target });
  vi.runAllTimers();
  expect(change).not.toHaveBeenCalled();
});

it("prepares in the background and reuses the same read on long press", () => {
  const change = vi.fn<(hold?: CardHold) => void>();
  const { press } = cardHold(change);
  press("start", target);
  vi.advanceTimersByTime(300);
  expect(change).toHaveBeenCalledExactlyOnceWith({ target, open: false });
  press("open", { ...target });
  press("release", { ...target });
  vi.runAllTimers();
  expect(change).toHaveBeenCalledTimes(2);
  expect(change).toHaveBeenLastCalledWith({ target, open: true });
  expect(change.mock.calls[1][0]?.target).toBe(target);
});

it("cancels a read on release and cleans up if the card disappears", () => {
  const change = vi.fn();
  const { press, reset } = cardHold(change);
  press("start", target);
  vi.advanceTimersByTime(300);
  press("release", target);
  expect(change).toHaveBeenLastCalledWith();
  press("start", target);
  vi.runAllTimers();
  expect(change).toHaveBeenCalledTimes(4);
  expect(change).toHaveBeenLastCalledWith();
  press("start", target);
  reset();
  vi.runAllTimers();
  expect(change).toHaveBeenCalledTimes(4);
});

it("ignores a late release from a different list and never reuses its permissions", () => {
  const change = vi.fn();
  const { press } = cardHold(change);
  const other = { ...target, listId: "other" };
  press("start", target);
  vi.advanceTimersByTime(300);
  press("start", other);
  press("release", target);
  vi.advanceTimersByTime(300);
  expect(change).toHaveBeenLastCalledWith({ target: other, open: false });
  press("open", { ...other });
  expect(change).toHaveBeenLastCalledWith({ target: other, open: true });
});

it("opens directly for a VoiceOver action with no preparatory touch", () => {
  const change = vi.fn();
  const { press } = cardHold(change);
  press("open", target);
  vi.runAllTimers();
  expect(change).toHaveBeenCalledExactlyOnceWith({ target, open: true });
});

it("prepares one thumbnail from the fresh result and drops it on cancellation", async () => {
  const image: Artwork = {
    id: "cup",
    alt: "Cup",
    width: 400,
    height: 300,
    variantWidths: [200, 400],
  };
  const records = vi.fn<Reader["records"]>().mockResolvedValue({
    kind: "wish",
    wish: {
      id: target.wishId,
      title: "Coffee",
      wishlist: { id: target.listId, title: "Weekend" },
      reservation: { state: "available" },
      image,
      description: null,
      externalUrl: null,
      priceMinor: null,
      priority: null,
      currency: null,
      management: null,
    },
  });
  const artwork = vi.fn<Reader["artwork"]>().mockResolvedValue("thumbnail");
  const reader = cardMenuReader({ records, artwork });
  const task = new AbortController();
  const request = reader.records(target, task.signal, "fi");
  expect(artwork).not.toHaveBeenCalled();
  await request;
  expect(records).toHaveBeenCalledExactlyOnceWith(target, task.signal, "fi");
  await expect(reader.preview?.(image, 200)?.response).resolves.toBe(
    "thumbnail",
  );
  expect(artwork).toHaveBeenCalledExactlyOnceWith(
    image,
    200,
    expect.any(AbortSignal),
  );
  expect(reader.preview?.({ ...image }, 200)).toBeUndefined();
  task.abort();
  expect(reader.preview?.(image, 200)).toBeUndefined();
});

it("keeps a person press active if an older list press ends", () => {
  const change = vi.fn();
  const { press } = cardHold(change);
  const person = { kind: "person", username: "reader", page: 1 } as const;
  const list = { kind: "list", listId: "reader", page: 1 } as const;
  press("start", list);
  vi.advanceTimersByTime(180);
  press("start", person);
  press("release", list);
  vi.advanceTimersByTime(180);
  expect(change).toHaveBeenLastCalledWith({ target: person, open: false });
  press("open", { ...person });
  expect(change).toHaveBeenLastCalledWith({ target: person, open: true });
});
