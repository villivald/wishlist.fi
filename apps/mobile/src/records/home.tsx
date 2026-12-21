import { resolveLocale } from "@/i18n/config";
import { Image } from "expo-image";
import { StatusBar } from "expo-status-bar";
import { useState, type ReactNode } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { homeExamples } from "@/components/home/home-examples";
import { DiscoveryPicks } from "./discovery";
import type { Reader } from "./artwork";
import { useRecords } from "./use-records";
import { HowItWorks } from "../how-it-works";
import {
  art,
  Button,
  Label,
  logos,
  palettes,
  styles,
  useControls,
} from "../prototype/ui";
import type { Navigation } from "./navigation";

type HomeProps = { nav: Navigation } & (
  | {
      audience: "visitor" | "unverified";
      controller: Reader;
      register: () => void;
      signOut: () => void;
    }
  | {
      audience: "verified";
      accountAvatar: ReactNode;
      controller: Reader;
      createList: () => void;
    }
  | { audience: "owner" }
);

const illustrations = {
  "/illustrations/archive/peto-books.webp": art.book,
  "/illustrations/archive/causey-cup-and-saucer.webp": art.coffee,
  "/illustrations/archive/wirt-tulips.webp": art.tulips,
};

function Examples() {
  const { t } = useControls();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 280;
  return (
    <>
      <Label kind="note">{t("An example wishlist")}</Label>
      <Label kind="title">{t("Wishes for a day off")}</Label>
      {homeExamples.map((item) => (
        <View key={item.title} style={stacked ? { gap: 8 } : styles.split}>
          <Image
            accessible={false}
            source={illustrations[item.image]}
            style={stacked ? styles.hero : styles.thumb}
          />
          <View style={stacked ? { gap: 4 } : styles.copy}>
            <Label kind="bold">{t(item.title)}</Label>
            <Label>{t(item.note)}</Label>
          </View>
        </View>
      ))}
    </>
  );
}

const picksTarget = { kind: "picks" } as const;
function HomePicks({
  controller,
  nav,
  openLists,
}: {
  controller: Reader;
  nav: Navigation;
  openLists: () => void;
}) {
  const { t } = useControls();
  const { result } = useRecords(
    controller,
    picksTarget,
    resolveLocale(t.locale),
  );
  if (
    typeof result !== "object" ||
    result.kind !== "picks" ||
    !result.items.length
  )
    return null;
  return (
    <>
      <DiscoveryPicks items={result.items} nav={nav} controller={controller} />
      <Button
        label={t.locale === "fi" ? "Kaikki listat" : "All lists"}
        onPress={openLists}
      />
    </>
  );
}
export function Home(props: HomeProps) {
  const { nav, audience } = props;
  const [offset] = useState(() => ({
    x: 0,
    y: nav.offsets.get(nav.current) ?? 0,
  }));
  const { c, t } = useControls();
  const fi = t.locale === "fi";
  const { width, fontScale } = useWindowDimensions();
  const dark = c.paper === palettes.dark.paper;
  function openLists() {
    if (audience === "verified") {
      nav.select("browse", true);
      nav.search({ kind: "browse", view: "lists", page: 1 });
    } else nav.open({ kind: "browse", view: "lists", page: 1 });
  }
  const personal = audience === "verified" || audience === "owner";
  return (
    <SafeAreaView
      edges={personal ? ["top", "left", "right"] : undefined}
      style={{ flex: 1, backgroundColor: c.paper }}
    >
      <StatusBar style={dark ? "light" : "dark"} />
      <View style={styles.header}>
        {nav.back ? (
          <Button
            navigation
            compact
            kind="plain"
            icon="chevron.left"
            label={fi ? "Takaisin" : "Back"}
            onPress={nav.back}
          />
        ) : (
          <Image
            accessible
            accessibilityLabel="Wishlist"
            source={dark ? logos.dark : logos.light}
            contentFit="contain"
            style={{ width: 121, height: 24 }}
          />
        )}
        {!personal && (
          <Button
            navigation
            compact
            kind="plain"
            icon="globe"
            iconOnly
            label={fi ? "Kieli ja ulkoasu" : "Language and appearance"}
            onPress={() => nav.settings("preferences")}
          />
        )}
        {!personal && (
          <Button
            navigation
            compact
            label={audience === "unverified" ? t("Sign out") : t("Sign in")}
            onPress={audience === "unverified" ? props.signOut : nav.account}
          />
        )}
        {audience === "verified" && (
          <Button
            navigation
            compact
            label={t("Account")}
            leading={props.accountAvatar}
            onPress={nav.account}
          />
        )}
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        contentOffset={offset}
        scrollEventThrottle={100}
        onScroll={(event) =>
          nav.offsets.set(
            nav.current,
            Math.max(0, event.nativeEvent.contentOffset.y),
          )
        }
      >
        <Label kind="heading">
          {fi ? "Oma paikka toiveillesi." : "A little space for your wishes."}
        </Label>
        <Image
          source={art.citrus}
          style={[styles.hero, { aspectRatio: 2 }]}
          accessible={false}
        />
        <Label>
          {fi && width / fontScale < 180
            ? "Kerää toiveesi yhteen ja jaa lista läheistesi kanssa. Voit toivoa tavaroita tai yhteistä tekemistä."
            : t(
                "Keep your wishes in one place and share them with your people. There’s room for things you love and plans to make together.",
              )}
        </Label>
        {personal ? (
          <Button
            kind="primary"
            testID="home-lists"
            label={t("My lists")}
            onPress={() => nav.select("mine", true)}
          />
        ) : (
          <Button
            kind="primary"
            label={
              audience === "unverified"
                ? t("Verify email")
                : t("Create a free account")
            }
            onPress={audience === "unverified" ? nav.account : props.register}
          />
        )}
        {audience === "verified" && (
          <Button
            icon="plus"
            label={t("Create list")}
            onPress={props.createList}
          />
        )}
        {audience !== "owner" && (
          <Button label={t("Browse wishlists")} onPress={openLists} />
        )}
        {audience === "verified" && (
          <>
            <Button
              kind="row"
              icon="heart"
              testID="home-favorites"
              label={t("Favorites")}
              onPress={() => nav.select("favorites", true)}
            />
            <Button
              kind="row"
              icon="gift"
              label={t("My reservations")}
              onPress={() => nav.select("reservations", true)}
            />
          </>
        )}
        <HowItWorks />
        {audience !== "owner" && (
          <HomePicks
            controller={props.controller}
            nav={nav}
            openLists={openLists}
          />
        )}
        {audience !== "owner" && <Examples />}
        {!personal && (
          <Label kind="note">
            {fi
              ? "Kehitysversio · Vain testitileille"
              : "Development · Test accounts only"}
          </Label>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
