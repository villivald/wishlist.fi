import type { Reader } from "./artwork";
import { cardPhotos } from "./card-photos";
import { screenKey, type Destination } from "./load";
import type { Navigation } from "./navigation";

type CardTarget = Extract<Destination, { kind: "wish" | "list" | "person" }>;
export type HoldPhase = "start" | "release" | "open";
export type CardHold = { target: CardTarget; open: boolean };
export type HoldHandler = (phase: HoldPhase, target: CardTarget) => void;

export function cardPress(
  nav: Pick<Navigation, "open">,
  hold: HoldHandler | undefined,
  target: CardTarget,
) {
  return {
    onPress: () => nav.open(target),
    quickActions: hold ? (phase: HoldPhase) => hold(phase, target) : undefined,
  };
}

// Start the header thumbnail as soon as the card is authorized. The sheet
// can use that request without waiting for the image to show its actions.
export function cardMenuReader(reader: Reader): Reader {
  const photos = cardPhotos(reader);
  return {
    artwork: reader.artwork,
    preview: photos.preview,
    async records(target, signal, locale) {
      const data = await reader.records(
        target.kind === "list"
          ? { kind: "listMenu", listId: target.listId, from: target.from }
          : target,
        signal,
        locale,
      );
      photos.prepare(data, signal);
      return data;
    },
  };
}

// Use the last part of a deliberate hold for one read. A tap, scroll or
// cancelled swipe must never present the menu or leave a pending read behind.
export function cardHold(change: (hold?: CardHold) => void) {
  let pending: CardTarget | undefined;
  let reading = false;
  let timer: ReturnType<typeof setTimeout>;
  function reset() {
    clearTimeout(timer);
    pending = undefined;
    reading = false;
  }
  const press: HoldHandler = (phase, target) => {
    const same = pending && screenKey(pending) === screenKey(target);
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
