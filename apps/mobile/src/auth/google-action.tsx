import { Image } from "expo-image";
import { Pressable, Text, useColorScheme } from "react-native";
import { styles } from "../prototype/ui";

export function GoogleAction({
  label,
  disabled,
  submit,
}: {
  label: string;
  disabled: boolean;
  submit: () => void;
}) {
  const theme = useColorScheme() === "dark" ? "dark" : "light";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={submit}
      style={({ pressed }) => [
        styles.button,
        {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          backgroundColor: theme === "dark" ? "#131314" : "#fff",
          borderColor: theme === "dark" ? "#8e918f" : "#747775",
          opacity: disabled || pressed ? 0.65 : 1,
        },
      ]}
    >
      <Image
        source={require("../../../../public/google-g.png")}
        style={{ height: 20, width: 20 }}
        accessible={false}
      />
      <Text
        style={{
          fontWeight: "500",
          fontSize: 16,
          flexShrink: 1,
          color: theme === "dark" ? "#e3e3e3" : "#1f1f1f",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
