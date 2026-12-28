import {
  listThemeGroups,
  listThemes,
  type ListThemeId,
} from "@/features/premium/themes";
import { covers } from "./prototype/themes";
import { Image } from "expo-image";
import { Pressable, View, useWindowDimensions } from "react-native";
import { Row, Icon, Label, useControls } from "./prototype/ui";
export function ThemeBanner({ theme }: { theme: ListThemeId }) {
  return theme === "classic" ? null : (
    <Image
      source={covers[theme]}
      accessible={false}
      style={{ width: "100%", height: 72, borderRadius: 13 }}
    />
  );
}
export function ThemeChoices({
  value,
  choose,
  allowed,
}: {
  value: ListThemeId;
  allowed?: ListThemeId;
  choose: (id: ListThemeId) => void;
}) {
  const { c, t } = useControls();
  const { fontScale, width } = useWindowDimensions();
  return (
    <>
      {listThemeGroups.map((group) => (
        <View key={group.name} style={{ gap: 6 }}>
          <Label kind="bold">{t(group.name)}</Label>
          <Row>
            {group.themes.map((id) => {
              const disabled =
                allowed !== undefined && id !== "classic" && id !== allowed;
              const label = t(listThemes[id].name);
              const selected = value === id;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  disabled={disabled}
                  accessibilityState={{ selected, disabled }}
                  accessibilityLabel={label}
                  onPress={() => choose(id)}
                  style={{
                    opacity: disabled ? 0.55 : 1,
                    width: width / fontScale < 340 ? "100%" : "47%",
                    gap: 5,
                    padding: 5,
                    borderRadius: 14,
                    borderWidth: 2,
                    borderColor: selected ? c.ink : "transparent",
                  }}
                >
                  {id === "classic" ? (
                    <View
                      style={{
                        aspectRatio: 1.75,
                        backgroundColor: c.surface,
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: 10,
                      }}
                    >
                      <Label kind="heading">W</Label>
                    </View>
                  ) : (
                    <Image
                      source={covers[id]}
                      style={{
                        width: "100%",
                        aspectRatio: 1.75,
                        borderRadius: 10,
                      }}
                    />
                  )}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    {selected && <Icon name="checkmark.circle.fill" />}
                    <View style={{ flexShrink: 1 }}>
                      <Label kind={selected ? "bold" : "note"}>{label}</Label>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </Row>
        </View>
      ))}
      <View style={{ gap: 6 }}>
        <Label kind="bold">{t("Wishlist preview")}</Label>
        <ThemeBanner theme={value} />
        <Label kind="title">{t(listThemes[value].example)}</Label>
        <Label kind="note">{t(listThemes[value].description)}</Label>
      </View>
    </>
  );
}
