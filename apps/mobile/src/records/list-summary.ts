import type { Locale } from "@/i18n/config";

type Counts = {
  availableWishCount: number;
  reservedWishCount?: number;
  reservationsEnabled: boolean;
};

export function wishTotals(list: Counts, locale: Locale, showStatus = true) {
  const fi = locale === "fi";
  const { availableWishCount: available, reservedWishCount: reserved } = list;
  return [
    fi ? `Vapaana\u00a0${available}` : `${available}\u00a0available`,
    reserved
      ? fi
        ? `${reserved}\u00a0varattuna`
        : `${reserved}\u00a0reserved`
      : null,
    showStatus &&
      !list.reservationsEnabled &&
      (fi ? "Varaukset pois" : "Reservations off"),
  ]
    .filter(Boolean)
    .join("\u00a0· ");
}
