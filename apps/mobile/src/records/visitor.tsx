import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { createText } from "@/i18n/text";
import type { Locale } from "@/i18n/config";
import type { createApi } from "../auth/api";
import { useAccessibilityPreferences } from "../preferences";
import { ControlsContext, palettes } from "../prototype/ui";
import type { Reader } from "./artwork";
import type { Arrival } from "./links";
import type { PublicTarget } from "./history";
import { NavigationStack, useNavigation, type Navigation } from "./navigation";
import { screenKey } from "./load";
import { RecordsScreen } from "./screen";
import { tabRead } from "./tab-read";
import { Home } from "./home";

export type Entry = {
  mode: "sessions" | "registration";
  target?: PublicTarget;
};

// Keep public navigation mounted while the sign-in form is open. Only
// a destination crosses into a verified workspace, never a public response.
export function Visitor({
  api,
  origin,
  locale: deviceLocale,
  arrival,
  consumeLink,
  entry,
  start,
  cancel,
  account,
  unverified,
  signOut,
  visible,
  busy,
}: {
  api: ReturnType<typeof createApi>;
  origin: string;
  locale: Locale;
  arrival?: Arrival;
  consumeLink: () => void;
  entry?: Entry;
  start: (entry: Entry) => void;
  cancel: () => void;
  account: (nav?: Navigation, forget?: () => void) => ReactNode;
  unverified: boolean;
  signOut: () => void;
  visible: boolean;
  busy: boolean;
}) {
  const nav = useNavigation("visitor");
  // A shared address can open a localized preview. Keep that language
  // with the route, so Back returns to the visitor's device preference.
  const preview = nav.stack.findLast((page) => "previewLocale" in page);
  const locale =
    preview && "previewLocale" in preview
      ? (preview.previewLocale ?? deviceLocale)
      : deviceLocale;
  const palette = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const preferences = useAccessibilityPreferences();
  const c = preferences.contrast
    ? { ...palette, border: palette.edge, muted: palette.ink }
    : palette;
  const [reader] = useState<Reader>(() => ({
    records: (page, signal, language) =>
      api.records(page, undefined, signal, language),
    artwork: (source, size, signal) =>
      api.artwork(source, size, undefined, signal),
  }));
  const read = useMemo(() => tabRead(reader, locale), [reader, locale]);
  useEffect(() => {
    if (!visible || busy) read.cancel();
    return read.cancel;
  }, [read, visible, busy]);
  useEffect(() => {
    if (
      !arrival ||
      arrival.target.kind === "invitation" ||
      arrival.target.kind === "group" ||
      busy ||
      !visible
    )
      return;
    nav.arrive({ ...arrival.target, previewLocale: arrival.locale });
    consumeLink();
  }, [arrival, busy, visible, nav, consumeLink]);
  const current = nav.current;
  const target =
    current.kind === "browse" ||
    current.kind === "person" ||
    current.kind === "wish" ||
    current.kind === "list"
      ? current
      : undefined;
  const access = () => start({ mode: "sessions", target });
  const route = { ...nav, account: access };
  function forget() {
    cancel();
    nav.home();
  }
  return (
    <ControlsContext.Provider
      value={{ c, t: createText(locale), ...preferences }}
    >
      {arrival?.target.kind === "invitation" ||
      arrival?.target.kind === "group" ? (
        account(undefined, () => {
          consumeLink();
          forget();
        })
      ) : entry ? (
        account(
          undefined,
          entry.target &&
            (entry.target.kind === "list" || entry.target.kind === "wish")
            ? forget
            : undefined,
        )
      ) : (
        <NavigationStack
          nav={route}
          disabled={!visible || busy}
          reduceMotion={preferences.reduceMotion}
        >
          {visible &&
            (current.kind === "home" ? (
              <Home
                nav={route}
                controller={reader}
                audience={unverified ? "unverified" : "visitor"}
                register={() => start({ mode: "registration" })}
                signOut={signOut}
              />
            ) : current.kind === "account" &&
              current.section === "preferences" ? (
              account(nav)
            ) : target ? (
              <RecordsScreen
                key={screenKey(target)}
                origin={origin}
                controller={read.reader}
                tabRead={read}
                prepareCategories={visible && !busy}
                target={target}
                locale={locale}
                nav={route}
                unverified={unverified}
              />
            ) : null)}
        </NavigationStack>
      )}
    </ControlsContext.Provider>
  );
}
