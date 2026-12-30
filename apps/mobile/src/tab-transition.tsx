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
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  useAnimatedStyle,
  useAnimatedReaction,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { usePages } from "./use-horizontal";
import { pageOffset } from "./gestures";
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
  return reveal !== null;
}

const Layer = memo(
  function Layer({ children }: { children: ReactNode; outgoing: boolean }) {
    return children;
  },
  (_, next) => next.outgoing,
);

// Each keyed grid keeps its transform as it moves from preview to current
// to outgoing. The selector and both grids use exactly the same coordinate.
function GridPage({
  children,
  page,
  position,
  span,
  outgoing,
  absolute,
  interactive,
}: {
  children: ReactNode;
  page: number;
  position: SharedValue<number>;
  span: number;
  outgoing: boolean;
  absolute: boolean;
  interactive: boolean;
}) {
  const width = Math.min(useWindowDimensions().width, 620);
  const motion = useAnimatedStyle(() => ({
    transform: [
      {
        translateX:
          page < 0 || position.get() === -1
            ? 0
            : pageOffset(page, position.get(), span, width),
      },
    ],
  }));
  return (
    <Animated.View
      collapsable={false}
      pointerEvents={interactive ? "auto" : "none"}
      accessibilityElementsHidden={!interactive}
      style={[
        { gap: styles.content.gap, paddingBottom: 24 },
        absolute && { position: "absolute", top: 0, left: 0, right: 0 },
        motion,
      ]}
    >
      <Layer outgoing={outgoing}>{children}</Layer>
    </Animated.View>
  );
}

export function PageTransition({
  children,
  preview,
  enabled = true,
}: {
  children: ReactNode;
  preview?: ReactNode;
  enabled?: boolean;
}) {
  const { position, index, adjacent, reduceMotion } = usePages()!;
  const [visit, setVisit] = useState({
    index,
    id: 0,
    from: undefined as number | undefined,
  });
  const { id, from } = visit;
  const moving = enabled && !reduceMotion && from !== undefined;
  const finish = useMemo(
    () => () =>
      setVisit((current) =>
        current.id === id && current.from !== undefined
          ? { ...current, from: undefined }
          : current,
      ),
    [id],
  );
  useAnimatedReaction(
    () => moving && Math.abs(position.get() - index) < 0.002,
    (atRest, previous) => {
      if (atRest && !previous) scheduleOnRN(finish);
    },
  );
  if (index !== visit.index) {
    setVisit({
      index,
      id: id + 1,
      from:
        enabled && !reduceMotion && index >= 0 && visit.index >= 0
          ? visit.index
          : undefined,
    });
    return null;
  }
  const neighbor =
    enabled &&
    !reduceMotion &&
    adjacent !== undefined &&
    adjacent !== index &&
    preview;
  // A second swipe can start while the first spring is still travelling.
  // Keep the previous page until it clears the edge, with room for a
  // new preview on the other side.
  const keys = moving ? [id - 1, id] : [id];
  if (neighbor && (!moving || from !== adjacent)) keys.push(id + 1);
  const span = moving ? Math.abs(index - from) : 1;
  return (
    <View>
      {keys.map((key) => (
        <GridPage
          key={key}
          page={key === id ? index : key < id ? from! : adjacent!}
          position={position}
          span={key > id ? 1 : span}
          outgoing={key < id}
          absolute={key > id || (moving && key === id)}
          interactive={!moving && key === id}
        >
          {key > id ? preview : children}
        </GridPage>
      ))}
    </View>
  );
}

// The native lens provides the movement. Swap complete, opaque pages in
// one frame so headings and images from different tabs never blend.
export function TabTransition({
  tab,
  enabled,
  children,
}: {
  children: ReactNode;
  enabled: boolean;
  tab: Tab;
}) {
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
  useLayoutEffect(() => {
    if (!reveal) return;
    const timeout = setTimeout(reveal.finish, 400);
    return () => clearTimeout(timeout);
  }, [reveal]);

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
  // Keep the entire stack below the floating bar. A positive zIndex on
  // the outgoing page can cover the bar when RN flattens layout views.
  return (
    <View style={{ flex: 1 }} collapsable={false}>
      {(outgoing === undefined ? [id] : [id, outgoing]).map((key) => (
        <View
          key={key}
          collapsable={false}
          pointerEvents={reveal ? "none" : "auto"}
          accessibilityElementsHidden={!!reveal}
          style={StyleSheet.absoluteFill}
        >
          <Layer outgoing={key !== id}>
            <Reveal.Provider value={reveal}>{children}</Reveal.Provider>
          </Layer>
        </View>
      ))}
    </View>
  );
}
