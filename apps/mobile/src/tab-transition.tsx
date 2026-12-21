import {
  createContext,
  memo,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { StyleSheet, View } from "react-native";
import type { Category } from "@/mobile-api/v1/records";
import type { Tab } from "./prototype/model";
import { styles } from "./prototype/ui";
import { tabReveal } from "./tab-reveal";

const Reveal = createContext<ReturnType<typeof tabReveal> | null>(null);

// The native image view can still be empty after the bytes arrive.
export function useCardDisplay(enabled: boolean) {
  const reveal = useContext(Reveal);
  const id = useId();
  useLayoutEffect(() => {
    if (enabled && reveal) return reveal.track(id);
  }, [enabled, id, reveal]);
  if (enabled && reveal) return () => reveal.displayed(id);
}

export function useTabContent(loaded: boolean) {
  const reveal = useContext(Reveal);
  useEffect(() => {
    if (loaded) reveal?.content();
  }, [loaded, reveal]);
}

const Layer = memo(
  function Layer({ children }: { children: ReactNode; outgoing: boolean }) {
    return children;
  },
  (_, next) => next.outgoing,
);

// Keep the outgoing tab or category in place until the next one paints.
// Only root tabs replace the native stack. Category switches keep the
// existing scroll view, search field and controls mounted.
export function TabTransition({
  tab,
  enabled,
  loaded,
  children,
}: {
  children: ReactNode;
  enabled: boolean;
} & (
  { tab: Tab; loaded?: never } | { tab: Category | undefined; loaded: boolean }
)) {
  const parent = useContext(Reveal);
  const inline = loaded !== undefined;
  const [visit, setVisit] = useState({
    tab,
    enabled,
    id: 0,
    outgoing: undefined as number | undefined,
  });
  const { id, outgoing } = visit;
  const reveal = useMemo(
    () =>
      outgoing === undefined
        ? null
        : tabReveal(() => {
            setVisit((current) =>
              current.id === id && current.outgoing !== undefined
                ? { ...current, outgoing: undefined }
                : current,
            );
          }),
    [id, outgoing],
  );
  useEffect(() => {
    if (loaded) reveal?.content();
  }, [loaded, reveal]);
  useLayoutEffect(() => {
    if (!reveal) return;
    // Leave room for the slow-read indicator if the category has no data.
    const timeout = setTimeout(reveal.finish, inline ? 470 : 260);
    return () => clearTimeout(timeout);
  }, [inline, reveal]);
  if (tab !== visit.tab || enabled !== visit.enabled) {
    const changed = tab !== visit.tab;
    setVisit({
      tab,
      enabled,
      id: changed ? id + 1 : id,
      outgoing:
        changed && enabled && visit.enabled ? (outgoing ?? id) : undefined,
    });
    return null;
  }
  return (
    <View style={inline ? undefined : { flex: 1 }}>
      {(outgoing === undefined ? [id] : [outgoing, id]).map((key) => (
        <View
          key={key}
          collapsable={false}
          pointerEvents={reveal ? "none" : "auto"}
          accessibilityElementsHidden={!!reveal}
          style={
            inline
              ? [
                  { gap: styles.content.gap },
                  // Only the visible grid contributes to the scroll height.
                  reveal &&
                    key === id && {
                      position: "absolute",
                      top: 0,
                      left: 0,
                      right: 0,
                      opacity: 0,
                    },
                ]
              : [StyleSheet.absoluteFill, { zIndex: key === id ? 0 : 1 }]
          }
        >
          <Layer outgoing={key !== id}>
            <Reveal.Provider value={reveal ?? parent}>
              {children}
            </Reveal.Provider>
          </Layer>
        </View>
      ))}
    </View>
  );
}
