import {
  archivePrint,
  wishTone,
  wishTones,
} from "@/components/cards/wish-tones";
import { ListCounts } from "./records/list-counts";
import type { HoldPhase } from "./records/card-hold";
import { wishTotals, type Counts } from "./records/list-summary";
import { Image } from "expo-image";
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useState,
  type ReactNode,
} from "react";
import {
  Pressable,
  Text,
  View,
  useWindowDimensions,
  type PressableProps,
} from "react-native";
import {
  art,
  Avatar,
  Icon,
  Label,
  styles,
  useControls,
  useTrigger,
} from "./prototype/ui";
import { useCardDisplay } from "./tab-transition";
import { usePages } from "./use-horizontal";
import { spokenWishInfo } from "./prototype/library";

export function PremiumBadge() {
  const { c } = useControls();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        maxWidth: "100%",
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        backgroundColor: c.tones[0],
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 10,
      }}
    >
      <Icon name="sparkles" size={15} />
      <Text style={[styles.text, styles.bold, { color: c.ink, fontSize: 14 }]}>
        Premium
      </Text>
    </View>
  );
}

export function holdProps(
  quickActions: ((phase: HoldPhase) => void) | undefined,
  fi: boolean,
): PressableProps {
  if (!quickActions) return {};
  return {
    onPressIn: () => quickActions("start"),
    onPressOut: () => quickActions("release"),
    onLongPress: () => quickActions("open"),
    accessibilityHint: fi
      ? "Avaa pikatoiminnot painamalla pitkään"
      : "Hold for quick actions",
    accessibilityActions: [
      { name: "actions", label: fi ? "Pikatoiminnot" : "Quick actions" },
    ],
    onAccessibilityAction: (event) => {
      if (event.nativeEvent.actionName === "actions") quickActions("open");
    },
  };
}

export function Card({
  name,
  id,
  media,
  info,
  byline,
  status,
  source,
  onPress,
  quickActions,
  tile = false,
  tone = 0,
  person = false,
  premium = false,
  list,
  hidden,
  fulfilled,
  inline = false,
}: {
  name: string;
  id?: string;
  media?: ReactNode;
  info: string;
  byline?: string;
  status?: string;
  source?: number | { uri?: string };
  onPress: () => void;
  quickActions?: (phase: HoldPhase) => void;
  tile?: boolean;
  tone?: number;
  person?: boolean;
  premium?: boolean;
  list?: Counts;
  hidden?: boolean;
  fulfilled?: boolean;
  inline?: boolean;
}) {
  const { c, t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { width, fontScale } = useWindowDimensions();
  const testID = id ? `record-${id}` : undefined;
  const trigger = useTrigger(testID ?? name, onPress);
  const swipeable = !!usePages()?.approach;
  const fallback = !media && !source && !person;
  const displayed = useCardDisplay(media == null && (!!source || fallback));
  const cardTone =
    id && !person && !list ? wishTones.indexOf(wishTone(id)) : tone;
  const wide = tile || width / fontScale < 290;
  const twoColumns = tile && width / fontScale >= 335;
  const note = !!info && (
    <Label kind="note">{info.replace(/★ ([1-5])\/5/g, "★\u00a0$1/5")}</Label>
  );
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLanguage={t.locale}
      accessibilityLabel={[
        name,
        byline,
        spokenWishInfo(info, tr),
        hidden && t("Hidden"),
        fulfilled && t("Fulfilled"),
        status,
        list && wishTotals(list, t.locale === "fi" ? "fi" : "en"),
        premium && "Premium",
      ]
        .filter(Boolean)
        .join(", ")}
      {...trigger}
      {...holdProps(quickActions, t.locale === "fi")}
      style={({ pressed }) => [
        styles.panel,
        !wide && styles.split,
        {
          padding: 11,
          // A hold can turn into a swipe. Keep the photo and text opaque.
          opacity: pressed && !swipeable && !quickActions ? 0.65 : 1,
          backgroundColor: tile ? c.tones[cardTone % 3] : c.surface,
          borderColor:
            pressed && (swipeable || quickActions) ? c.edge : c.border,
        },
        inline && {
          borderWidth: 0,
          padding: 0,
          backgroundColor: pressed && quickActions ? c.tray : "transparent",
        },
        person && { width: "100%" },
        tile && { width: twoColumns ? "48%" : "100%" },
      ]}
    >
      {media ??
        (source ? (
          <Image
            source={source}
            onDisplay={displayed}
            onError={displayed}
            accessible={false}
            style={wide ? styles.hero : styles.thumb}
          />
        ) : person ? (
          <Avatar name={name.replace(/^@/, "")} tone={tone} />
        ) : (
          <View
            style={[
              wide ? styles.hero : styles.thumb,
              {
                backgroundColor: c.surface,
                overflow: "hidden",
                alignItems: "center",
                justifyContent: "center",
              },
            ]}
          >
            <Image
              accessible={false}
              onDisplay={displayed}
              onError={displayed}
              source={art[archivePrint("wish", name)]}
              style={{
                position: "absolute",
                width: "100%",
                height: "100%",
                opacity: 0.65,
              }}
            />
            <View
              style={{
                borderRadius: 32,
                backgroundColor: c.surface,
                padding: wide ? 12 : 8,
              }}
            >
              <Icon name="gift" size={wide ? 26 : 20} />
            </View>
          </View>
        ))}
      <View style={tile ? undefined : wide ? { gap: 6 } : styles.copy}>
        <CardLine tile={tile} slot="name">
          <Label kind="title">{name}</Label>
        </CardLine>
        <CardLine tile={tile} slot="owner">
          {byline && <Label kind="note">{byline}</Label>}
        </CardLine>
        <CardLine tile={tile} slot="facts">
          {tile && list ? <ListCounts list={list} /> : note}
        </CardLine>
        {!tile && list && <ListCounts list={list} />}
        {(hidden || fulfilled || status) && (
          <View style={{ gap: 6, marginTop: tile ? 8 : 0 }}>
            {hidden && <StatusBadge label={t("Hidden")} kind="hidden" />}
            {fulfilled && (
              <StatusBadge label={t("Fulfilled")} kind="fulfilled" />
            )}
            {status && <StatusBadge label={status} kind="reserved" />}
          </View>
        )}
        {premium && <PremiumBadge />}
      </View>
      {!wide && <Icon name="chevron.right" color={c.muted} size={14} />}
    </Pressable>
  );
}
type Slot = "name" | "owner" | "facts";
type Heights = Partial<Record<Slot, number>>;
const PairContext = createContext<{
  other: Heights;
  measure: (slot: Slot, height: number) => void;
} | null>(null);

// Measure natural text inside the aligned wrapper. Measuring the wrapper
// itself would stop rows shrinking when text or orientation changes.
function CardLine({
  slot,
  tile,
  children,
}: {
  slot: Slot;
  tile: boolean;
  children: ReactNode;
}) {
  const pair = useContext(PairContext);
  if (!tile) return children;
  return (
    <View style={{ minHeight: pair?.other[slot] }}>
      <View
        collapsable={false}
        onLayout={
          pair
            ? (e) => pair.measure(slot, e.nativeEvent.layout.height)
            : undefined
        }
        style={{ paddingTop: children && slot !== "name" ? 6 : 0 }}
      >
        {children}
      </View>
    </View>
  );
}

function TilePair({ items }: { items: ReactNode[] }) {
  const [sizes, setSizes] = useState<Heights[]>([{}, {}]);
  if (items.length === 1) return items[0];
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      {items.map((item, index) => (
        <PairContext.Provider
          key={index}
          value={{
            other: sizes[1 - index],
            measure: (slot, height) => {
              setSizes((prev) =>
                prev[index][slot] === height
                  ? prev
                  : prev.map((size, i) =>
                      i === index ? { ...size, [slot]: height } : size,
                    ),
              );
            },
          }}
        >
          {item}
        </PairContext.Provider>
      ))}
    </View>
  );
}

export function Grid({
  children,
  tiles = false,
}: {
  children: ReactNode;
  tiles?: boolean;
}) {
  const { width, fontScale } = useWindowDimensions();
  if (tiles && width / fontScale >= 335) {
    const items = Children.toArray(children);
    return (
      <View style={{ gap: 12 }}>
        {Array.from({ length: Math.ceil(items.length / 2) }, (_, i) => {
          const pair = items.slice(i * 2, i * 2 + 2);
          const key = pair.map((item) => (isValidElement(item) ? item.key : i));
          return <TilePair key={JSON.stringify(key)} items={pair} />;
        })}
      </View>
    );
  }
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "space-between",
        rowGap: 12,
      }}
    >
      {children}
    </View>
  );
}

export function StatusBadge({
  label,
  kind,
}: {
  label: string;
  kind: "hidden" | "reserved" | "fulfilled";
}) {
  const { c } = useControls();
  const hidden = kind === "hidden";
  const { color, backgroundColor } =
    kind === "fulfilled" ? { color: c.paper, backgroundColor: c.ink } : c[kind];
  return (
    <View
      style={{
        maxWidth: "100%",
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingVertical: 4,
        paddingHorizontal: 7,
        borderRadius: 9,
        backgroundColor,
      }}
    >
      <Icon
        name={
          hidden
            ? "eye.slash"
            : kind === "reserved"
              ? "bookmark.fill"
              : "checkmark.circle"
        }
        color={color}
        size={15}
      />
      <Text
        style={[
          styles.text,
          styles.bold,
          { flexShrink: 1, fontSize: 14, color },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}
