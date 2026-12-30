import { registerRootComponent } from "expo";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useFonts } from "expo-font";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ConnectedApp } from "./auth/connected-app";
import { liveWebsite, testWebsite } from "./records/links";

// Separate native entry points. Neither a URL nor a runtime setting can
// change the server. No router, prototype or incoming links in this build.
export function registerOwner({
  origin,
  mode,
  testID,
}:
  | { origin: typeof liveWebsite; mode: "read"; testID: "owner-read-device" }
  | { origin: typeof liveWebsite; mode: "daily"; testID: "owner-daily-device" }
  | {
      origin: typeof liveWebsite;
      mode: "create";
      testID: "owner-create-device";
    }
  | { origin: typeof testWebsite; mode: "read"; testID: "owner-read-simulator" }
  | {
      origin: typeof testWebsite;
      mode: "daily";
      testID: "owner-daily-simulator";
    }
  | {
      origin: typeof testWebsite;
      mode: "create";
      testID: "owner-create-simulator";
    }) {
  function WishlistOwner() {
    const [loaded, error] = useFonts({
      Fraunces: require("../../../src/assets/fonts/Fraunces-Variable.ttf"),
      Manrope: require("../../../src/assets/fonts/Manrope-Variable.ttf"),
    });
    if (error) throw error;
    if (!loaded) return null;
    return (
      <SafeAreaProvider testID={testID}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <ConnectedApp origin={origin} ownerMode={mode} />
        </GestureHandlerRootView>
      </SafeAreaProvider>
    );
  }
  registerRootComponent(WishlistOwner);
}
