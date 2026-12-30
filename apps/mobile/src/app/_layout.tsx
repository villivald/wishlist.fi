import { useFonts } from "expo-font";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Slot } from "expo-router";

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Fraunces: require("../../../../src/assets/fonts/Fraunces-Variable.ttf"),
    Manrope: require("../../../../src/assets/fonts/Manrope-Variable.ttf"),
  });

  if (error) throw error;
  if (!loaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Slot />
    </GestureHandlerRootView>
  );
}
