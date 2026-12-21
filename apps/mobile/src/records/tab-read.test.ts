import { expect, it, vi } from "vitest";
import { tabRead } from "./tab-read";
import type { Reader } from "./artwork";
import type { Artwork, Content } from "./load";

const target = { kind: "lists", page: 1 } as const;
const data: Content = {
  kind: "lists",
  collection: { items: [], page: 1, totalPages: 1, hasNextPage: false },
};
function setup() {
  const records = vi.fn<Reader["records"]>().mockResolvedValue(data);
  const read = tabRead({ records, artwork: vi.fn() }, "fi");
  return { read, records };
}

it("transfers one fresh result only to the route actually tapped", async () => {
  const { read, records } = setup();
  read.begin(target);
  await Promise.resolve();
  expect(read.initial(target)).toBeUndefined();
  read.confirm(target);
  expect(read.initial({ ...target })).toBeUndefined();
  expect(read.initial(target)).toBe(data);
  const first = read.take(target);
  expect(first?.task.signal.aborted).toBe(false);
  expect(records).toHaveBeenCalledWith(target, first?.task.signal, "fi");
  expect(read.initial(target)).toBeUndefined();
  expect(read.take(target)).toBeUndefined();
  expect(records).toHaveBeenCalledTimes(1);
});

it("gives a still-loading request to its screen and ignores abandoned replies", async () => {
  const { read, records } = setup();
  const next = { ...target, page: 2 };
  read.begin(target);
  read.begin(next);
  expect(records.mock.calls[0][1].aborted).toBe(true);
  read.confirm(next);
  expect(read.initial(next)).toBeUndefined();
  const first = read.take(next);
  read.cancel();
  expect(first?.task.signal.aborted).toBe(false);
  await expect(first?.response).resolves.toBe(data);
  expect(read.initial(target)).toBeUndefined();
});

it("discards a drag away, changed destination or suspended session", async () => {
  vi.useFakeTimers();
  try {
    const { read, records } = setup();
    read.begin(target);
    await vi.advanceTimersByTimeAsync(500);
    read.confirm(target);
    expect(read.take(target)).toBeUndefined();
    read.begin(target);
    read.confirm({ ...target });
    expect(read.take(target)).toBeUndefined();
    read.begin(target);
    read.confirm(target);
    read.cancel();
    await Promise.resolve();
    expect(read.initial(target)).toBeUndefined();
    expect(records.mock.calls.every(([, signal]) => signal.aborted)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

const photo = {
  id: "cup",
  alt: "Cup",
  width: 400,
  height: 300,
  variantWidths: [200, 400],
} satisfies Artwork;
const wish = {
  id: "coffee",
  title: "Coffee",
  image: photo,
  priceMinor: 0,
  currency: "EUR",
  priority: 5,
} as const;
const reservations = { kind: "reservations", page: 1 } as const;
const reserved: Content = {
  kind: "reservations",
  collection: {
    page: 1,
    totalPages: 1,
    hasNextPage: false,
    items: [
      {
        id: "mine",
        groupEnabled: false,
        wishlist: { id: "weekend", title: "Weekend" },
        wish,
      },
    ],
  },
};

it("hands the reservation photo to its own fresh result only", async () => {
  const artwork = vi.fn<Reader["artwork"]>().mockResolvedValue("bytes");
  const read = tabRead({ records: async () => reserved, artwork }, "fi");
  read.begin(reservations);
  await Promise.resolve();
  read.confirm(reservations);
  const first = read.take(reservations)!;
  const preview = read.reader.preview(photo, 200);
  expect(artwork).toHaveBeenCalledWith(photo, 200, expect.any(AbortSignal));
  await expect(preview?.response).resolves.toBe("bytes");
  expect(preview?.uri).toBe("bytes");
  expect(read.reader.preview({ ...photo }, 200)).toBeUndefined();
  expect(read.reader.preview(photo, 400)).toBeUndefined();
  expect(artwork).toHaveBeenCalledTimes(1);
  first.task.abort();
  expect(read.reader.preview(photo, 200)).toBeUndefined();
});

it("cancels the media along with the gesture and ignores late replies", async () => {
  let finish!: (value: string) => void;
  const artwork = vi.fn<Reader["artwork"]>().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const read = tabRead({ records: async () => reserved, artwork }, "fi");
  read.begin(reservations);
  await Promise.resolve();
  read.cancel();
  expect(artwork.mock.calls[0][2].aborted).toBe(true);
  finish("late");
  await Promise.resolve();
  expect(read.reader.preview(photo, 200)).toBeUndefined();
  read.begin(reservations);
  read.cancel();
  await Promise.resolve();
  expect(artwork).toHaveBeenCalledTimes(1);
});

const items = Array.from({ length: 10 }, (_, i) => ({
  ...wish,
  id: String(i),
  image: { ...photo, id: String(i) },
  listId: "weekend",
  ownerUsername: null,
  status: "available" as const,
}));
const browse: Content = {
  kind: "collection",
  collection: {
    page: 1,
    hasNextPage: false,
    counts: null,
    view: "wishes",
    items,
  },
};

it("bounds Browse requests and keeps cards usable if a photo fails", async () => {
  const artwork = vi
    .fn<Reader["artwork"]>()
    .mockRejectedValue(new Error("offline"));
  const page = { kind: "browse", view: "wishes", page: 1 } as const;
  const read = tabRead({ records: async () => browse, artwork }, "fi");
  read.begin(page);
  read.confirm(page);
  const first = read.take(page)!;
  await expect(first.response).resolves.toBe(browse);
  expect(artwork).toHaveBeenCalledTimes(6);
  await expect(
    read.reader.preview(items[0].image, 400)?.response,
  ).resolves.toBeNull();
  expect(read.reader.preview(items[6].image, 400)).toBeUndefined();
  first.task.abort();
});

it("starts category photos without holding the data and cancels them on departure", async () => {
  vi.useFakeTimers();
  try {
    const artwork = vi.fn<Reader["artwork"]>().mockImplementation(
      (_source, _size, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () =>
            reject(new Error("cancelled")),
          );
        }),
    );
    const read = tabRead({ records: async () => browse, artwork }, "fi");
    const task = new AbortController();
    read.preparePhotos(browse, task.signal);
    expect(read.reader.preview(items[0].image, 400)?.uri).toBeUndefined();
    expect(artwork).toHaveBeenCalledTimes(6);
    task.abort();
    await vi.advanceTimersByTimeAsync(1);
    expect(artwork.mock.calls.every(([, , signal]) => signal.aborted)).toBe(
      true,
    );
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
