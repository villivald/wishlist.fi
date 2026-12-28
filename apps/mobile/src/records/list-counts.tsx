import { View } from "react-native";
import { Icon, Label, useControls } from "../prototype/ui";
import { countParts, wishTotals, type Counts } from "./list-summary";

export function ListCounts({
  list,
  showStatus = true,
}: {
  list: Counts;
  showStatus?: boolean;
}) {
  const { t } = useControls();
  const locale = t.locale === "fi" ? "fi" : "en";
  const totals = wishTotals(list, locale, showStatus);
  if (!totals) return null;
  return (
    <View
      accessible
      accessibilityLabel={totals}
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        columnGap: 14,
        rowGap: 4,
      }}
    >
      {countParts(list, locale, showStatus).map(({ text, icon }) => (
        <View
          key={text}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            maxWidth: "100%",
          }}
        >
          <Icon name={icon} size={15} />
          <View style={{ flexShrink: 1 }}>
            <Label kind="note">{text}</Label>
          </View>
        </View>
      ))}
    </View>
  );
}
