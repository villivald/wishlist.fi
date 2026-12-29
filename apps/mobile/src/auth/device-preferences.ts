import { isLocale, resolveLocale, type Locale } from "@/i18n/config";

export type DeviceAppearance = "auto" | "light" | "dark";
const languageKey = "wishlist.language";
const appearanceKey = "wishlist.appearance";

// iOS stores these non-sensitive choices in this installation's UserDefaults.
// Only explicit choices are written. A link, sign-in or fallback never writes.
export function devicePreferences(settings: {
  get: (key: string) => unknown;
  set: (values: Record<string, string>) => void;
}) {
  return {
    load(deviceLanguage: string | null | undefined) {
      const language = settings.get(languageKey);
      const appearance = settings.get(appearanceKey);
      return {
        locale: isLocale(language) ? language : resolveLocale(deviceLanguage),
        appearance: resolveAppearance(appearance),
      };
    },
    sharedLists(userId: string) {
      const key = `wishlist.includeShared.${userId}`;
      return {
        load: () => settings.get(key) === "1",
        save: (value: boolean) => settings.set({ [key]: value ? "1" : "0" }),
      };
    },
    language(locale: Locale) {
      settings.set({ [languageKey]: locale });
    },
    appearance(value: DeviceAppearance) {
      settings.set({ [appearanceKey]: value });
    },
  };
}

function resolveAppearance(value: unknown): DeviceAppearance {
  return value === "light" || value === "dark" ? value : "auto";
}
