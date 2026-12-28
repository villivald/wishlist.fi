import {
  archivePrint,
  wishTone,
  wishTones,
} from "@/components/cards/wish-tones";
import { ListCounts } from "./records/list-counts";
import { wishTotals, type Counts } from "./records/list-summary";
import { Image } from "expo-image";
import type { ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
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

export function Card({
  name,
  id,
  media,
  info,
  status,
  source,
  onPress,
  copy,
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
  status?: string;
  source?: number | { uri?: string };
  onPress: () => void;
  copy?: () => void;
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
  const fallback = !media && !source && !person;
  const displayed = useCardDisplay(media == null && (!!source || fallback));
  const cardTone =
    id && !person && !list ? wishTones.indexOf(wishTone(id)) : tone;
  const wide = tile || width / fontScale < 290;
  const twoColumns = tile && width / fontScale >= 335;
  const note = !!info && <Label kind="note">{info}</Label>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLanguage={t.locale}
      accessibilityLabel={[
        name,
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
      onLongPress={copy}
      accessibilityActions={
        copy
          ? [{ name: "copy", label: tr("Copy wish", "Kopioi toive") }]
          : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "copy") copy?.();
      }}
      style={({ pressed }) => [
        styles.panel,
        !wide && styles.split,
        {
          padding: 11,
          opacity: pressed ? 0.65 : 1,
          backgroundColor: tile ? c.tones[cardTone % 3] : c.surface,
          borderColor: c.border,
        },
        inline && {
          borderWidth: 0,
          padding: 0,
          backgroundColor: "transparent",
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
      <View style={wide ? { gap: 6, flexGrow: 1 } : styles.copy}>
        <Label kind="title">{name}</Label>
        {hidden || fulfilled || status ? (
          <View style={{ marginTop: tile ? "auto" : 0, gap: 6 }}>
            {note}
            {hidden && <StatusBadge label={t("Hidden")} kind="hidden" />}
            {fulfilled && (
              <StatusBadge label={t("Fulfilled")} kind="fulfilled" />
            )}
            {status && <StatusBadge label={status} kind="reserved" />}
          </View>
        ) : (
          note
        )}
        {list && <ListCounts list={list} />}
        {premium && <PremiumBadge />}
      </View>
      {!wide && <Icon name="chevron.right" color={c.muted} size={14} />}
    </Pressable>
  );
}
export function Grid({ children }: { children: ReactNode }) {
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
