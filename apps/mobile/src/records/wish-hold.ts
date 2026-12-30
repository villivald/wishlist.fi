import type { Reader } from "./artwork";
import { cardPhotos } from "./card-photos";
import type { Destination } from "./load";

type WishTarget = Extract<Destination, { kind: "wish" }>;
export type HoldPhase = "start" | "release" | "open";
export type WishHold = { target: WishTarget; open: boolean };
export type HoldHandler = (phase: HoldPhase, target: WishTarget) => void;

// Start the header thumbnail as soon as the wish is authorized. The sheet
// can use that request without waiting for the image to show its actions.
export function wishMenuReader(reader: Reader): Reader {
  const photos = cardPhotos(reader);
  return {
    artwork: reader.artwork,
    preview: photos.preview,
    async records(target, signal, locale) {
      const data = await reader.records(target, signal, locale);
      if (data.kind === "wish") photos.prepare(data, signal);
      return data;
    },
  };
}

// Use the last part of a deliberate hold for one read. A tap, scroll or
// cancelled swipe must never present the menu or leave a pending read behind.
export function wishHold(change: (hold?: WishHold) => void) {
  let pending: WishTarget | undefined;
  let reading = false;
  let timer: ReturnType<typeof setTimeout>;
  function reset() {
    clearTimeout(timer);
    pending = undefined;
    reading = false;
  }
  const press: HoldHandler = (phase, target) => {
    const same =
      pending?.wishId === target.wishId &&
      pending.listId === target.listId &&
      pending.from === target.from &&
      pending.previewLocale === target.previewLocale;
    if (phase === "release") {
      if (!same) return;
      if (reading) change();
      reset();
    } else if (phase === "open") {
      // VoiceOver can open directly. Preserve object identity on a hold so
      // useRecords continues the same permission check after finger lift.
      const current = same && pending ? pending : target;
      reset();
      change({ target: current, open: true });
    } else {
      if (reading) change();
      reset();
      pending = target;
      timer = setTimeout(() => {
        reading = true;
        change({ target, open: false });
        // A disappearing card may never receive a release.
        timer = setTimeout(() => press("release", target), 1000);
      }, 170);
    }
  };
  return { press, reset };
}
