import { useColorScheme, View } from "react-native";

export function AppleAction({
  apple,
  disabled,
  submit,
}: {
  apple: typeof import("expo-apple-authentication");
  disabled: boolean;
  submit: () => void;
}) {
  const dark = useColorScheme() === "dark";
  return (
    <View
      pointerEvents={disabled ? "none" : "auto"}
      accessibilityState={{ disabled: !!disabled }}
      style={{ opacity: disabled ? 0.55 : 1 }}
    >
      <apple.AppleAuthenticationButton
        buttonType={apple.AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={
          dark
            ? apple.AppleAuthenticationButtonStyle.WHITE
            : apple.AppleAuthenticationButtonStyle.BLACK
        }
        cornerRadius={12}
        style={{ width: "100%", height: 52 }}
        onPress={submit}
      />
    </View>
  );
}
