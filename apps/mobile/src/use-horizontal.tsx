import { useRef, type ReactNode } from "react";
import { View, type GestureResponderEvent } from "react-native";
import { adjacent, horizontalIntent, type Point } from "./gestures";

// Observe until the direction is clear. Leave taps, long presses and
// vertical scrolling with their original responder.
export function useHorizontal({
  enabled,
  move,
  release,
  cancel,
  edge = false,
}: {
  enabled: boolean;
  move?: (point: Point) => void;
  release: (start: Point, end: Point) => void;
  cancel?: () => void;
  edge?: boolean;
}) {
  const start = useRef<Point | undefined>(undefined);
  const clear = () => {
    start.current = undefined;
    cancel?.();
  };
  const track = ({ nativeEvent: e }: GestureResponderEvent) => {
    if (!enabled || e.touches.length !== 1) clear();
    else if (start.current) move?.(e);
  };
  return {
    onStartShouldSetResponderCapture: ({
      nativeEvent: e,
    }: GestureResponderEvent) => {
      start.current =
        enabled && e.touches.length === 1 && (!edge || e.pageX >= 28)
          ? { pageX: e.pageX, pageY: e.pageY }
          : undefined;
      return false;
    },
    onMoveShouldSetResponderCapture: ({
      nativeEvent: e,
    }: GestureResponderEvent) => {
      if (!enabled || !start.current) return false;
      const intent =
        e.touches.length === 1 ? horizontalIntent(start.current, e) : "cancel";
      if (intent === "cancel") start.current = undefined;
      return intent === "horizontal";
    },
    onResponderGrant: track,
    onResponderMove: track,
    onResponderTerminationRequest: () => true,
    onResponderTerminate: clear,
    onResponderRelease: ({ nativeEvent: e }: GestureResponderEvent) => {
      const from = start.current;
      start.current = undefined;
      if (enabled && from && !e.touches.length) release(from, e);
      else cancel?.();
    },
  };
}
export function SwipePages<T extends string>({
  items,
  selected,
  choose,
  children,
}: {
  items: readonly T[];
  selected?: T;
  choose: (item: T) => void;
  children: ReactNode;
}) {
  const handlers = useHorizontal({
    enabled: !!selected,
    edge: true,
    release: (start, end) => {
      const next = adjacent(items, selected, start, end);
      if (next) choose(next);
    },
  });
  return (
    <View style={{ gap: 14, minHeight: 240 }} {...handlers}>
      {children}
    </View>
  );
}
