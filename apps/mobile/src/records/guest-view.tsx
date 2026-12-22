import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AppState,
  Linking,
  Modal,
  ScrollView,
  View,
  useColorScheme,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { formatWishPrice } from "@/features/wish/utils/money";
import { createText } from "@/i18n/text";
import type { Locale } from "@/i18n/config";
import type {
  GuestSession,
  GuestPage,
  GuestDetail,
} from "@/mobile-api/v1/guest-contracts";
import { RequestError, type createApi } from "../auth/api";
import { useAccessibilityPreferences } from "../preferences";
import {
  Button,
  Label,
  ControlsContext,
  palettes,
  styles,
  useControls,
} from "../prototype/ui";
import { covers } from "../prototype/themes";
import { Card, Grid } from "../cards";
import { Picture, type Reader } from "./artwork";
import { Pagination } from "./pagination";
import { useSharingRead } from "./sharing-read";

type GuestApi = Pick<
  ReturnType<typeof createApi>,
  "openGuest" | "guestList" | "guestWish" | "guestImage"
>;
type Open = (token: string, locale: Locale) => void;
const OpenGuest = createContext<Open | null>(null);
const GuestVisible = createContext(false);
export function useGuestVisible() {
  return useContext(GuestVisible);
}
export function useOpenGuest() {
  const open = useContext(OpenGuest);
  if (!open) throw new Error("Missing guest host");
  return open;
}
type Visit = {
  locale: Locale;
  session?: GuestSession;
  error?: "missing" | "offline";
};
export function GuestHost({
  api,
  children,
}: {
  api: GuestApi;
  children: ReactNode;
}) {
  const [visit, set] = useState<Visit>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function close() {
    request.current?.abort();
    set(undefined);
  }
  const open: Open = (token, locale) => {
    request.current?.abort();
    const task = new AbortController();
    request.current = task;
    set({ locale });
    const timer = setTimeout(() => {
      task.abort();
      set({ locale, error: "offline" });
    }, 18000);
    void api
      .openGuest(token, task.signal)
      .then((session) => {
        if (!task.signal.aborted) set({ locale, session });
      })
      .catch((error) => {
        if (!task.signal.aborted)
          set({
            locale,
            error:
              error instanceof RequestError && error.code === "not_found"
                ? "missing"
                : "offline",
          });
      })
      .finally(() => clearTimeout(timer));
  };
  return (
    <OpenGuest.Provider value={open}>
      <GuestVisible.Provider value={!!visit}>{children}</GuestVisible.Provider>
      {visit && (
        <Modal visible presentationStyle="fullScreen" onRequestClose={close}>
          <SafeAreaProvider>
            <GuestScreen
              key={visit.session?.credential ? "view" : "opening"}
              visit={visit}
              api={api}
              close={close}
            />
          </SafeAreaProvider>
        </Modal>
      )}
    </OpenGuest.Provider>
  );
}
function GuestScreen({
  visit,
  api,
  close,
}: {
  visit: Visit;
  api: GuestApi;
  close: () => void;
}) {
  const palette = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const prefs = useAccessibilityPreferences();
  const c = prefs.contrast
    ? { ...palette, border: palette.edge, muted: palette.ink }
    : palette;
  const t = createText(visit.locale);
  const tr = (en: string, fi: string) => (visit.locale === "fi" ? fi : en);
  const [page, go] = useState(1);
  const [wish, choose] = useState<string>();
  const [visible, show] = useState(AppState.currentState === "active");
  const [expired, expire] = useState(false);
  const { session } = visit;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      show(state === "active"),
    );
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => expire(true),
      Math.max(0, Date.parse(session.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [session]);
  const back = () => (wish ? choose(undefined) : close());
  return (
    <ControlsContext.Provider value={{ c, t, ...prefs }}>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: c.paper }}
        onAccessibilityEscape={back}
      >
        <View style={styles.header}>
          {wish && (
            <Button
              kind="plain"
              icon="chevron.left"
              navigation
              compact
              label={tr("Back", "Takaisin")}
              onPress={back}
            />
          )}
          <Button
            kind="plain"
            navigation
            compact
            label={tr("Close guest view", "Sulje vierasnäkymä")}
            onPress={close}
          />
        </View>
        <ScrollView key={wish ?? page} contentContainerStyle={styles.content}>
          <Label kind="bold">{t("Guest view · Read only")}</Label>
          {!visible ? null : expired || visit.error ? (
            <Label kind="error">
              {visit.error === "offline"
                ? tr(
                    "Check your connection and reopen the link.",
                    "Tarkista verkkoyhteys ja avaa linkki uudelleen.",
                  )
                : tr(
                    "Guest access is unavailable. Reopen the link or ask for a new one.",
                    "Vieraspääsy ei ole saatavilla. Avaa linkki uudelleen tai pyydä uusi.",
                  )}
            </Label>
          ) : session ? (
            <GuestContent {...{ session, api, wish, page, choose, go }} />
          ) : (
            <Label kind="note">{tr("Opening…", "Avataan…")}</Label>
          )}
        </ScrollView>
      </SafeAreaView>
    </ControlsContext.Provider>
  );
}
function GuestContent({
  session,
  api,
  wish,
  page,
  choose,
  go,
}: {
  session: GuestSession;
  api: GuestApi;
  wish?: string;
  page: number;
  choose: (id: string) => void;
  go: (page: number) => void;
}) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [failed, fail] = useState(false);
  const reader = useMemo<Pick<Reader, "artwork">>(
    () => ({
      artwork: (source, size, signal) =>
        api.guestImage(session, source, size, signal),
    }),
    [api, session],
  );
  const { result, refresh } = useSharingRead<GuestPage | GuestDetail>(
    true,
    "guest",
    (signal) =>
      wish
        ? api.guestWish(session, wish, signal)
        : api.guestList(session, page, signal),
    false,
    8000,
  );
  if (!result) return <Label kind="note">{tr("Loading…", "Ladataan…")}</Label>;
  if (typeof result === "string")
    return (
      <>
        <Label kind="error">
          {result === "offline"
            ? tr("Check your connection.", "Tarkista verkkoyhteys.")
            : tr(
                "This item or link is unavailable. Ask for a new link if needed.",
                "Kohde tai linkki ei ole saatavilla. Pyydä tarvittaessa uusi linkki.",
              )}
        </Label>
        <Button label={t("Try again")} onPress={refresh} />
      </>
    );
  const info = (item: GuestPage["items"][number]) =>
    [
      item.priority && `★ ${item.priority}/5`,
      item.priceMinor !== null &&
        formatWishPrice(item.priceMinor, item.currency, t),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <>
      <Label kind="heading">{result.title}</Label>
      {result.image ? (
        <Picture
          key={result.image.id}
          source={result.image}
          controller={reader}
          size={"items" in result ? "thumbnail" : "wish"}
        />
      ) : "items" in result ? (
        <Image
          style={styles.thumb}
          source={covers[result.theme]}
          accessible={false}
        />
      ) : null}
      {!!result.description && <Label>{result.description}</Label>}
      {"items" in result ? (
        <>
          <Label kind="note">
            {tr(
              "Only available wishes are shown. Guests can’t reserve or edit.",
              "Näet vain vapaat toiveet. Vieras ei voi varata tai muokata.",
            )}
          </Label>
          {!result.items.length && (
            <Label>{tr("No available wishes.", "Ei vapaita toiveita.")}</Label>
          )}
          <Grid>
            {result.items.map((item) => (
              <Card
                key={item.id}
                id={item.id}
                tile
                name={item.title}
                info={info(item)}
                media={
                  item.image ? (
                    <Picture
                      key={item.image.id}
                      source={item.image}
                      controller={reader}
                      size="wishTile"
                    />
                  ) : undefined
                }
                onPress={() => choose(item.id)}
              />
            ))}
          </Grid>
          <Pagination page={page} totalPages={result.totalPages} go={go} />
        </>
      ) : (
        <>
          {!!info(result) && <Label kind="note">{info(result)}</Label>}
          {result.externalUrl && (
            <Button
              icon="arrow.up.right.square"
              label={`${tr("View product", "Katso tuote")} · ${new URL(result.externalUrl).host}`}
              onPress={() =>
                void Linking.openURL(result.externalUrl!).catch(() =>
                  fail(true),
                )
              }
            />
          )}
          {failed && (
            <Label kind="error">
              {tr("Couldn’t open the product.", "Tuotetta ei voitu avata.")}
            </Label>
          )}
        </>
      )}
    </>
  );
}
