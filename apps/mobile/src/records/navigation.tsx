import { memo, useReducer, useState, type ReactNode } from "react";
import { devicePreferences } from "../auth/device-preferences";
import { Animated, Settings, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenStack, ScreenStackItem } from "react-native-screens";
import type { Category } from "@/mobile-api/v1/records";
import { tabs, type Tab } from "../prototype/model";
import { DestinationBar, palettes, useControls } from "../prototype/ui";
import type { CollectionTarget } from "./load";
import type { TabRead } from "./tab-read";
import type { RecordTarget } from "./links";
import {
  navigate,
  start,
  type Page,
  type PublicTarget,
  type AccountSection,
} from "./history";

export function useNavigation(
  first?: PublicTarget | "visitor",
  userId?: string,
) {
  const [preference] = useState(() =>
    userId ? devicePreferences(Settings).sharedLists(userId) : undefined,
  );
  const [{ selected, stacks }, dispatch] = useReducer(
    navigate,
    first,
    (target) => start(target, preference?.load()),
  );
  const stack = stacks[selected];
  const current = stack[stack.length - 1];
  const [origins] = useState(() => new WeakMap<Page, string>());
  const [offsets] = useState(() => new WeakMap<Page, number>());
  return {
    stack,
    current,
    selected,
    destination: (tab: Tab) =>
      tab === selected ? stacks[tab][0] : stacks[tab].at(-1),
    offsets,
    origins,
    arrive: (target: RecordTarget) => dispatch({ type: "arrive", target }),
    reset: () => dispatch({ type: "reset", shared: preference?.load() }),
    select: (tab: Tab, root = false) => dispatch({ type: "select", tab, root }),
    account: () => dispatch({ type: "open", target: { kind: "account" } }),
    settings: (section: AccountSection) =>
      dispatch({ type: "open", target: { kind: "account", section } }),
    rememberShared: (value: boolean) => {
      preference?.save(value);
      dispatch({ type: "shared", value });
    },
    shared: (value: boolean) => dispatch({ type: "shared", value }),
    home: () => dispatch({ type: "open", target: { kind: "home" } }),
    afterWish: (wishId: string, target: RecordTarget) =>
      dispatch({ type: "afterWish", wishId, target }),
    show: (target: RecordTarget) => dispatch({ type: "saved", target }),
    back:
      stack.length > 1
        ? () => dispatch({ type: "back", from: current })
        : undefined,
    open: (target: Page) => dispatch({ type: "open", target }),
    paginate: (page: number, view?: Category) =>
      dispatch({ type: "page", page, view }),
    search: (target: CollectionTarget) => dispatch({ type: "search", target }),
    choose: (view: Category) => dispatch({ type: "view", view }),
  };
}
export type Navigation = ReturnType<typeof useNavigation>;

export function Tabs({
  nav,
  read,
  disabled,
  owner,
  opaque,
  reduceMotion,
}: {
  nav: Navigation;
  disabled: boolean;
  read: TabRead;
  owner: boolean;
  opaque: boolean;
  reduceMotion: boolean;
}) {
  const { c } = useControls();
  function prepare(tab: Tab, confirm = false) {
    const page = nav.destination(tab);
    if (
      !page ||
      page === nav.current ||
      ("q" in page && (page.q?.length ?? 0) > 120) ||
      page.kind === "account" ||
      page.kind === "home" ||
      page.kind === "review"
    ) {
      read.cancel();
    } else if (confirm) read.confirm(page);
    else read.begin(page);
  }
  const destinations: readonly Tab[] = owner ? ["mine", "reservations"] : tabs;
  const [tabPosition] = useState(
    () => new Animated.Value(destinations.indexOf(nav.selected)),
  );
  return (
    <SafeAreaView
      edges={["left", "right", "bottom"]}
      style={{ backgroundColor: c.paper }}
    >
      <DestinationBar
        active
        selected={nav.selected}
        onTabPressIn={prepare}
        onSlideStart={read.cancel}
        tab={(tab) => {
          prepare(tab, true);
          nav.select(tab);
        }}
        destinations={destinations}
        {...{ disabled, tabPosition, opaque, reduceMotion }}
      />
    </SafeAreaView>
  );
}

// During a push, iOS still shows part of the outgoing screen. Keep that
// mounted view only while visible, with touches and accessibility disabled
// by its parent. Discard it on disappearance, tab change or suspension.
const ScreenContent = memo(
  function ScreenContent({
    children,
  }: {
    children: ReactNode;
    departing: boolean;
  }) {
    return children;
  },
  (_, next) => next.departing,
);
export function NavigationStack({
  nav,
  accountRoot,
  children,
  reduceMotion,
  disabled,
  editor,
  cancel,
}: {
  nav: Navigation;
  accountRoot?: ReactNode;
  children: ReactNode;
  reduceMotion: boolean;
  disabled: boolean;
  editor?: ReactNode;
  cancel?: () => void;
}) {
  const { c } = useControls();
  const [presented, setPresented] = useState<number>();
  const options = {
    statusBarStyle:
      c.paper === palettes.dark.paper ? ("light" as const) : ("dark" as const),
    activityState: 2 as const,
    style: StyleSheet.absoluteFill,
    contentStyle: { backgroundColor: c.paper },
    headerConfig: { hidden: true },
    stackAnimation: reduceMotion ? ("none" as const) : ("default" as const),
  };
  // Saving replaces the editor at the same depth. Reuse its native screen
  // so iOS never pops a controller underneath the newly saved detail.
  const pages = editor ? [...nav.stack, "editor" as const] : nav.stack;
  return (
    <ScreenStack style={{ flex: 1 }}>
      {pages.map((page, index) => {
        const active = index === pages.length - 1;
        const editing = page === "editor";
        // An edge swipe exposes the Account menu before iOS sends onDismissed.
        // Keep it live beneath settings, including scroll position and locale.
        const menu = index === pages.length - 2 ? accountRoot : undefined;
        const departing =
          !menu &&
          !disabled &&
          !reduceMotion &&
          !!children &&
          index === pages.length - 2 &&
          index === presented;
        const id = `screen-${index}`;
        return (
          <ScreenStackItem
            key={id}
            screenId={id}
            {...options}
            onAppear={() => setPresented(index)}
            onDisappear={() =>
              setPresented((current) =>
                current === index ? undefined : current,
              )
            }
            gestureEnabled={active && index > 0 && !disabled}
            preventNativeDismiss={editing}
            onNativeDismissCancelled={editing ? cancel : undefined}
            onDismissed={active && !editing ? nav.back : undefined}
          >
            <View
              style={{ flex: 1 }}
              collapsable={false}
              pointerEvents={active ? "auto" : "none"}
              accessibilityElementsHidden={!active}
            >
              <ScreenContent departing={departing}>
                {active ? (editing ? editor : children) : menu}
              </ScreenContent>
            </View>
          </ScreenStackItem>
        );
      })}
    </ScreenStack>
  );
}
