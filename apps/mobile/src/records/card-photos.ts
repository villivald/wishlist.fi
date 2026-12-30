import type { Reader } from "./artwork";
import type { Artwork, Content } from "./load";

export type CardPhoto = {
  size: number;
  signal: AbortSignal;
  response: Promise<string | null>;
  uri?: string | null;
};

// Begin visible photos while the finger is still on a tab or wish. Match
// the exact object from this response, never an ID from a previous visit.
export function cardPhotos(reader: Reader) {
  const photos = new WeakMap<Artwork, CardPhoto>();
  function prepare(data: Content, signal: AbortSignal) {
    if (signal.aborted) return;
    let remaining = 6;
    function start(source: Artwork | null | undefined, size: number) {
      if (!source || remaining === 0 || photos.has(source)) return;
      const task = new AbortController();
      const cancel = () => task.abort();
      signal.addEventListener("abort", cancel, { once: true });
      const timeout = setTimeout(cancel, 20000);
      const response = reader
        .artwork(source, size, task.signal)
        .catch(() => null)
        .then((uri) => {
          clearTimeout(timeout);
          signal.removeEventListener("abort", cancel);
          photo.uri = task.signal.aborted ? null : uri;
          return photo.uri;
        });
      const photo: CardPhoto = { size, signal, response };
      photos.set(source, photo);
      remaining--;
    }
    if (data.kind === "wish") {
      start(data.wish.image, 200);
    } else if (data.kind === "reservations") {
      for (const { wish } of data.collection.items) start(wish.image, 200);
    } else if (data.kind === "lists") {
      for (const item of data.collection.items)
        if ("image" in item) {
          if (item.image) start(item.image, 200);
          else for (const photo of item.previewImages ?? []) start(photo, 200);
        }
    } else if (data.kind === "collection") {
      const { collection } = data;
      if (collection.view === "lists") {
        for (const item of collection.items) {
          if (item.featured) start(item.image ?? item.previewImages?.[0], 200);
          else if (item.image) start(item.image, 400);
          else for (const image of item.previewImages ?? []) start(image, 400);
        }
      } else {
        for (const item of collection.items)
          start(item.image, collection.view === "people" ? 200 : 400);
      }
    }
  }
  return {
    prepare,
    preview(source: Artwork, size: number) {
      const photo = photos.get(source);
      return photo?.size === size && !photo.signal.aborted ? photo : undefined;
    },
  };
}
