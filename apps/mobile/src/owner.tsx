import { registerRootComponent } from "expo";
import { useFonts } from "expo-font";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ConnectedApp } from "./auth/connected-app";
import { liveWebsite, testWebsite } from "./records/links";

// Separate native entry points. Neither a URL nor a runtime setting can
// change the server. No router, prototype or incoming links in this build.
export function registerOwner({
  origin,
  testID,
}:
  | { origin: typeof liveWebsite; testID: "owner-read-device" }
  | { origin: typeof testWebsite; testID: "owner-read-simulator" }) {
  function WishlistOwner() {
    const [loaded, error] = useFonts({
      Fraunces: require("../../../src/assets/fonts/Fraunces-Variable.ttf"),
      Manrope: require("../../../src/assets/fonts/Manrope-Variable.ttf"),
    });
    if (error) throw error;
    if (!loaded) return null;
    return (
      <SafeAreaProvider testID={testID}>
        <ConnectedApp origin={origin} ownerRead />
      </SafeAreaProvider>
    );
  }
  registerRootComponent(WishlistOwner);
}
