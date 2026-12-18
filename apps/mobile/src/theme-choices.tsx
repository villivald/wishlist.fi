import {
  listThemeIds,
  listThemes,
  type ListThemeId,
} from "@/features/premium/themes";
import { covers } from "./prototype/themes";
import { Image } from "expo-image";
import { Pressable, View } from "react-native";
import { Row, Icon, Label, useControls } from "./prototype/ui";
export function ThemeChoices({
  value,
  choose,
}: {
  value: ListThemeId;
  choose: (id: ListThemeId) => void;
}) {
  const { c, t } = useControls();
  return (
    <Row>
      {listThemeIds.map((id) => {
        const label = t(listThemes[id].name);
        const selected = value === id;
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={label}
            onPress={() => choose(id)}
            style={{
              width: "47%",
              gap: 5,
              padding: 5,
              borderRadius: 14,
              borderWidth: 2,
              borderColor: selected ? c.ink : "transparent",
            }}
          >
            <Image
              source={covers[id]}
              style={{ width: "100%", aspectRatio: 1.75, borderRadius: 10 }}
            />
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              {selected && <Icon name="checkmark.circle.fill" />}
              <Label kind={selected ? "bold" : "note"}>{label}</Label>
            </View>
          </Pressable>
        );
      })}
    </Row>
  );
}
