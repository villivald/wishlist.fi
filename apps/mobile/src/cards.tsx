import { Image } from "expo-image";
import type { ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import {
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
}) {
  const { c, t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { width, fontScale } = useWindowDimensions();
  const testID = id ? `record-${id}` : undefined;
  const trigger = useTrigger(testID ?? name, onPress);
  const displayed = useCardDisplay(media == null && !!source);
  const wide = tile || width / fontScale < 290;
  const twoColumns = tile && width / fontScale >= 335;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLanguage={t.locale}
      accessibilityLabel={[
        name,
        spokenWishInfo(info, tr),
        status,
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
          backgroundColor: tile ? c.tones[tone % 3] : c.surface,
          borderColor: c.border,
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
        ) : twoColumns ? (
          <View
            style={[
              styles.hero,
              {
                backgroundColor: c.surface,
                alignItems: "center",
                justifyContent: "center",
              },
            ]}
          >
            <Icon name="gift" size={44} color={c.muted} />
          </View>
        ) : (
          <Icon name="gift" size={32} />
        ))}
      <View style={wide ? { gap: 6 } : styles.copy}>
        <Label kind="title">{name}</Label>
        {!!info && <Label kind="note">{info}</Label>}
        {premium && <PremiumBadge />}
        {status && (
          <View
            style={{
              alignSelf: "flex-start",
              borderRadius: 10,
              paddingHorizontal: 7,
              paddingVertical: 4,
              backgroundColor: c.surface,
            }}
          >
            <Label kind="note">{status}</Label>
          </View>
        )}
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
