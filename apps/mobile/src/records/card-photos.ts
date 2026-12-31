import type { Reader } from "./artwork";
import type { Artwork, Content } from "./load";

export type CardPhoto = {
  size: number;
  signal: AbortSignal;
  response: Promise<string | null>;
  uri?: string | null;
};

// The two small tiles of a three-photo collage occupy less than half the frame.
export function previewSize(small: boolean, count: number, index: number) {
  return small || (count === 3 && index > 0) ? "smallPreview" : "preview";
}

// Begin visible photos while the finger is still on a tab or card. Match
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
    function lists(
      items: {
        image: Artwork | null;
        previewImages?: Artwork[];
        featured?: boolean;
      }[],
      small: boolean,
    ) {
      // Give each list a recognizable cover before spending the remaining
      // request budget on second and third photos of the first rows.
      for (let index = 0; index < 3 && remaining; index++) {
        for (const item of items) {
          if (!remaining) return;
          const images = item.previewImages ?? [];
          if (item.featured || item.image) {
            if (index === 0)
              start(
                item.image ?? images[0],
                small || item.featured ? 200 : 400,
              );
          } else {
            start(
              images[index],
              previewSize(small, images.length, index) === "smallPreview"
                ? 200
                : 400,
            );
          }
        }
      }
    }
    if (data.kind === "person") {
      start(data.profile.image, 200);
    } else if (data.kind === "listMenu") {
      start(data.list.image, 200);
    } else if (data.kind === "wish") {
      start(data.wish.image, 200);
    } else if (data.kind === "reservations") {
      for (const { wish } of data.collection.items) start(wish.image, 200);
    } else if (data.kind === "lists") {
      lists(
        data.collection.items.filter((item) => "image" in item),
        true,
      );
    } else if (data.kind === "collection") {
      const { collection } = data;
      if (collection.view === "lists") {
        lists(collection.items, false);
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
