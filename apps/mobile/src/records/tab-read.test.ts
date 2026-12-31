import { expect, it, vi } from "vitest";
import { adjacentViews, emptyFavorite, tabRead } from "./tab-read";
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

it("previews only a live drag and transfers the same read on release", async () => {
  const { read, records } = setup();
  const show = vi.fn();
  const cancel = read.begin(target, show);
  await Promise.resolve();
  expect(show).toHaveBeenLastCalledWith(data);
  expect(read.initial(target)).toBeUndefined();
  cancel();
  expect(show).toHaveBeenLastCalledWith(undefined);
  const cleanup = read.begin(target, show);
  await Promise.resolve();
  read.confirm(target);
  cleanup();
  expect(read.initial(target)).toBe(data);
  expect(read.take(target)?.task.signal.aborted).toBe(false);
  expect(records).toHaveBeenCalledTimes(2);
});

it("drops a reversed or expired swipe without replacing a later read", async () => {
  vi.useFakeTimers();
  try {
    const { read } = setup();
    const show = vi.fn();
    const cancel = read.begin(target, show);
    cancel();
    await Promise.resolve();
    expect(show).not.toHaveBeenCalledWith(data);
    read.begin(target, show);
    await vi.advanceTimersByTimeAsync(2001);
    expect(show).toHaveBeenLastCalledWith(data);
    await vi.advanceTimersByTimeAsync(8000);
    expect(show).toHaveBeenLastCalledWith(undefined);
    read.begin(target);
    cancel();
    read.confirm(target);
    expect(read.take(target)).toBeDefined();
  } finally {
    vi.useRealTimers();
  }
});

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

it("reuses the touch hint only when UIKit selects that exact route", async () => {
  const { read, records } = setup();
  const release = read.begin(target);
  await Promise.resolve();
  read.select(target);
  release();
  expect(read.initial(target)).toBe(data);
  expect(read.take(target)?.task.signal).toBe(records.mock.calls[0][1]);
  expect(records).toHaveBeenCalledTimes(1);

  const other = { ...target };
  read.begin(target);
  read.select(other);
  expect(records.mock.calls[1][1].aborted).toBe(true);
  expect(read.take(target)).toBeUndefined();
  const current = read.take(other);
  expect(current?.task.signal).toBe(records.mock.calls[2][1]);
  expect(current?.task.signal.aborted).toBe(false);
  expect(records).toHaveBeenCalledTimes(3);
});

it("starts a fresh read without a hint or after a long hold", async () => {
  vi.useFakeTimers();
  try {
    const { read, records } = setup();
    read.select(target);
    expect(read.take(target)).toBeDefined();
    read.begin(target);
    await vi.advanceTimersByTimeAsync(500);
    expect(records.mock.calls[1][1].aborted).toBe(true);
    read.select(target);
    expect(read.take(target)?.task.signal.aborted).toBe(false);
    expect(records).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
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

const lists = { kind: "browse", page: 1, view: "lists" } as const;
const besideLists = adjacentViews({ view: "lists", counts: null });

it("slides in the prepared result and hands off its exact photos without another fetch", async () => {
  vi.useFakeTimers();
  try {
    const records = vi.fn<Reader["records"]>().mockResolvedValue(browse);
    const artwork = vi.fn<Reader["artwork"]>().mockResolvedValue("photo");
    const read = tabRead({ records, artwork }, "fi");
    const leave = read.prepareNeighbors(lists, besideLists);
    expect(records).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    const next = read.beginCategory(lists, "wishes", vi.fn());
    expect(next.ready).toBe(browse);
    expect(next.target).toBe(records.mock.calls[0][0]);
    expect(read.initial(next.target)).toBeUndefined();
    read.confirm(next.target);
    leave?.();
    next.cancel();
    expect(read.initial(next.target)).toBe(browse);
    expect(read.take(next.target)?.task.signal.aborted).toBe(false);
    expect(read.reader.preview(items[0].image, 400)?.uri).toBe("photo");
    expect(artwork).toHaveBeenCalledTimes(6);
    expect(records).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("adopts an unfinished neighbor and aborts the opposite side on release", async () => {
  vi.useFakeTimers();
  try {
    const { read, records } = setup();
    const from = { ...lists, view: "wishes" } as const;
    records.mockImplementation(() => new Promise(() => {}));
    const leave = read.prepareNeighbors(from, adjacentViews(browse.collection));
    await vi.advanceTimersByTimeAsync(150);
    const next = read.beginCategory(from, "people");
    read.confirm(next.target);
    leave?.();
    const first = read.take(next.target);
    expect(first?.response).toBe(records.mock.results[1].value);
    expect(records.mock.calls.map(([, signal]) => signal.aborted)).toEqual([
      true,
      false,
    ]);
    first?.task.abort();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("skips searches, filters, later pages and known empty Favorites", async () => {
  vi.useFakeTimers();
  try {
    const { read, records } = setup();
    for (const extra of [{ q: "coffee" }, { owner: "owner" }, { page: 2 }]) {
      read.prepareNeighbors({ ...lists, ...extra }, besideLists);
      await vi.advanceTimersByTimeAsync(150);
    }
    const from = { ...lists, kind: "favorites" } as const;
    const counts = { lists: 1, wishes: 0, people: 2 };
    read.prepareNeighbors(from, adjacentViews({ view: "lists", counts }));
    await vi.advanceTimersByTimeAsync(150);
    expect(records).not.toHaveBeenCalled();
    const next = read.beginCategory(from, "wishes");
    expect(records).toHaveBeenCalledTimes(1);
    expect(emptyFavorite(next.target, counts)?.collection).toMatchObject({
      view: "wishes",
      items: [],
      counts,
    });
    expect(emptyFavorite(from, counts)).toBeUndefined();
    expect(emptyFavorite(next.target, undefined)).toBeUndefined();
    expect(emptyFavorite({ ...next.target, page: 2 }, counts)).toBeUndefined();
    expect(
      emptyFavorite({ ...next.target, kind: "browse" }, counts),
    ).toBeUndefined();
    read.cancel();
  } finally {
    vi.useRealTimers();
  }
});

it("never reuses failed, expired, suspended or previous-visit preparations", async () => {
  vi.useFakeTimers();
  try {
    for (const reason of ["failed", "expired", "suspended", "another visit"]) {
      const { read, records } = setup();
      if (reason === "failed")
        records.mockRejectedValueOnce(new Error("offline"));
      read.prepareNeighbors(lists, besideLists);
      await vi.advanceTimersByTimeAsync(reason === "expired" ? 10001 : 150);
      if (reason === "suspended") read.cancel();
      const source = reason === "another visit" ? { ...lists } : lists;
      const next = read.beginCategory(source, "wishes");
      expect(next.ready).toBeUndefined();
      expect(records).toHaveBeenCalledTimes(2);
      read.cancel();
      expect(records.mock.calls.every(([, signal]) => signal.aborted)).toBe(
        true,
      );
    }
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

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

it("starts a cover per list before smaller collage tiles and skips hidden memberships", () => {
  const rows = Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    title: "Weekend",
    ownerUsername: "reader",
    isOwner: true,
    canManage: true,
    image: null,
    theme: "classic" as const,
    access: "PUBLIC" as const,
    availableWishCount: 3,
    reservationsEnabled: true,
    previewImages: [0, 1, 2].map((n) => ({ ...photo, id: `${i}-${n}` })),
  }));
  const artwork = vi.fn<Reader["artwork"]>().mockResolvedValue("photo");
  const read = tabRead({ records: vi.fn(), artwork }, "fi");
  const task = new AbortController();
  read.preparePhotos(
    {
      ...data,
      collection: { ...data.collection, items: [{ hidden: true }, ...rows] },
    },
    task.signal,
  );
  expect(artwork.mock.calls.map(([source, size]) => [source.id, size])).toEqual(
    [
      ["0-0", 200],
      ["1-0", 200],
      ["2-0", 200],
      ["3-0", 200],
      ["0-1", 200],
      ["1-1", 200],
    ],
  );
  const cover = rows[0].previewImages[0];
  expect(read.reader.preview?.(cover, 200)).toBeDefined();
  expect(read.reader.preview?.({ ...cover }, 200)).toBeUndefined();
  task.abort();
  expect(read.reader.preview?.(cover, 200)).toBeUndefined();
});

it("uses the smaller variants only for the side tiles of three-photo grid covers", () => {
  const artwork = vi.fn<Reader["artwork"]>().mockResolvedValue("photo");
  const read = tabRead({ records: vi.fn(), artwork }, "en");
  const cards = [3, 2].map((count) => ({
    id: String(count),
    title: "Weekend",
    ownerUsername: "reader",
    featured: false,
    image: null,
    theme: "classic" as const,
    access: "PUBLIC" as const,
    availableWishCount: 3,
    reservationsEnabled: true,
    previewImages: Array.from({ length: count }, (_, i) => ({
      ...photo,
      id: `${count}-${i}`,
    })),
  }));
  read.preparePhotos(
    {
      kind: "collection",
      collection: {
        page: 1,
        view: "lists",
        hasNextPage: false,
        counts: null,
        items: cards,
      },
    },
    new AbortController().signal,
  );
  expect(artwork.mock.calls.map(([source, size]) => [source.id, size])).toEqual(
    [
      ["3-0", 400],
      ["2-0", 400],
      ["3-1", 200],
      ["2-1", 400],
      ["3-2", 200],
    ],
  );
});
