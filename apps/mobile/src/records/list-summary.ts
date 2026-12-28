import type { ListAccess } from "@/features/wishlist/list-access";
import type { Locale } from "@/i18n/config";

export type Counts = {
  availableWishCount: number;
  reservedWishCount?: number;
  reservationsEnabled: boolean;
  access?: ListAccess;
};

export function countParts(list: Counts, locale: Locale, showStatus = true) {
  const fi = locale === "fi";
  const {
    availableWishCount: available,
    reservedWishCount: reserved,
    reservationsEnabled,
  } = list;
  const enabled = reservationsEnabled && list.access !== "HIDDEN";
  return [
    ...(enabled
      ? [
          {
            icon: "list.bullet" as const,
            text: `${available}\u00a0${fi ? "vapaana" : "available"}`,
          },
        ]
      : []),
    ...(reserved
      ? [
          {
            icon: "bookmark.fill" as const,
            text: `${reserved}\u00a0${fi ? "varattuna" : "reserved"}`,
          },
        ]
      : []),
    ...(!enabled && showStatus
      ? [
          {
            icon: "slash.circle" as const,
            text: fi ? "Varaukset pois" : "Reservations off",
          },
        ]
      : []),
  ];
}
export function wishTotals(list: Counts, locale: Locale, showStatus = true) {
  return countParts(list, locale, showStatus)
    .map((part) => part.text)
    .join(", ");
}
