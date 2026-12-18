import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { createText } from "@/i18n/text";
import type { Locale } from "@/i18n/config";
import { palettes, styles } from "../prototype/ui";
import type { RecordTarget } from "./links";
import type { Destination } from "./load";

const tabs = [
  { kind: "lists", title: "My lists", icon: "list.bullet" },
  { kind: "reservations", title: "Reservations", icon: "gift" },
] as const;
type Tab = (typeof tabs)[number]["kind"];
type Page = Destination | { kind: "account" };
const start: Page[] = [{ kind: "lists", page: 1 }];

// Only keep route IDs and page numbers across a trip to the browser. The
// previous screen's records are discarded and fetched again on return.
export function useNavigation(first?: RecordTarget) {
  const [history, setHistory] = useState(() =>
    first ? [...start, first] : start,
  );
  const [arrivalRevision, nextArrival] = useState(0);
  const current = history[history.length - 1];
  function open(target: Destination) {
    setHistory((stack) => {
      const prior = stack[stack.length - 2];
      if (
        target.kind === "list" &&
        prior?.kind === "list" &&
        prior.listId === target.listId
      )
        return stack.slice(0, -1);
      return [...stack, target];
    });
  }
  function paginate(page: number) {
    setHistory((stack) => {
      const last = stack[stack.length - 1];
      if (last.kind === "wish" || last.kind === "account") return stack;
      return [...stack.slice(0, -1), { ...last, page }];
    });
  }
  return {
    current,
    arrivalRevision,
    firstRecord: history.length === 2,
    arrive: (target: RecordTarget) => {
      setHistory([...start, target]);
      nextArrival((n) => n + 1);
    },
    selected: history[0].kind,
    reset: () => setHistory(start),
    select: (kind: Tab) => setHistory([{ kind, page: 1 }]),
    account: () => setHistory([{ kind: "account" }]),
    show: (target: Destination) =>
      setHistory((stack) => {
        const last = stack[stack.length - 1];
        if (
          last.kind === "wish" &&
          target.kind === "wish" &&
          last.wishId === target.wishId
        )
          return [...stack.slice(0, -1), target];
        return [...stack, target];
      }),
    back:
      history.length > 1
        ? () =>
            setHistory((stack) =>
              stack.length > 1 ? stack.slice(0, -1) : stack,
            )
        : undefined,
    open,
    paginate,
  };
}
export type Navigation = ReturnType<typeof useNavigation>;
export function Tabs({
  nav,
  locale,
  disabled,
}: {
  nav: Navigation;
  locale: Locale;
  disabled: boolean;
}) {
  const c = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const t = createText(locale);
  return (
    <SafeAreaView
      edges={["left", "right", "bottom"]}
      style={{
        backgroundColor: c.surface,
        borderTopWidth: 1,
        borderColor: c.border,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          paddingHorizontal: 6,
          paddingVertical: 5,
        }}
      >
        {tabs.map(({ kind, title, icon }) => {
          const selected = kind === nav.selected;
          return (
            <Pressable
              key={kind}
              accessibilityRole="tab"
              accessibilityLabel={t(title)}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => nav.select(kind)}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 54,
                paddingVertical: 5,
                alignItems: "center",
                justifyContent: "center",
                gap: 3,
                borderRadius: 16,
                backgroundColor: selected
                  ? c === palettes.dark
                    ? "#665700"
                    : "#ffdb36"
                  : pressed
                    ? c.tray
                    : "transparent",
              })}
            >
              <SymbolView
                name={icon}
                size={21}
                tintColor={selected ? c.ink : c.muted}
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.4}
                style={[
                  styles.text,
                  selected && styles.bold,
                  {
                    maxWidth: "96%",
                    textAlign: "center",
                    fontSize: 14,
                    color: selected ? c.ink : c.muted,
                  },
                ]}
              >
                {t(title)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
