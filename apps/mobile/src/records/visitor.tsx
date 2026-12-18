import { useState } from "react";
import { useColorScheme } from "react-native";
import { createText } from "@/i18n/text";
import type { createApi } from "../auth/api";
import { useAccessibilityPreferences } from "../preferences";
import { ControlsContext, palettes } from "../prototype/ui";
import type { Reader } from "./artwork";
import type { Arrival, RecordTarget } from "./links";
import { useNavigation } from "./navigation";
import { RecordsScreen } from "./screen";

// Public reads never receive the session controller or a write action.
export function Visitor({
  api,
  origin,
  arrival,
  signIn,
  close,
  visible,
}: {
  api: ReturnType<typeof createApi>;
  origin: string;
  arrival: Arrival;
  signIn: (target: RecordTarget) => void;
  close: () => void;
  visible: boolean;
}) {
  const { locale, target } = arrival;
  const nav = useNavigation(target);
  const c = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const preferences = useAccessibilityPreferences();
  const [reader] = useState<Reader>(() => ({
    records: (page, signal) => api.records(page, undefined, signal),
    artwork: (source, size, signal) =>
      api.artwork(source, size, undefined, signal),
  }));
  const current = nav.current;
  if (!visible || (current.kind !== "list" && current.kind !== "wish"))
    return null;
  return (
    <ControlsContext.Provider
      value={{ c, t: createText(locale), ...preferences }}
    >
      <RecordsScreen
        key={JSON.stringify(current)}
        origin={origin}
        controller={reader}
        target={current}
        locale={locale}
        nav={{
          ...nav,
          back: nav.firstRecord ? close : nav.back,
          account: () => signIn(current),
        }}
      />
    </ControlsContext.Provider>
  );
}
