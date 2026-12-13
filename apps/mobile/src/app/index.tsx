import { Image } from "expo-image";
import { useLocales } from "expo-localization";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { homeExamples } from "@/components/home/home-examples";
import { type Locale, resolveLocale } from "@/i18n/config";
import english from "@/i18n/messages/en.json";
import finnish from "@/i18n/messages/fi.json";

// Metro resolves bundled artwork at build time. The web fixture uses URL paths.
const artwork = {
  "/illustrations/archive/peto-books.webp": require("../../../../public/illustrations/archive/peto-books.webp"),
  "/illustrations/archive/causey-cup-and-saucer.webp": require("../../../../public/illustrations/archive/causey-cup-and-saucer.webp"),
  "/illustrations/archive/wirt-tulips.webp": require("../../../../public/illustrations/archive/wirt-tulips.webp"),
};

const palettes = {
  light: {
    paper: "#faf8f0",
    ink: "#292731",
    cards: ["#f4edca", "#ede5f2", "#e5eddf"],
  },
  dark: {
    paper: "#202321",
    ink: "#faf8f0",
    cards: ["#373629", "#322e3c", "#2c382e"],
  },
};

export default function ExampleWishlist() {
  const [deviceLocale] = useLocales();
  const [selection, setSelection] = useState<Locale>();
  const locale = selection ?? resolveLocale(deviceLocale?.languageCode);
  const messages = locale === "fi" ? finnish : english;
  const colors = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const { width, fontScale } = useWindowDimensions();
  const stackCards = width / fontScale < 340;
  // Let the heading grow more gradually than body text for long Finnish words.
  const headingSize = Math.min(36, 20 + 16 / fontScale);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.toolbar}>
          <View style={styles.brand}>
            <Image
              accessible
              accessibilityLabel="Wishlist"
              source={require("../../../../public/email-brand.png")}
              style={{ width: 140, height: 26 }}
              contentFit="contain"
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={locale === "fi" ? "English" : "Suomi"}
            onPress={() => setSelection(locale === "fi" ? "en" : "fi")}
            style={({ pressed }) => [
              styles.language,
              { opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Text style={[styles.body, { color: colors.ink }]}>
              {locale === "fi" ? "English" : "Suomi"}
            </Text>
          </Pressable>
        </View>
        <Text
          accessibilityRole="header"
          accessibilityLanguage={locale}
          style={[styles.heading, { color: colors.ink, fontSize: headingSize }]}
        >
          {messages["Wishes for a day off"]}
        </Text>
        {homeExamples.map((wish, index) => (
          <View
            key={wish.title}
            accessible
            accessibilityLanguage={locale}
            style={[
              styles.card,
              {
                backgroundColor: colors.cards[index % colors.cards.length],
                flexDirection: stackCards ? "column" : "row",
              },
            ]}
          >
            <Image
              accessible={false}
              source={artwork[wish.image]}
              style={[styles.artwork, { width: stackCards ? "100%" : "36%" }]}
            />
            <View style={styles.copy}>
              <Text style={[styles.title, { color: colors.ink }]}>
                {messages[wish.title]}
              </Text>
              <Text style={[styles.body, { color: colors.ink }]}>
                {messages[wish.note]}
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: {
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    padding: 18,
    gap: 14,
  },
  toolbar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brand: { padding: 6, backgroundColor: palettes.light.paper, borderRadius: 8 },
  language: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: "center",
    padding: 6,
  },
  heading: { fontFamily: "Fraunces", marginVertical: 10 },
  card: { padding: 12, borderRadius: 14, gap: 14, alignItems: "center" },
  artwork: { aspectRatio: 1, borderRadius: 8 },
  copy: { flexShrink: 1, gap: 6 },
  title: { fontFamily: "Fraunces", fontSize: 22 },
  body: { fontFamily: "Manrope", fontSize: 16 },
});
