import {
  createContext,
  useContext,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { View, useWindowDimensions } from "react-native";
import {
  GestureDetector,
  GestureStateManager,
  usePanGesture,
} from "react-native-gesture-handler";
import {
  cancelAnimation,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { pageDrag, pageStep } from "./gestures";

export const settle = {
  stiffness: 430,
  damping: 36,
  mass: 0.85,
  overshootClamping: true,
};

type Pager = {
  index: number;
  count: number;
  choose: (index: number) => void;
  approach?: (index: number) => void;
  adjacent?: number;
  position: SharedValue<number>;
  destination: SharedValue<number>;
  reduceMotion: boolean;
};

const Pages = createContext<Pager | null>(null);
export const usePages = () => useContext(Pages);

// A separate native recognizer for each surface leaves the search field,
// filter controls and the iOS back edge outside the paging gesture.
export function SwipeSurface({ children }: { children: ReactNode }) {
  const {
    index,
    count,
    position,
    destination,
    choose,
    approach,
    reduceMotion,
  } = usePages()!;
  const start = useSharedValue(0);
  const origin = useSharedValue(index);
  const pending = useSharedValue(-1);
  const width = Math.min(620, useWindowDimensions().width);
  function track(x: number) {
    "worklet";
    const dx = x - start.get();
    const next = index - Math.sign(dx);
    if (approach && Math.abs(dx) >= 7 && pending.get() !== next) {
      pending.set(next);
      scheduleOnRN(approach, next);
    }
    const offset = pageDrag(dx, width, index, count);
    position.set(
      Math.max(index - 1, Math.min(index + 1, origin.get() - offset / width)),
    );
  }
  const swipe = usePanGesture({
    enabled: index >= 0,
    maxPointers: 1,
    activeOffsetX: [-7, 7],
    failOffsetY: [-10, 10],
    onBegin: (event) => {
      "worklet";
      start.set(event.absoluteX);
      if (event.absoluteX < 28) GestureStateManager.fail(event.handlerTag);
    },
    onActivate: (event) => {
      "worklet";
      if (reduceMotion) return;
      cancelAnimation(position);
      origin.set(position.get());
      track(event.absoluteX);
    },
    onUpdate: (event) => {
      "worklet";
      if (!reduceMotion) track(event.absoluteX);
    },
    onDeactivate: (event) => {
      "worklet";
      const next =
        index + pageStep(event.absoluteX - start.get(), event.velocityX, width);
      const commit =
        !event.canceled && next >= 0 && next < count && next !== index;
      // Continue directly from the last drag frame, even when JS is busy
      // building the new cards. Selection must never restart this spring.
      const target = commit ? next : index;
      if (!reduceMotion) {
        destination.set(target);
        const velocity = Math.max(-6, Math.min(6, -event.velocityX / width));
        // Keep a cancelled preview visible as it slides away. If the
        // user catches the spring, the new gesture owns its cleanup.
        const dropPreview = !commit && pending.get() !== -1;
        position.set(
          withSpring(
            target,
            {
              ...settle,
              velocity: event.canceled ? 0 : velocity,
            },
            (finished) => {
              if (finished && dropPreview && approach)
                scheduleOnRN(approach, -1);
            },
          ),
        );
      }
      if (commit) scheduleOnRN(choose, next);

      pending.set(-1);
    },
  });
  return <GestureDetector gesture={swipe}>{children}</GestureDetector>;
}

export function SwipePages<T extends string>({
  items,
  selected,
  choose,
  approach,
  adjacent,
  children,
  header,
  reduceMotion,
}: {
  items: readonly T[];
  selected?: T;
  choose: (item: T) => void;
  approach?: (item: T | undefined) => void;
  adjacent?: number;
  children: ReactNode;
  header: ReactNode;
  reduceMotion: boolean;
}) {
  const index = selected === undefined ? -1 : items.indexOf(selected);
  const { width } = useWindowDimensions();
  const position = useSharedValue(index);
  const destination = useSharedValue(index);
  useLayoutEffect(() => {
    // Keep the destination check on the UI thread. A swipe already owns
    // its spring and a tap can start one without a synchronous JS read.
    scheduleOnUI(() => {
      "worklet";
      if (reduceMotion || index < 0 || destination.get() < 0) {
        destination.set(index);
        position.set(index);
      } else if (destination.get() !== index) {
        destination.set(index);
        position.set(withSpring(index, settle));
      }
    });
  }, [index, position, destination, reduceMotion]);

  return (
    <Pages.Provider
      value={{
        index,
        count: items.length,
        position,
        destination,
        reduceMotion,
        choose: (i) => choose(items[i]),
        approach: approach ? (i) => approach(items[i]) : undefined,
        adjacent,
      }}
    >
      {header}
      <SwipeSurface>
        <View
          style={{
            flexGrow: 1,
            minHeight: 180,
            marginHorizontal: -16,
            paddingHorizontal: 16,
            // The phone scroll view already clips at the screen edges.
            overflow: width > 620 ? "hidden" : "visible",
          }}
        >
          {children}
        </View>
      </SwipeSurface>
    </Pages.Provider>
  );
}
