import { CopyWish } from "./copy-wish";
import { useLocales } from "expo-localization";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Modal,
  ScrollView,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { resolveLocale, type Locale } from "@/i18n/config";
import english from "@/i18n/messages/en.json";
import finnish from "@/i18n/messages/fi.json";
import { createTranslator } from "@/i18n/translator";
import { Collections } from "./collections";
import { Discover } from "./discover";
import { ListTools } from "./list-tools";
import { Profile } from "./profile";
import { InvitationFlow } from "./invitation";
import {
  tabs,
  navigate,
  screenKey,
  selectTab,
  start,
  type Scenario,
} from "./model";
import { Navigation } from "./navigation";
import { PlanFlow } from "./plan";
import { Identity, Reservation } from "./reservation";
import {
  Button,
  Choices,
  Context,
  Label,
  Row,
  palettes,
  styles,
  useDemo,
  type Demo,
} from "./ui";

const scenarios = [
  ["start", "My lists", "Omat listat"],
  ["add", "Add from a shop", "Lisää kaupasta"],
  ["lost", "Save interrupted", "Tallennus keskeytyy"],
  ["noPhoto", "No shop photo", "Kuvaa ei löydy"],
  ["reserve", "Open a public wish", "Avaa julkinen toive"],
  ["race", "Someone else reserves first", "Toinen ehtii varata ensin"],
  ["guest", "Read-only guest link", "Vain luku -vieraslinkki"],
  ["invite", "Invite and join", "Kutsu ja liity"],
  ["revoke", "Revoked during acceptance", "Kutsu perutaan kesken liittymisen"],
  ["free", "Free account", "Ilmainen tili"],
  ["paddle", "Paddle · Renewal off", "Paddle · Uusiminen pois"],
  ["promo", "Promotional access", "Etujakso"],
  ["apple", "Apple · Active", "Apple · Voimassa"],
  [
    "pending",
    "Apple · Waiting for confirmation",
    "Apple · Odottaa vahvistusta",
  ],
  ["other", "Restore on the wrong account", "Palautus väärällä tilillä"],
  ["welcome", "Signed-out Home", "Etusivu ilman kirjautumista"],
] as const satisfies readonly (readonly [Scenario, string, string])[];
type Theme = "system" | "light" | "dark";

function useAccessibilityPreferences() {
  const [bold, setBold] = useState(false);
  const [contrast, setContrast] = useState(false);
  const [opaque, setOpaque] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setOpaque);
    void AccessibilityInfo.isBoldTextEnabled().then(setBold);
    void AccessibilityInfo.isDarkerSystemColorsEnabled().then(setContrast);
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const subscriptions = [
      AccessibilityInfo.addEventListener(
        "reduceTransparencyChanged",
        setOpaque,
      ),
      AccessibilityInfo.addEventListener("boldTextChanged", setBold),
      AccessibilityInfo.addEventListener(
        "darkerSystemColorsChanged",
        setContrast,
      ),
      AccessibilityInfo.addEventListener(
        "reduceMotionChanged",
        setReduceMotion,
      ),
    ];
    return () => subscriptions.forEach((item) => item.remove());
  }, []);
  return { bold, contrast, reduceMotion, opaque };
}

function Menu({
  close,
  reset,
  theme,
  setTheme,
  setLocale,
}: {
  close: () => void;
  reset: (id: Scenario) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  setLocale: (locale: Locale) => void;
}) {
  const { c, t, tr } = useDemo();
  const groups: Partial<Record<Scenario, string>> = {
    start: tr("Start over", "Aloita alusta"),
    add: `1 · ${t("Add wish")}`,
    reserve: `2 · ${t("Reserve wish")}`,
    invite: `3 · ${t("List invitation")}`,
    free: "4 · Premium",
    welcome: tr("Other views", "Muut näkymät"),
  };
  return (
    <SafeAreaView
      accessibilityViewIsModal
      onAccessibilityEscape={close}
      style={{ flex: 1, backgroundColor: c.paper }}
    >
      <View style={{ paddingHorizontal: 16 }}>
        <Row>
          <Label kind="title">{tr("Try Wishlist", "Kokeile Wishlistia")}</Label>
          <Button kind="plain" label={tr("Done", "Valmis")} onPress={close} />
        </Row>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Choices
          items={[
            ["en", "English"],
            ["fi", "Suomi"],
          ]}
          selected={t.locale as Locale}
          choose={setLocale}
        />
        <Choices
          items={[
            ["system", tr("System", "Laite")],
            ["light", tr("Light", "Vaalea")],
            ["dark", tr("Dark", "Tumma")],
          ]}
          selected={theme}
          choose={setTheme}
        />
        <Label kind="note">
          {tr(
            "Choosing a demo resets the sample data. Photos stay local. No messages, reservations or payments are sent.",
            "Demon valinta nollaa esimerkkitiedot. Kuvat pysyvät laitteella. Viestejä, varauksia tai maksuja ei lähetetä.",
          )}
        </Label>
        {scenarios.map(([id, en, fi]) => (
          <View style={{ gap: 10 }} key={id}>
            {groups[id] && <Label kind="title">{groups[id]}</Label>}
            <Button
              testID={`demo-${id}`}
              kind="row"
              label={tr(en, fi)}
              onPress={() => reset(id)}
            />
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function Journey() {
  const { page } = useDemo();
  switch (page) {
    case "copy":
      return <CopyWish />;
    case "mine":
    case "list":
    case "wish":
    case "editor":
    case "move":
    case "shop":
      return <Collections />;
    case "create":
    case "settings":
    case "access":
    case "share":
    case "shareWish":
    case "guestShare":
      return <ListTools />;
    case "profile":
    case "preferences":
      return <Profile />;
    case "filters":
    case "browse":
    case "favorites":
    case "person":
    case "publicList":
      return <Discover />;
    case "login":
    case "verify":
      return <Identity />;
    case "welcome":
    case "public":
    case "group":
    case "reserve":
    case "cancel":
    case "reservations":
    case "privacy":
      return <Reservation />;
    case "send":
    case "mail":
    case "invitation":
    case "joined":
    case "shared":
    case "permissions":
      return <InvitationFlow />;
    case "account":
    case "plan":
    case "store":
    case "manage":
    case "deletion":
    case "restore":
      return <PlanFlow />;
  }
}

export function Prototype({
  demo,
  lang,
  appearance,
}: {
  demo?: string;
  lang?: string;
  appearance?: string;
}) {
  const { bold, contrast, reduceMotion, opaque } =
    useAccessibilityPreferences();
  const [device] = useLocales();
  const system = useColorScheme();
  const [locale, setLocale] = useState<Locale>(
    resolveLocale(lang ?? device?.languageCode),
  );
  const [theme, setTheme] = useState<Theme>(
    appearance === "dark" || appearance === "light" ? appearance : "system",
  );
  const dark = theme === "system" ? system === "dark" : theme === "dark";
  const [s, set] = useState(() =>
    start(scenarios.find(([id]) => id === demo)?.[0] ?? "start"),
  );
  const [tabPosition] = useState(() => new Animated.Value(tabs.indexOf(s.tab)));
  const [origins] = useState(() => new Map<string, string>());
  const [scroll] = useState(() => new Map<string, number>());
  const [revision, resetView] = useState(0);
  const [open, show] = useState(false);
  const page = s.stacks[s.tab].at(-1) ?? "mine";
  const t = createTranslator(locale, locale === "fi" ? finnish : english);
  const palette = palettes[dark ? "dark" : "light"];
  function forgetPosition(key: string) {
    origins.delete(key);
    scroll.delete(key);
  }
  const context: Demo = {
    active: true,
    tabPosition,
    opaque,
    reduceMotion,
    appearance: theme,
    setAppearance: setTheme,
    setLanguage: setLocale,
    contrast,
    bold,
    s,
    set,
    page,
    t,
    scroll,
    origins,
    c: contrast
      ? {
          ...palette,
          muted: palette.ink,
          border: palette.edge,
          edge: palette.ink,
        }
      : palette,
    tr: (en, fi) => (locale === "fi" ? fi : en),
    menu: () => show(true),
    go: (target, patch, replace) => {
      if (target === "back" || replace) forgetPosition(screenKey(s));
      set((old) => ({ ...navigate(old, target, replace), ...patch }));
    },
    tab: (tab, root) => {
      if (root || tab === s.tab)
        forgetPosition(screenKey(selectTab(s, tab, true)));
      set((old) => selectTab(old, tab, root));
    },
  };
  const close = () => show(false);
  return (
    <Context.Provider value={context}>
      <StatusBar style={dark ? "light" : "dark"} />
      <View style={{ flex: 1 }} accessibilityElementsHidden={open}>
        <Navigation key={revision} reduceMotion={reduceMotion}>
          <Journey key={s.tab} />
        </Navigation>
      </View>
      <Modal
        visible={open}
        presentationStyle="pageSheet"
        onRequestClose={close}
        animationType={reduceMotion ? "none" : "slide"}
      >
        <Menu
          theme={theme}
          setTheme={setTheme}
          setLocale={setLocale}
          close={close}
          reset={(id) => {
            scroll.clear();
            origins.clear();
            resetView((n) => n + 1);
            set(start(id));
            close();
          }}
        />
      </Modal>
    </Context.Provider>
  );
}
