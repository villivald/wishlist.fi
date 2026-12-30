import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { Image } from "expo-image";
import { SymbolView, type SFSymbol } from "expo-symbols";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
  type TextInputProps,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  measure as measureView,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { barPosition, barTarget } from "../gestures";
import { SwipeSurface, usePages, settle } from "../use-horizontal";
import { SafeAreaView } from "react-native-safe-area-context";
import { wishlistWordmarkPath } from "@/assets/branding/wishlist-wordmark";
import type { createTranslator } from "@/i18n/translator";
import { screenKey, tabs, type Page, type Session, type Tab } from "./model";

export const art = {
  winter: require("../../../../public/illustrations/themes/occasion-christmas.webp"),
  cosmos: require("../../../../public/illustrations/themes/cosmic-circles.webp"),
  waves: require("../../../../public/illustrations/themes/shin-bijutsukai-0016.webp"),
  leaves: require("../../../../public/illustrations/archive/hero-shin-bijutsukai-0089.webp"),
  citrus: require("../../../../public/illustrations/archive/hero-bizzarria-citrus.webp"),
  abstract: require("../../../../public/illustrations/archive/hero-childhood-print.webp"),
  flowers: require("../../../../public/illustrations/archive/hero-redon-flowers.webp"),
  party: require("../../../../public/illustrations/themes/occasion-birthday.webp"),
  book: require("../../../../public/illustrations/archive/peto-books.webp"),
  coffee: require("../../../../public/illustrations/archive/causey-cup-and-saucer.webp"),
  tulips: require("../../../../public/illustrations/archive/wirt-tulips.webp"),
};
export const palettes = {
  light: {
    paper: "#faf8f0",
    ink: "#292731",
    muted: "#625f66",
    surface: "#fffdf8",
    edge: "#8b897f",
    border: "#d0ccc1",
    tray: "#eeebe1",
    danger: "#a12b41",
    hidden: { color: "#ffffff", backgroundColor: "#604579" },
    reserved: { color: "#ffffff", backgroundColor: "#266047" },
    tones: ["#f4edca", "#ede5f2", "#e5eddf"],
  },
  dark: {
    paper: "#202321",
    ink: "#faf8f0",
    muted: "#c7c9be",
    surface: "#282b27",
    edge: "#909788",
    border: "#565c51",
    tray: "#30352f",
    danger: "#ffb1bc",
    hidden: { color: "#392650", backgroundColor: "#e1ccfa" },
    reserved: { color: "#163d2b", backgroundColor: "#bce7cc" },
    tones: ["#373629", "#322e3c", "#2c382e"],
  },
};
export const yellow = "#ffd803";
const black = "#292731";
// Render the web header artwork once per theme, without the email image’s paper background.
function headerLogo(ink: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="130" viewBox="0 0 720 130">
    <path transform="translate(4 18) scale(4)" fill="${yellow}" stroke="${ink}" stroke-width="2" stroke-linejoin="round" d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z"/>
    <path transform="translate(137 14)" fill="${ink}" d="${wishlistWordmarkPath}"/>
  </svg>`;
  return { uri: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` };
}
export const logos = {
  light: headerLogo(palettes.light.ink),
  dark: headerLogo(palettes.dark.ink),
};

export type Demo = {
  s: Session;
  active: boolean;
  tabPosition: SharedValue<number>;
  opaque: boolean;
  reduceMotion: boolean;
  appearance: "light" | "dark" | "system";
  setAppearance: (value: "light" | "dark" | "system") => void;
  setLanguage: (value: "fi" | "en") => void;
  guard?: (mode: "free" | "blocked" | "confirm", leave: () => void) => void;
  set: Dispatch<SetStateAction<Session>>;
  page: Page;
  go: (
    page: Page | "back",
    patch?: Partial<Session>,
    replace?: boolean,
  ) => void;
  tab: (tab: Tab, root?: boolean) => void;
  menu: () => void;
  t: ReturnType<typeof createTranslator>;
  tr: (en: string, fi: string) => string;
  c: typeof palettes.light;
  scroll: Map<string, number>;
  origins: Map<string, string>;
  bold: boolean;
  contrast: boolean;
};
export const Context = createContext<Demo | null>(null);
export function useDemo() {
  const demo = useContext(Context);
  if (!demo) throw Error("Missing demo context");
  return demo;
}
export const ControlsContext = createContext<Pick<
  Demo,
  "c" | "t" | "bold" | "contrast" | "reduceMotion"
> | null>(null);
export function useControls() {
  const shared = useContext(ControlsContext);
  const demo = useContext(Context);
  const controls = shared ?? demo;
  if (!controls) throw Error("Missing control theme");
  return controls;
}
export function useDelay() {
  const [waiting, setWaiting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  function run(done: () => void, delay = 900) {
    if (timer.current !== null) return;
    setWaiting(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setWaiting(false);
      done();
    }, delay);
  }
  return { waiting, run };
}
export function useHeadingSize() {
  const { fontScale } = useWindowDimensions();
  return Math.min(34, 18 + 16 / fontScale);
}

export function Label({
  children,
  spokenLabel,
  textRef,
  lines,
  kind = "body",
  center = false,
}: {
  children: ReactNode;
  spokenLabel?: string;
  textRef?: Ref<ComponentRef<typeof Text>>;
  lines?: number;
  kind?: "body" | "heading" | "title" | "note" | "bold" | "error";
  center?: boolean;
}) {
  const { c, t, bold } = useControls();
  const headingSize = useHeadingSize();
  const heading = kind === "heading";
  return (
    <Text
      ref={textRef}
      numberOfLines={lines}
      lineBreakStrategyIOS={kind === "bold" ? "push-out" : undefined}
      accessibilityLabel={spokenLabel}
      accessibilityLanguage={t.locale}
      accessibilityRole={
        heading ? "header" : kind === "error" ? "alert" : undefined
      }
      style={[
        styles.text,
        styles[kind],
        bold && (kind === "body" || kind === "note") && { fontWeight: "600" },
        {
          color:
            kind === "note" ? c.muted : kind === "error" ? c.danger : c.ink,
        },
        heading && { fontSize: headingSize },
        center && { textAlign: "center" },
      ]}
    >
      {children}
    </Text>
  );
}
export function Email({
  address,
  note = false,
}: {
  address: string;
  note?: boolean;
}) {
  const { t } = useControls();
  return (
    <Label
      kind={note ? "note" : "body"}
      spokenLabel={`${t("Email")}, ${address}`}
    >
      {address}
    </Label>
  );
}

export function Icon({
  name,
  size = 21,
  color,
}: {
  name: SFSymbol;
  size?: number;
  color?: string;
}) {
  const { c } = useControls();
  return (
    <SymbolView
      name={name}
      size={size}
      style={{ width: size, height: size }}
      tintColor={color ?? c.ink}
      accessible={false}
    />
  );
}
// Retain only the originating control’s name when its screen unmounts.
type Control = ComponentRef<typeof Pressable>;
export const FocusContext = createContext<{
  origin?: string;
  target: React.RefObject<Control | null>;
  remember: (id: string) => void;
} | null>(null);

// Give the category pan a chance to claim the touch before press feedback.
// Pressable still dispatches taps on release and keeps its long-press deadline.
const categoryPressDelay = 135;

export function useTrigger(id: string, onPress: () => void) {
  const focus = useContext(FocusContext);
  const pages = usePages();
  return {
    unstable_pressDelay: pages?.approach ? categoryPressDelay : undefined,
    ref: focus?.origin === id ? focus.target : undefined,
    onPress: () => {
      focus?.remember(id);
      onPress();
    },
  };
}

export function Avatar({
  name,
  uri,
  size = 44,
  tone = 0,
}: {
  name: string;
  uri?: string;
  size?: number;
  tone?: number;
}) {
  const { c } = useControls();
  const frame = { width: size, height: size, borderRadius: size / 2 };
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase();
  return uri ? (
    <Image source={{ uri }} accessible={false} style={frame} />
  ) : (
    <View
      accessibilityElementsHidden
      style={[
        frame,
        {
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: c.tones[tone % 3],
        },
      ]}
    >
      <Text
        accessible={false}
        allowFontScaling={false}
        style={[styles.bold, { color: c.ink, fontSize: size * 0.36 }]}
      >
        {initials}
      </Text>
    </View>
  );
}
export function Button({
  leading,
  iconOnly = false,
  testID,
  label,
  spokenLabel = label,
  icon,
  onPress,
  kind = "outline",
  busy = false,
  selected,
  disabled = false,
  compact = false,
  paired = false,
  navigation = false,
  count,
}: {
  label: string;
  testID?: string;
  spokenLabel?: string;
  leading?: ReactNode;
  iconOnly?: boolean;
  icon?: SFSymbol;
  onPress: () => void;
  kind?: "primary" | "plain" | "outline" | "danger" | "plainDanger" | "row";
  busy?: boolean;
  selected?: boolean;
  disabled?: boolean;
  compact?: boolean;
  paired?: boolean;
  navigation?: boolean;
  count?: number;
}) {
  const { c, t, contrast } = useControls();
  const trigger = useTrigger(spokenLabel, onPress);
  const primary = kind === "primary",
    plain = kind === "plain" || kind === "plainDanger",
    row = kind === "row";
  const color = primary
    ? black
    : kind === "danger" || kind === "plainDanger"
      ? c.danger
      : selected
        ? c.paper
        : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLanguage={t.locale}
      testID={testID}
      accessibilityLabel={spokenLabel}
      accessibilityShowsLargeContentViewer={navigation}
      accessibilityLargeContentTitle={navigation ? spokenLabel : undefined}
      accessibilityState={{ busy, disabled: busy || disabled, selected }}
      disabled={busy || disabled}
      {...(navigation && kind === "plain" ? { onPress } : trigger)}
      style={({ pressed }) => [
        styles.button,
        {
          opacity: pressed || disabled ? 0.58 : 1,
          borderColor:
            (primary && !contrast) || plain
              ? "transparent"
              : row
                ? c.border
                : kind === "danger"
                  ? c.danger
                  : c.edge,
          backgroundColor: primary
            ? yellow
            : selected
              ? c.ink
              : plain
                ? "transparent"
                : c.surface,
        },
        primary && !compact && !paired && { minHeight: 50 },
        // Each action needs at least half the row after the 3% gap.
        // Wider native labels wrap the pair onto two full-width rows.
        paired && {
          minWidth: "48.5%",
          flexGrow: 1,
          flexShrink: 1,
          paddingHorizontal: 10,
        },
        compact && { borderRadius: 24, paddingHorizontal: 10 },
        iconOnly &&
          compact && {
            width: 44,
            height: 44,
            paddingHorizontal: 0,
            paddingVertical: 0,
            borderRadius: 22,
          },
        plain && { paddingHorizontal: 3 },
        row && { minHeight: 58 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        (leading ??
        (icon && (
          <Icon
            name={icon}
            color={color}
            size={compact && !iconOnly ? 18 : 21}
          />
        )))
      )}
      {!iconOnly && (
        <Text
          maxFontSizeMultiplier={navigation ? 1.65 : undefined}
          style={[
            styles.text,
            styles.bold,
            {
              color,
              fontSize: compact ? 15 : 17,
              flexShrink: 1,
              textAlign: row ? "left" : "center",
            },
            row && { flex: 1 },
          ]}
        >
          {label}
        </Text>
      )}
      {!!count && (
        <Text
          style={[
            styles.text,
            styles.bold,
            {
              color: black,
              backgroundColor: yellow,
              fontSize: 14,
              minWidth: 22,
              textAlign: "center",
              paddingHorizontal: 5,
              borderRadius: 11,
              overflow: "hidden",
            },
          ]}
        >
          {count}
        </Text>
      )}
      {row && <Icon name="chevron.right" color={c.muted} size={14} />}
    </Pressable>
  );
}
export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}
export function Panel({
  children,
  tone,
  actionFooter = false,
}: {
  children: ReactNode;
  tone?: number;
  actionFooter?: boolean;
}) {
  const { c } = useControls();
  return (
    <View
      style={[
        styles.panel,
        actionFooter && { paddingBottom: 0 },
        {
          backgroundColor: tone === undefined ? c.surface : c.tones[tone],
          borderColor: c.border,
        },
      ]}
    >
      {children}
    </View>
  );
}
export function Notice({
  children,
  error = false,
}: {
  children: string;
  error?: boolean;
}) {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(children);
  }, [children]);
  return (
    <Panel tone={error ? 0 : 2}>
      <Label kind={error ? "error" : "body"}>{children}</Label>
    </Panel>
  );
}
export function Toggle({
  label,
  value,
  onChange,
  disabled = false,
  testID,
}: {
  label: string;
  disabled?: boolean;
  testID?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const { t } = useControls();
  // iOS lightens the off track in system dark mode and darkens it in light mode,
  // even when the app has its own theme. Keep the rendered grey near #82808b.
  const off = useColorScheme() === "dark" ? "#56535e" : "#96949d";
  return (
    <Pressable
      accessibilityRole="switch"
      testID={testID}
      disabled={disabled}
      accessibilityState={{ checked: value, disabled }}
      accessibilityLanguage={t.locale}
      accessibilityLabel={label}
      onPress={() => onChange(!value)}
      style={[styles.split, { minHeight: 44, justifyContent: "space-between" }]}
    >
      <Label kind="bold">{label}</Label>
      <View pointerEvents="none" accessibilityElementsHidden>
        <Switch
          value={value}
          accessible={false}
          disabled={disabled}
          trackColor={{ false: off, true: "#287e54" }}
          ios_backgroundColor={off}
          thumbColor="#ffffff"
        />
      </View>
    </Pressable>
  );
}

type Input = ComponentRef<typeof TextInput>;
export function useFormFields() {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const fields = useRef(new Map<string, Input>());
  const rows = useRef(new Map<string, ComponentRef<typeof View>>());
  function bind(name: string) {
    return {
      rowRef: (row: ComponentRef<typeof View> | null) => {
        if (row) rows.current.set(name, row);
        else rows.current.delete(name);
      },
      inputRef: (input: Input | null) => {
        if (input) fields.current.set(name, input);
        else fields.current.delete(name);
      },
    };
  }
  // Keep the focus callback stable so an unrelated render doesn't repeat
  // a validation announcement or move focus back to a corrected field.
  const report = useCallback((name: string, message: string) => {
    requestAnimationFrame(() => {
      const field = fields.current.get(name);
      field?.focus();
      const scroll = scrollRef.current;
      const content = scroll?.getInnerViewRef();
      if (scroll && content) {
        rows.current
          .get(name)
          ?.measureLayout(content, (_x, y) =>
            scroll.scrollTo({ y: Math.max(0, y - 10), animated: false }),
          );
      }
      if (field) AccessibilityInfo.sendAccessibilityEvent(field, "focus");
      AccessibilityInfo.announceForAccessibilityWithOptions(message, {
        queue: true,
      });
    });
  }, []);
  return { bind, report, scrollRef };
}

export function Field({
  inputRef,
  rowRef,
  defaultValue,
  label,
  error,
  ...props
}: TextInputProps & {
  rowRef?: Ref<ComponentRef<typeof View>>;
  inputRef?: Ref<Input>;
  label: string;
  error?: string;
}) {
  const { c, t, bold } = useControls();
  // Keep the native editing buffer stable during rapid input. Remount only for explicit resets.
  const [initialText] = useState(defaultValue);
  return (
    <View ref={rowRef} collapsable={false} style={{ gap: 6 }}>
      {props.returnKeyType !== "search" && <Label kind="bold">{label}</Label>}
      <TextInput
        ref={inputRef}
        defaultValue={initialText}
        accessibilityLanguage={t.locale}
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={c.muted}
        style={[
          styles.input,
          bold && { fontWeight: "600" },
          styles.text,
          {
            color: c.ink,
            borderColor: error ? c.danger : c.edge,
            backgroundColor: c.surface,
          },
          props.multiline && { minHeight: 88, textAlignVertical: "top" },
        ]}
        {...props}
      />
      {error && <Label kind="error">{error}</Label>}
    </View>
  );
}
export function Choices<T extends string>({
  items,
  counts,
  twoColumns = false,
  swipe = false,
  spokenLabel,
  selected,
  choose,
  disabled = false,
}: {
  disabled?: boolean;
  twoColumns?: boolean;
  swipe?: boolean;
  spokenLabel?: (item: T, label: string) => string;
  // null reserves badge space while Favorites is loading.
  counts?: Partial<Record<T, number>> | null;
  items: readonly (readonly [T, string])[];
  selected: T | undefined;
  choose: (item: T) => void;
}) {
  const { c, t } = useControls();
  const { width, fontScale } = useWindowDimensions();
  const stack =
    width / fontScale < (twoColumns ? 280 : counts !== undefined ? 365 : 330);
  const [rowWidth, setRowWidth] = useState(0);
  const pages = usePages();
  const animate =
    swipe &&
    pages &&
    !stack &&
    !pages.reduceMotion &&
    selected !== undefined &&
    rowWidth > 0;
  const content = (id: T, text: string, highlighted: boolean) => (
    <>
      <Text
        style={[
          styles.bold,
          styles.text,
          {
            color: highlighted ? c.paper : c.ink,
            textAlign: "center",
            fontSize: 15,
          },
        ]}
      >
        {text}
      </Text>
      {counts !== undefined && (
        <View
          accessibilityElementsHidden
          style={{
            opacity: counts === null ? 0 : 1,
            backgroundColor: highlighted ? yellow : c.surface,
            borderRadius: 12,
            paddingHorizontal: 5,
            minWidth: 20,
            paddingVertical: 2,
          }}
        >
          <Text
            style={[
              styles.bold,
              {
                color: highlighted ? black : c.ink,
                textAlign: "center",
                fontSize: 12,
              },
            ]}
          >
            {counts === null
              ? null
              : (counts[id] ?? 0) > 99
                ? "99+"
                : (counts[id] ?? 0)}
          </Text>
        </View>
      )}
    </>
  );
  const row = (
    <View
      onLayout={
        swipe
          ? (event) => setRowWidth(event.nativeEvent.layout.width)
          : undefined
      }
      style={[
        styles.segment,
        { backgroundColor: c.tray, flexDirection: stack ? "column" : "row" },
        twoColumns && !stack && { flexWrap: "wrap" },
      ]}
    >
      {items.map(([id, text]) => (
        <Pressable
          key={id}
          accessibilityLabel={spokenLabel?.(id, text) ?? text}
          accessibilityValue={
            counts ? { text: String(counts[id] ?? 0) } : undefined
          }
          accessibilityLanguage={id === "fi" || id === "en" ? id : t.locale}
          accessibilityRole="button"
          accessibilityState={{ selected: id === selected, disabled }}
          disabled={disabled}
          unstable_pressDelay={
            swipe && pages?.approach ? categoryPressDelay : undefined
          }
          onPress={() => choose(id)}
          style={({ pressed }) => [
            styles.choice,
            !stack &&
              (twoColumns ? { flexBasis: "48%", flexGrow: 1 } : { flex: 1 }),
            {
              backgroundColor:
                !animate && id === selected ? c.ink : "transparent",
              opacity: pressed && !(swipe && pages?.approach) ? 0.6 : 1,
            },
          ]}
        >
          {content(id, text, !animate && id === selected)}
        </Pressable>
      ))}
      {animate && (
        <ChoiceHighlight
          width={rowWidth}
          count={items.length}
          position={pages.position}
          color={c.ink}
        >
          {items.map(([id, text]) => (
            <View key={id} style={[styles.choice, { flex: 1 }]}>
              {content(id, text, true)}
            </View>
          ))}
        </ChoiceHighlight>
      )}
    </View>
  );
  return swipe && pages && !disabled ? <SwipeSurface>{row}</SwipeSurface> : row;
}

// Move the clip and its contents in opposite directions. The labels stay
// still and keep their contrast even when the thumb is between choices.
function ChoiceHighlight({
  width,
  count,
  position,
  color,
  children,
}: {
  width: number;
  count: number;
  position: SharedValue<number>;
  color: string;
  children: ReactNode;
}) {
  const inset = styles.segment.padding;
  const gap = styles.segment.gap;
  const inner = width - 2 * inset;
  const step = (inner + gap) / count;
  const mask = useAnimatedStyle(() => ({
    transform: [
      { translateX: Math.max(0, Math.min(count - 1, position.get())) * step },
    ],
  }));
  const labels = useAnimatedStyle(() => ({
    transform: [
      { translateX: -Math.max(0, Math.min(count - 1, position.get())) * step },
    ],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          position: "absolute",
          left: inset,
          top: inset,
          bottom: inset,
          width: step - gap,
          borderRadius: styles.choice.borderRadius,
          overflow: "hidden",
          backgroundColor: color,
        },
        mask,
      ]}
    >
      <Animated.View
        style={[{ flex: 1, width: inner, flexDirection: "row", gap }, labels]}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}
function TabBar() {
  const { s, tab, active, opaque, reduceMotion, tabPosition } = useDemo();
  return (
    <DestinationBar
      selected={s.tab}
      {...{ tab, active, opaque, reduceMotion, tabPosition }}
    />
  );
}

export function DestinationBar({
  selected,
  tab,
  active,
  opaque,
  reduceMotion,
  tabPosition,
  disabled = false,
  destinations = tabs,
  onTabPressIn,
  onSlideStart,
}: Pick<Demo, "tab" | "active" | "opaque" | "reduceMotion" | "tabPosition"> & {
  selected: Tab;
  disabled?: boolean;
  destinations?: readonly Tab[];
  onSlideStart?: () => void;
  onTabPressIn?: (tab: Tab) => void;
}) {
  const { c, t, contrast } = useControls();
  const { width } = useWindowDimensions();
  const [barWidth, measure] = useState(width);
  const glass =
    !opaque &&
    !contrast &&
    isGlassEffectAPIAvailable() &&
    isLiquidGlassAvailable();
  const index = destinations.indexOf(selected);
  const step = barWidth / destinations.length;
  const bar = useAnimatedRef<Animated.View>();
  const [preview, showPreview] = useState<number>();
  const count = destinations.length;
  const hover = useSharedValue(-1);
  const lift = useSharedValue(0);
  const finish = (target?: number) => {
    showPreview(undefined);
    if (!disabled && active && target !== undefined && target !== index)
      tab(destinations[target]);
  };
  const slide = usePanGesture({
    enabled: !!onSlideStart && active && !disabled,
    maxPointers: 1,
    activeOffsetX: [-6, 6],
    failOffsetY: [-14, 14],
    onActivate: () => {
      "worklet";
      if (onSlideStart) scheduleOnRN(onSlideStart);
      if (!reduceMotion) lift.set(withSpring(1, settle));
    },
    onUpdate: (event) => {
      "worklet";
      const rect = measureView(bar);
      if (!rect) return;
      const x = event.absoluteX - rect.pageX;
      const position = barPosition(x, rect.width, count);
      const next = Math.round(position);
      if (hover.get() !== next) {
        hover.set(next);
        scheduleOnRN(showPreview, next);
      }
      tabPosition.set(reduceMotion ? next : position);
    },
    onDeactivate: (event) => {
      "worklet";
      const rect = measureView(bar);
      const next =
        rect && !event.canceled
          ? barTarget(
              event.absoluteX - rect.pageX,
              event.absoluteY - rect.pageY,
              rect.width,
              rect.height,
              count,
            )
          : undefined;
      hover.set(-1);
      lift.set(withSpring(0, settle));
      tabPosition.set(
        reduceMotion ? (next ?? index) : withSpring(next ?? index, settle),
      );
      scheduleOnRN(finish, next);
    },
  });
  const highlight = useAnimatedStyle(() => ({
    transform: [
      { translateX: tabPosition.get() * step },
      { scaleX: 1 + lift.get() * 0.23 },
      { scaleY: 1 + lift.get() * 0.12 },
    ],
  }));
  // Inactive stack screens never drive the shared tab indicator.
  useLayoutEffect(() => {
    if (active)
      tabPosition.set(reduceMotion ? index : withSpring(index, settle));
  }, [active, index, reduceMotion, tabPosition, disabled]);
  const dark = c.paper === palettes.dark.paper;
  const labels = [
    t("My lists"),
    t("Browse"),
    t("Favorites"),
    t("Reservations"),
  ];
  const symbols: SFSymbol[] = ["list.bullet", "safari", "heart", "gift"];
  return (
    <GestureDetector gesture={slide}>
      <Animated.View
        accessibilityRole="tabbar"
        ref={bar}
        onLayout={(e) => measure(e.nativeEvent.layout.width)}
        style={[styles.tabs, { borderColor: c.border }]}
      >
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          style={[
            {
              position: "absolute",
              top: 5,
              left: 0,
              width: `${100 / destinations.length}%`,
              alignItems: "center",
            },
            highlight,
          ]}
        >
          {glass ? (
            <GlassView
              style={styles.indicator}
              tintColor={dark ? "#776407" : "#ffdb36"}
              colorScheme={dark ? "dark" : "light"}
            />
          ) : (
            <View
              style={[
                styles.indicator,
                { backgroundColor: dark ? "#665700" : yellow },
              ]}
            />
          )}
        </Animated.View>
        {destinations.map((key) => {
          const i = tabs.indexOf(key);
          const active =
            preview === undefined
              ? selected === key
              : destinations[preview] === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLanguage={t.locale}
              accessibilityShowsLargeContentViewer
              accessibilityLargeContentTitle={labels[i]}
              disabled={disabled}
              accessibilityState={{ selected: key === selected, disabled }}
              accessibilityLabel={labels[i]}
              onPressIn={() => onTabPressIn?.(key)}
              onPress={() => tab(key)}
              style={styles.tab}
            >
              <View style={styles.indicator}>
                <Icon name={symbols[i]} color={active ? c.ink : c.muted} />
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.35}
                style={{
                  fontSize: 11,
                  fontWeight: active ? "700" : "500",
                  color: active ? c.ink : c.muted,
                  textAlign: "center",
                }}
              >
                {labels[i]}
              </Text>
            </Pressable>
          );
        })}
      </Animated.View>
    </GestureDetector>
  );
}
export function RootHeader() {
  const { s, c, t, go, menu, page } = useDemo();
  const { width, fontScale } = useWindowDimensions();
  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: c.paper }}
    >
      <View style={styles.header}>
        {width / fontScale >= 360 ? (
          <View style={styles.brand}>
            <Image
              accessible
              accessibilityLabel="Wishlist"
              source={
                c.paper === palettes.dark.paper ? logos.dark : logos.light
              }
              contentFit="contain"
              style={{ width: 121, height: 24 }}
            />
          </View>
        ) : null}
        {
          <Button
            navigation
            compact
            kind="plain"
            label="Demo"
            icon="slider.horizontal.3"
            onPress={menu}
          />
        }
        {s.signed && (
          <Button
            navigation
            compact
            label={t("Account")}
            leading={
              <Avatar
                size={26}
                name={s.plan === "other" ? "Elli Mäkelä" : s.profile.name}
                uri={s.plan === "other" ? undefined : s.profile.avatar}
              />
            }
            onPress={() => go("account")}
          />
        )}
        {!s.signed && page === "welcome" && (
          <Button
            navigation
            compact
            label={t("Sign in")}
            onPress={() => go("login")}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

type ScreenProps = {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  trailing?: ReactNode;
  back?: (() => void) | false;
  scrollRef?: React.RefObject<ComponentRef<typeof ScrollView> | null>;
  form?: boolean;
  busy?: boolean;
};
export function Screen({
  title,
  children,
  action,
  trailing,
  back,
  scrollRef,
  form = false,
  busy = false,
}: ScreenProps) {
  const { s, c, t, tr, go, menu, active, guard, scroll, origins } = useDemo();
  const root = s.stacks[s.tab].length === 1;
  const { fontScale, height, width } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const key = screenKey(s);
  const [offset] = useState(() => scroll.get(key) ?? 0);
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const target = useRef<Control>(null);
  const [origin] = useState(() => origins.get(key));
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
        const element =
          target.current ?? (offset === 0 ? heading.current : null);
        if (enabled && element)
          AccessibilityInfo.sendAccessibilityEvent(element, "focus");
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [offset, active]);
  const internalRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const ref = scrollRef ?? internalRef;
  const restored = useRef(false);
  const canBack = back !== false && (!!back || !root);
  function leave() {
    if (!canBack || busy) return;
    if (back) back();
    else go("back");
  }
  useLayoutEffect(() => {
    guard?.(!canBack || busy ? "blocked" : back ? "confirm" : "free", leave);
  });
  const save = action ? (
    <View style={[styles.action, { borderColor: c.border }]}>{action}</View>
  ) : null;
  return (
    <FocusContext.Provider
      value={{ origin, target, remember: (id) => origins.set(key, id) }}
    >
      <SafeAreaView
        edges={root ? ["bottom", "left", "right"] : undefined}
        style={{ flex: 1, backgroundColor: c.paper }}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior="padding"
          onAccessibilityEscape={canBack && !busy ? leave : undefined}
        >
          {!root && (
            <View style={styles.header}>
              {canBack && (
                <Button
                  navigation
                  compact
                  label={form ? t("Cancel") : tr("Back", "Takaisin")}
                  icon={form ? undefined : "chevron.left"}
                  kind="plain"
                  disabled={busy}
                  onPress={leave}
                />
              )}
              {!form && (
                <Button
                  navigation
                  compact
                  kind="plain"
                  label="Demo"
                  icon="slider.horizontal.3"
                  onPress={menu}
                />
              )}
            </View>
          )}
          <ScrollView
            ref={ref}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            scrollEventThrottle={100}
            onScroll={(event) => {
              if (!form)
                scroll.set(key, Math.max(0, event.nativeEvent.contentOffset.y));
            }}
            onContentSizeChange={() => {
              if (!restored.current && !form && offset > 0) {
                restored.current = true;
                ref.current?.scrollTo({ y: offset, animated: false });
              }
            }}
            contentContainerStyle={styles.content}
          >
            <Row>
              <View
                style={
                  trailing && width / fontScale >= 350
                    ? { flex: 1 }
                    : { flexShrink: 1 }
                }
              >
                <Label kind="heading" textRef={heading}>
                  {title}
                </Label>
              </View>
              {trailing}
            </Row>
            {children}
            {inline && action}
          </ScrollView>
          {!inline && save}
          {!form && s.signed && <TabBar />}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </FocusContext.Provider>
  );
}
export const styles = StyleSheet.create({
  text: { fontFamily: "Manrope", fontSize: 17, flexShrink: 1 },
  body: { lineHeight: 24 },
  bold: { fontWeight: "700" },
  error: { fontWeight: "600" },
  note: { fontSize: 15, lineHeight: 21 },
  heading: { fontFamily: "Fraunces", letterSpacing: -0.8 },
  title: { fontFamily: "Fraunces", fontSize: 22, letterSpacing: -0.4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
  },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 4,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 4,
    flexWrap: "wrap",
    minHeight: 48,
  },
  brand: { padding: 5 },
  button: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  input: {
    minHeight: 50,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  segment: { borderRadius: 15, gap: 3, padding: 4 },
  choice: {
    flexDirection: "row",
    gap: 4,
    flexWrap: "wrap",
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    alignContent: "center",
    borderRadius: 11,
    padding: 4,
  },
  panel: { padding: 15, gap: 10, borderWidth: 1, borderRadius: 16 },
  content: {
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 14,
  },
  action: { borderTopWidth: 1, padding: 12, paddingHorizontal: 16, gap: 8 },
  tabs: { borderTopWidth: 1, flexDirection: "row" },
  tab: { alignItems: "center", gap: 4, flex: 1, minHeight: 57, paddingTop: 5 },
  indicator: {
    borderRadius: 20,
    width: 54,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  hero: { width: "100%", aspectRatio: 1, borderRadius: 16 },
  thumb: { width: 88, height: 76, borderRadius: 10 },
  split: { flexDirection: "row", alignItems: "center", gap: 12 },
  copy: { flex: 1, gap: 5 },
});
