import { recordPath } from "@/features/auth/utils/return-to";
import { isLocale, localizedPath, type Locale } from "@/i18n/config";
import { listPath, wishPath } from "@/paths";
import type { Destination } from "./load";
import { phoneTestPaths, phoneTestWebsite } from "./test-links";

export type RecordTarget = Extract<Destination, { kind: "wish" | "list" }>;
export type InvitationTarget = { kind: "invitation"; invitationId: string };
export type GroupTarget = { kind: "group"; reservationId: string };
export type Arrival = {
  target: RecordTarget | InvitationTarget | GroupTarget;
  locale: Locale;
};
export const liveWebsite = "https://wishlist.fi";
// The local website is served on the Mac. The phone's separate gateway
// accepts only paired API requests and cannot serve website pages.
export const testWebsite = "https://127.0.0.1:3018";
export function website(apiOrigin: string) {
  return apiOrigin === liveWebsite ? liveWebsite : testWebsite;
}
export function guestLink(origin: string, locale: Locale, token: string) {
  return `${website(origin)}/${locale}/guest#${token}`;
}
// The website exposes a person's public lists through the owner filter.
export function publicListsLink(
  origin: string,
  locale: Locale,
  username: string,
) {
  const query = new URLSearchParams({ view: "lists", owner: username });
  return `${website(origin)}/${locale}/browse?${query}`;
}
export function recordLink(
  origin: string,
  locale: Locale,
  target: RecordTarget,
) {
  const path =
    target.kind === "wish"
      ? wishPath(target.listId, target.wishId)
      : listPath(target.listId);
  if (!recordPath(path)) throw new Error("Invalid record path");
  const localized = localizedPath(path, locale);
  const phone = phoneTestWebsite(origin);
  if (phone && phoneTestPaths.includes(localized)) return phone + localized;
  return website(origin) + localized;
}

// Never pass guest secrets to the navigation queue or the router.
export function parseGuestLink(value: string, origin: string) {
  if (origin === liveWebsite || !value.startsWith(testWebsite + "/"))
    return null;
  const match = /^(en|fi)\/guest#([a-z2-7]{32})$/.exec(
    value.slice(testWebsite.length + 1),
  );
  return match && isLocale(match[1])
    ? { locale: match[1], token: match[2] }
    : null;
}
export function parseRecordLink(value: string, origin: string): Arrival | null {
  const phone = phoneTestWebsite(origin);
  const prefix =
    phone && phoneTestPaths.some((path) => value === phone + path)
      ? `${phone}/`
      : `${website(origin)}/`;
  if (!value.startsWith(prefix)) return null;
  const path = value.slice(prefix.length);
  const locale = path.slice(0, 2);
  if (!isLocale(locale)) return null;
  if (origin !== liveWebsite && value.startsWith(testWebsite + "/")) {
    const group = /^\/reservations\/([a-zA-Z0-9_-]{1,128})$/.exec(
      path.slice(2),
    );
    if (group)
      return { locale, target: { kind: "group", reservationId: group[1] } };
    const match = /^\/invitations\/([a-zA-Z0-9_-]{1,128})$/.exec(path.slice(2));
    if (match)
      return { locale, target: { kind: "invitation", invitationId: match[1] } };
  }
  const ids = recordPath(path.slice(2));
  if (!ids) return null;
  const { listId, wishId } = ids;
  return {
    locale,
    target: wishId
      ? { kind: "wish", listId, wishId }
      : { kind: "list", listId, page: 1 },
  };
}

// Expo may deliver the launch URL before React mounts. Keep only the latest
// validated IDs in memory. A later sign-in cannot replay a consumed link.
// A rejected Wishlist URL leaves only a signal, never its raw path or fragment.
let waiting: Arrival | null | undefined;
let listener: ((link: Arrival | null) => void) | undefined;
export function receiveLink(link: Arrival | null) {
  if (listener) listener(link);
  else waiting = link;
}
export function listenForLinks(
  open: (link: Arrival) => void,
  unavailable?: () => void,
) {
  const receive = (link: Arrival | null) =>
    link ? open(link) : unavailable?.();
  listener = receive;
  if (waiting !== undefined) {
    const link = waiting;
    waiting = undefined;
    receive(link);
  }
  return () => {
    if (listener === receive) listener = undefined;
  };
}
