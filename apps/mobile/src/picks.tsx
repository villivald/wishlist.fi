import { holdProps } from "./cards";
import type { HoldPhase } from "./records/card-hold";
import type { ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { Label, styles, useControls, useTrigger } from "./prototype/ui";
import { usePages } from "./use-horizontal";

type PickItem = {
  id: string;
  name: string;
  intro?: string | null;
  media: ReactNode;
  onPress: () => void;
  quickActions?: (phase: HoldPhase) => void;
};
function PickButton({
  pick,
  index,
  row,
  compact,
}: {
  pick: PickItem;
  index: number;
  row: boolean;
  compact: boolean;
}) {
  const { c, t } = useControls();
  const trigger = useTrigger(`pick-${pick.id}`, pick.onPress);
  const swipeable = !!usePages()?.approach;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        compact || !pick.intro ? pick.name : `${pick.name}, ${pick.intro}`
      }
      testID={`pick-${pick.id}`}
      {...trigger}
      {...holdProps(pick.quickActions, t.locale === "fi")}
      style={({ pressed }) => [
        styles.split,
        {
          padding: compact ? 6 : 10,
          gap: 7,
          borderRadius: 13,
          minHeight: 44,
          backgroundColor: c.tones[index % 3],
          opacity: pressed && !swipeable ? 0.65 : 1,
        },
        pressed && swipeable && { outlineColor: c.edge, outlineWidth: 1 },
        row && { flex: 1, flexDirection: "column", alignItems: "center" },
      ]}
    >
      {pick.media}
      <View style={row ? { maxWidth: "100%" } : styles.copy}>
        <Label kind={compact ? "bold" : "title"}>{pick.name}</Label>
        {!compact && !!pick.intro && <Label kind="note">{pick.intro}</Label>}
      </View>
    </Pressable>
  );
}
export const picksFit = (width: number, count: number) =>
  width >= 355 && count <= 3;

export function PickRows({
  compact = false,
  picks,
}: {
  compact?: boolean;
  picks: PickItem[];
}) {
  const { t } = useControls();
  const { width, fontScale } = useWindowDimensions();
  const row = compact && picksFit(width / fontScale, picks.length);
  if (!picks.length) return null;
  return (
    <View style={{ gap: 8 }}>
      <Label kind={compact ? "bold" : "title"}>
        {t.locale === "fi" ? "Wishlistin valinnat" : "Picked by Wishlist"}
      </Label>
      <View style={{ flexDirection: row ? "row" : "column", gap: 8 }}>
        {picks.map((pick, i) => (
          <PickButton
            key={pick.id}
            pick={pick}
            index={i}
            compact={compact}
            row={row}
          />
        ))}
      </View>
    </View>
  );
}
