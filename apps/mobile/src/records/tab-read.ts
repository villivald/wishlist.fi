import type { Locale } from "@/i18n/config";
import type { Reader } from "./artwork";
import { cardPhotos } from "./card-photos";
import type { Content, ReadTarget } from "./load";

// One fresh request per gesture. Only a completed tap on that same route
// can transfer it to a screen. Never reuse results from previous visits.
export function tabRead(reader: Reader, locale: Locale) {
  type Read = {
    target: ReadTarget;
    task: AbortController;
    response: Promise<Content>;
    ready?: Content;
    confirmed?: boolean;
  };
  const photos = cardPhotos(reader);
  let pending: Read | undefined;
  let expiry: ReturnType<typeof setTimeout>;
  function cancel() {
    clearTimeout(expiry);
    pending?.task.abort();
    pending = undefined;
  }
  return {
    cancel,
    preparePhotos: photos.prepare,
    reader: {
      records: reader.records,
      artwork: reader.artwork,
      preview: photos.preview,
    },
    begin(target: ReadTarget) {
      cancel();
      const task = new AbortController();
      const response = reader.records(target, task.signal, locale);
      const read: Read = { target, task, response };
      pending = read;
      // A drag off the tab or a long hold must not keep the response alive.
      expiry = setTimeout(cancel, 400);
      void response.then(
        (data) => {
          photos.prepare(data, task.signal);
          if (pending === read) read.ready = data;
        },
        () => {
          if (pending === read && !read.confirmed) cancel();
        },
      );
    },
    confirm(target: ReadTarget) {
      if (pending?.target === target) pending.confirmed = true;
      else cancel();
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
}

export type TabRead = ReturnType<typeof tabRead>;
