import type { Locale } from "@/i18n/config";
import type { Category } from "@/mobile-api/v1/records";
import type { Reader } from "./artwork";
import { cardPhotos } from "./card-photos";
import { categoryTarget } from "./history";
import type { CollectionTarget, Content, ReadTarget } from "./load";

export const categories = ["lists", "wishes", "people"] as const;
type Collection = Extract<Content, { kind: "collection" }>;

export function adjacentViews(
  page?: Pick<Collection["collection"], "view" | "counts">,
) {
  if (!page) return [];
  const index = categories.indexOf(page.view);
  return categories.filter(
    (view, i) => Math.abs(i - index) === 1 && page.counts?.[view] !== 0,
  );
}

// Only an explicit zero from this Favorites visit can stand in for page one.
// The selected category always gets its own fresh response, including errors.
export function emptyFavorite(
  target: CollectionTarget,
  counts: Collection["collection"]["counts"] | undefined,
): Collection | undefined {
  const { view } = target;
  if (
    target.kind !== "favorites" ||
    target.page !== 1 ||
    !view ||
    counts?.[view] !== 0
  )
    return;
  return {
    kind: "collection",
    collection: { view, page: 1, items: [], hasNextPage: false, counts },
  };
}

// Only one gesture read can be pending. Commit by route identity, never
// by tab name or a result from a previous visit.
export function tabRead(reader: Reader, locale: Locale) {
  type Read<T extends ReadTarget = ReadTarget> = {
    target: T;
    task: AbortController;
    response: Promise<Content>;
    ready?: Content;
    confirmed?: boolean;
    preview?: (data: Content | undefined) => void;
  };
  const photos = cardPhotos(reader);
  let pending: Read | undefined;
  let expiry: ReturnType<typeof setTimeout>;
  let neighbors:
    | {
        from: CollectionTarget;
        pages: Map<Category, Read<CollectionTarget>>;
        dispose: () => void;
      }
    | undefined;
  function cancelPending() {
    clearTimeout(expiry);
    pending?.preview?.(undefined);
    pending?.task.abort();
    pending = undefined;
  }
  function cancel() {
    neighbors?.dispose();
    cancelPending();
  }
  function start<T extends ReadTarget>(target: T): Read<T> {
    const task = new AbortController();
    const response = reader.records(target, task.signal, locale);
    const read: Read<T> = { target, task, response };
    void response.then(
      (data) => {
        if (task.signal.aborted) return;
        photos.prepare(data, task.signal);
        read.ready = data;
        read.preview?.(data);
      },
      () => {
        if (pending === read && !read.confirmed) cancelPending();
        else if (!read.confirmed) task.abort();
      },
    );
    return read;
  }
  function track(read: Read, preview?: Read["preview"]) {
    pending = read;
    read.preview = preview;
    expiry = setTimeout(cancelPending, preview ? 10000 : 400);
    return () => {
      if (pending === read && !read.confirmed) cancelPending();
    };
  }
  const reads = {
    cancel,
    preparePhotos: photos.prepare,
    reader: {
      records: reader.records,
      artwork: reader.artwork,
      preview: photos.preview,
    },
    begin(target: ReadTarget, preview?: (data: Content | undefined) => void) {
      cancel();
      return track(start(target), preview);
    },
    prepareNeighbors(from: CollectionTarget, views: Category[]) {
      neighbors?.dispose();
      // Do not broadcast searches or filters to categories the user hasn't opened.
      if (
        !views.length ||
        from.q ||
        from.owner ||
        from.reservable ||
        from.sort ||
        from.priority ||
        from.currency ||
        from.min ||
        from.max ||
        from.page !== 1
      )
        return;
      const pages = new Map<Category, Read<CollectionTarget>>();
      const dispose = () => {
        clearTimeout(delay);
        clearTimeout(timeout);
        for (const page of pages.values()) page.task.abort();
        pages.clear();
        if (neighbors?.pages === pages) neighbors = undefined;
      };
      // Skip transient pages during fast consecutive swipes. This is a
      // single short-lived preparation, never a background refresh loop.
      const delay = setTimeout(() => {
        if (pending) return;
        for (const next of views)
          pages.set(next, start(categoryTarget(from, next)));
      }, 120);
      const timeout = setTimeout(dispose, 10000);
      neighbors = { from, pages, dispose };
      return dispose;
    },
    beginCategory(
      from: CollectionTarget,
      view: Category,
      preview?: (data: Content | undefined) => void,
    ) {
      cancelPending();
      const pages = neighbors?.from === from ? neighbors.pages : undefined;
      const page = pages?.get(view);
      // Detach before the source screen cleans up. An in-flight request
      // and its exact photo objects transfer with the confirmed route.
      pages?.delete(view);
      const read =
        page && !page.task.signal.aborted
          ? page
          : start(categoryTarget(from, view));
      return {
        target: read.target,
        ready: read.ready,
        cancel: track(read, preview),
      };
    },
    confirm(target: ReadTarget) {
      if (pending?.target !== target) return cancel();
      pending.confirmed = true;
      pending.preview = undefined;
    },
    select(target: ReadTarget) {
      // VoiceOver, a very long drag or the edge of a glass item can
      // produce a selection without a matching touch hint.
      if (pending?.target !== target) reads.begin(target);
      reads.confirm(target);
    },
    initial(target: ReadTarget) {
      return pending?.confirmed && pending.target === target
        ? pending.ready
        : undefined;
    },
    take(target: ReadTarget) {
      if (!pending?.confirmed || pending.target !== target) return;
      clearTimeout(expiry);
      const read = pending;
      pending = undefined;
      return read;
    },
  };
  return reads;
}

export type TabRead = ReturnType<typeof tabRead>;
