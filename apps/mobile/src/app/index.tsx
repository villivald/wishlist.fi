import { useLocalSearchParams } from "expo-router";
import { lazy, Suspense } from "react";
import { ActivityIndicator } from "react-native";
import { Prototype } from "../prototype/demo";

// Earlier prototype builds have neither SecureStore nor WebView.
const ConnectedApp = lazy(async () => ({
  default: (await import("../auth/connected-app")).ConnectedApp,
}));

export default function WishlistDemo() {
  const { demo, lang, appearance } = useLocalSearchParams<{
    demo?: string;
    lang?: string;
    appearance?: string;
  }>();
  const origin = process.env.EXPO_PUBLIC_API_ORIGIN;
  if (origin)
    return (
      <Suspense fallback={<ActivityIndicator />}>
        <ConnectedApp origin={origin} />
      </Suspense>
    );
  return <Prototype demo={demo} lang={lang} appearance={appearance} />;
}
