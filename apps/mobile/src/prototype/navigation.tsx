import { useRef, useState, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import { ScreenStack, ScreenStackItem } from "react-native-screens";
import { Context, RootHeader, palettes, useDemo, type Demo } from "./ui";
import type { Page } from "./model";

function Route({
  page,
  index,
  children,
  reduceMotion,
}: {
  page: Page;
  index: number;
  children: ReactNode;
  reduceMotion: boolean;
}) {
  const context = useDemo();
  const { s, c, go } = context;
  const stack = s.stacks[s.tab];
  const active = index === stack.length - 1;
  const [guard, setGuard] = useState<"free" | "blocked" | "confirm">("free");
  const handler = useRef<() => void>(null);
  const dismissed = useRef(false);
  const id = index === 0 ? "root" : `${s.tab}-${index}-${page}`;
  const route: Demo = {
    ...context,
    page,
    active,
    s: active
      ? s
      : {
          ...s,
          notice: null,
          stacks: { ...s.stacks, [s.tab]: stack.slice(0, index + 1) },
        },
    guard: (mode, leave) => {
      handler.current = leave;
      if (mode !== guard) setGuard(mode);
    },
  };
  return (
    <ScreenStackItem
      screenId={id}
      statusBarStyle={c.paper === palettes.dark.paper ? "light" : "dark"}
      activityState={2}
      style={StyleSheet.absoluteFill}
      contentStyle={{ backgroundColor: c.paper }}
      headerConfig={{ hidden: true }}
      stackAnimation={reduceMotion ? "none" : "default"}
      gestureEnabled={index > 0 && guard !== "blocked"}
      preventNativeDismiss={guard === "confirm"}
      onNativeDismissCancelled={() => {
        if (active) handler.current?.();
      }}
      onDismissed={() => {
        if (active && index > 0 && !dismissed.current) {
          dismissed.current = true;
          go("back");
        }
      }}
    >
      <Context.Provider value={route}>
        {index === 0 && <RootHeader />}
        {children}
      </Context.Provider>
    </ScreenStackItem>
  );
}

export function Navigation({
  children,
  reduceMotion,
}: {
  children: ReactNode;
  reduceMotion: boolean;
}) {
  const { s } = useDemo();
  return (
    <ScreenStack style={{ flex: 1 }}>
      {s.stacks[s.tab].map((page, index) => (
        <Route
          key={index === 0 ? "root" : `${s.tab}-${index}-${page}`}
          page={page}
          index={index}
          reduceMotion={reduceMotion}
        >
          {children}
        </Route>
      ))}
    </ScreenStack>
  );
}
