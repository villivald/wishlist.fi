import { uuid } from "expo";
import { useEffect, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Alert,
  ScrollView,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Locale } from "@/i18n/config";
import { createText } from "@/i18n/text";
import type { Session, OwnerMode } from "../auth/api";
import { pendingSave } from "../auth/storage";
import { useAccessibilityPreferences } from "../preferences";
import {
  Button,
  ControlsContext,
  Label,
  Panel,
  palettes,
  styles,
} from "../prototype/ui";
import type { Controller } from "./artwork";
import { Editor, type EditorTarget } from "./editor";
import { Tabs, type Navigation } from "./navigation";
import { saves, type SaveState } from "./saves";
import type { Arrival } from "./links";
import { RecordsScreen } from "./screen";

export function Workspace({
  ownerMode,
  arrival,
  consumeLink,
  user,
  origin,
  nav,
  controller,
  locale,
  account,
  visible,
  checking,
  busy,
}: {
  ownerMode?: OwnerMode;
  arrival?: Arrival;
  consumeLink: () => void;
  user: Session["user"];
  origin: string;
  nav: Navigation;
  controller: Controller;
  locale: Locale;
  account: ReactNode;
  visible: boolean;
  checking: boolean;
  busy: boolean;
}) {
  const c = palettes[useColorScheme() === "dark" ? "dark" : "light"];
  const t = createText(locale);
  const preferences = useAccessibilityPreferences();
  const ownerRead = ownerMode === "read";
  const [editor, edit] = useState<EditorTarget>();
  const [state, render] = useState<SaveState>(
    ownerRead ? { status: "ready" } : { status: "checking" },
  );
  const [revision, refresh] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  function update(state: SaveState) {
    if (state.status === "saved") {
      const { listId, wishId, kind } = state.receipt;
      edit(undefined);
      nav.show(
        wishId
          ? { kind: "wish", listId, wishId }
          : { kind: "list", listId, page: 1 },
      );
      refresh((n) => n + 1);
      AccessibilityInfo.announceForAccessibilityWithOptions(
        {
          list: tr("List created", "Lista luotu"),
          wish: tr("Wish saved", "Toive tallennettu"),
          reserve: tr("Reserved by you", "Sinun varaamasi"),
          cancel: tr("Reservation canceled", "Varaus peruttu"),
        }[kind],
        { queue: true },
      );
      render({ status: "ready" });
    } else if (state.status === "ready" && state.error) {
      const { code, retryAt } = state.error;
      if (retryAt) setRetryAt(retryAt);
      const message =
        state.kind === "reserve" &&
        (code === "unavailable" || code === "not_found")
          ? tr(
              "This wish can no longer be reserved. Check your reservations for the latest status.",
              "Toivetta ei voi enää varata. Tarkista tilanne omista varauksistasi.",
            )
          : code === "premium_required"
            ? ownerMode
              ? tr(
                  "Creating a private list requires Premium.",
                  "Yksityisen listan luominen edellyttää Premiumia.",
                )
              : tr(
                  "Choose Classic and Public or Hidden for a free list.",
                  "Valitse maksuttomalle listalle Klassinen ja näkyvyydeksi Julkinen tai Piilotettu.",
                )
            : code === "storage"
              ? tr(
                  "Couldn’t store the save reference. Check available storage.",
                  "Tallennuksen viitettä ei voitu säilyttää. Tarkista vapaa tila.",
                )
              : code === "rate_limited"
                ? tr(
                    `Try again after ${new Date(retryAt).toLocaleTimeString()}.`,
                    `Yritä uudelleen klo ${new Date(retryAt).toLocaleTimeString()} jälkeen.`,
                  )
                : code === "invalid_request" || code === "too_large"
                  ? tr(
                      "Check the fields and choose a JPEG, PNG or WebP up to 3 MB, or remove the photo.",
                      "Tarkista tiedot ja valitse enintään 3 Mt:n JPEG-, PNG- tai WebP-kuva tai poista kuva.",
                    )
                  : tr(
                      "This item may have changed or you may have lost access. Check the latest details.",
                      "Kohde on voinut muuttua tai käyttöoikeutesi on päättynyt. Tarkista ajantasaiset tiedot.",
                    );
      Alert.alert(
        code === "premium_required"
          ? tr("Premium required", "Tarvitset Premiumin")
          : tr("Couldn’t save", "Tallennus ei onnistunut"),
        message,
      );
      refresh((n) => n + 1);
      render({ status: "ready" });
    } else {
      if (state.status === "unknown" && state.retryAt)
        setRetryAt(state.retryAt);
      render(state);
    }
  }
  const [changes] = useState(() =>
    saves(origin, user.id, controller, pendingSave(), () => uuid.v4(), update),
  );
  useEffect(() => {
    if (checking || ownerRead) return;
    void changes.restore();
    return changes.stop;
  }, [changes, checking, ownerRead]);
  useEffect(() => {
    if (!retryAt) return;
    const timer = setTimeout(
      () => setRetryAt(0),
      Math.max(0, retryAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [retryAt]);
  const blocked = state.status !== "ready";
  // A link arriving during a save must not discard the editor or its receipt.
  useEffect(() => {
    if (!arrival || editor || blocked || busy || checking || !visible) return;
    nav.arrive(arrival.target);
    consumeLink();
  }, [arrival, editor, blocked, busy, checking, visible, nav, consumeLink]);
  function abandon() {
    changes.abandon();
    edit(undefined);
    nav.reset();
    refresh((n) => n + 1);
  }
  return (
    <ControlsContext.Provider value={{ c, t, ...preferences }}>
      <View
        style={{ flex: 1, display: blocked ? "none" : "flex" }}
        accessibilityElementsHidden={blocked}
      >
        {editor ? (
          <Editor
            privateOnly={ownerMode === "create"}
            active={!checking && visible && !blocked}
            target={editor}
            controller={controller}
            close={() => edit(undefined)}
            submit={(input) => {
              if (retryAt > Date.now()) {
                Alert.alert(
                  tr("Please wait", "Odota hetki"),
                  new Date(retryAt).toLocaleTimeString(),
                );
                return;
              }
              void changes.submit(input);
            }}
          />
        ) : (
          <>
            {!checking &&
              (nav.current.kind === "account"
                ? account
                : visible && (
                    <RecordsScreen
                      key={JSON.stringify([
                        revision,
                        nav.arrivalRevision,
                        nav.current,
                      ])}
                      origin={origin}
                      username={user.username}
                      target={nav.current}
                      {...{ controller, nav, locale }}
                      ownerMode={ownerMode}
                      edit={ownerRead ? undefined : edit}
                      submit={
                        ownerMode
                          ? undefined
                          : (input) => void changes.submit(input)
                      }
                      disabled={!!retryAt}
                    />
                  ))}
            <Tabs nav={nav} locale={locale} disabled={busy} />
          </>
        )}
      </View>
      {blocked && (
        <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
          <ScrollView contentContainerStyle={styles.content}>
            {state.status === "unknown" ? (
              <Panel>
                <Label kind="title">
                  {tr("Save not confirmed", "Tallennusta ei voitu vahvistaa")}
                </Label>
                <Label>
                  {state.expired
                    ? tr(
                        "The retry window has closed. Check your lists and reservations before making another change.",
                        "Uudelleenyritysaika on päättynyt. Tarkista listat ja varaukset ennen uutta muutosta.",
                      )
                    : state.disconnected
                      ? tr(
                          "Can’t reach Wishlist. Reconnect and check again to see if the save went through.",
                          "Wishlist-palveluun ei saada yhteyttä. Tarkista yhteys ja katso uudelleen, onnistuiko tallennus.",
                        )
                      : tr(
                          "The request might still finish. Check again before creating anything new.",
                          "Pyyntö voi olla kesken. Tarkista tilanne ennen uuden kohteen luomista.",
                        )}
                </Label>
                {!state.expired && (
                  <Button
                    kind="primary"
                    label={tr("Check again", "Tarkista uudelleen")}
                    disabled={!!retryAt}
                    onPress={() => void changes.check()}
                  />
                )}
                {state.retry && (
                  <Button
                    label={tr(
                      "Retry the same save",
                      "Yritä samaa tallennusta uudelleen",
                    )}
                    disabled={!!retryAt}
                    onPress={() => void changes.retry()}
                  />
                )}
                <Button label={t("My lists")} onPress={abandon} />
              </Panel>
            ) : (
              <Label kind="title">
                {state.status === "saving"
                  ? tr("Saving…", "Tallennetaan…")
                  : tr("Checking your changes…", "Tarkistetaan muutoksia…")}
              </Label>
            )}
          </ScrollView>
        </SafeAreaView>
      )}
    </ControlsContext.Provider>
  );
}
