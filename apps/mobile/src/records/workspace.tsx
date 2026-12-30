import { SharedDraftPicker, useSharedDraft } from "./shared-draft";
import { WishManager } from "./wish-manager";
import type { WishTarget } from "./wish-edit";
import { postingErrorMessage } from "@/features/moderation/posting-rules";
import { PostingRules } from "./posting-rules";
import { uuid } from "expo";
import { useImage } from "expo-image";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
import {
  useAccountProfile,
  type AccountSettings,
} from "../auth/account-profile";
import { PasswordEditor } from "../auth/password";
import type { State } from "../auth/session";
import { pendingSave } from "../auth/storage";
import { useAccessibilityPreferences } from "../preferences";
import {
  Button,
  ControlsContext,
  Label,
  Panel,
  logos,
  palettes,
  styles,
} from "../prototype/ui";
import { TabTransition } from "../tab-transition";
import { useAccountAvatar, type Controller } from "./artwork";
import { Editor, type EditorTarget } from "./editor";
import {
  NavigationStack,
  Tabs,
  useNavigation,
  useTabBarHeight,
  type Navigation,
} from "./navigation";
import { saves, type SaveState } from "./saves";
import type { PublicTarget } from "./history";
import { type Arrival, receiveLink, type GroupTarget } from "./links";
import { ReservationReview } from "./reservation-review";
import { Home } from "./home";
import { ListSettingsEditor } from "./list-settings-editor";
import { ProfileEditor } from "./profile-editor";
import type { Profile } from "./profile";
import { tabRead } from "./tab-read";
import { screenKey } from "./load";
import { useLeaveList } from "./leave-list";
import { GroupEditor } from "./groups";
import { SharingEditor, type SharingTarget } from "./sharing";
import { RecordsScreen } from "./screen";

type Props = {
  ownerMode?: OwnerMode;
  arrival?: Arrival;
  first?: PublicTarget;
  consumeLink: () => void;
  user: Session["user"];
  origin: string;
  controller: Controller;
  locale: Locale;
  account: (nav: Navigation, settings: AccountSettings) => ReactNode;
  visible: boolean;
  checking: boolean;
  sessionState: State;
};
export function Workspace(props: Props) {
  // Keep the native stack and drafts mounted when display choices change.
  const nav = useNavigation(props.first, props.user.id);
  return <WorkspaceScreens nav={nav} {...props} />;
}

function WorkspaceScreens({
  nav,
  ownerMode: pilotMode,
  arrival,
  consumeLink,
  user,
  origin,
  controller,
  locale,
  account,
  visible,
  checking,
  sessionState,
}: Props & { nav: Navigation }) {
  const busy = !!sessionState.busy;
  const cancelRef = useRef<() => void>(null);
  const theme = useColorScheme() === "dark" ? "dark" : "light";
  const palette = palettes[theme];
  // Decode the static wordmark once across tabs, independently of private media.
  const logo = useImage(logos[theme], {}, [theme]);
  const t = createText(locale);
  const preferences = useAccessibilityPreferences();
  const c = preferences.contrast
    ? { ...palette, border: palette.edge, muted: palette.ink }
    : palette;
  const ownerMode = pilotMode === "daily" ? undefined : pilotMode;
  const ownerRead = ownerMode === "read";
  const [editor, edit] = useState<
    | EditorTarget
    | GroupTarget
    | SharingTarget
    | WishTarget
    | { kind: "settings"; listId: string }
    | { kind: "profile"; profile: Profile }
    | { kind: "password" }
  >();
  const inbox = useSharedDraft(
    JSON.stringify([origin, user.id]),
    locale,
    !ownerMode && visible && !checking,
  );
  const [postingReady, setPostingReady] = useState(false);
  const [savingEditor, setSavingEditor] = useState(false);
  const [state, render] = useState<SaveState>(
    ownerRead ? { status: "ready" } : { status: "checking" },
  );
  // A fast reservation response can arrive during the native push. Rebuild
  // the native controllers from the saved route history after confirmation
  // so a late transition cannot cover the authorized detail with a blank view.
  const [stackVersion, rebuildStack] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  const editingDraft = editor?.kind === "wish" ? editor.draft : undefined;
  useEffect(() => {
    if (!editingDraft || !visible || checking || state.status !== "ready")
      return;
    const timer = setTimeout(
      () => {
        edit(undefined);
        Alert.alert(
          locale === "fi"
            ? "Jaettu luonnos vanheni. Jaa kohde uudelleen."
            : "This draft expired. Share the item again.",
        );
      },
      Math.max(0, Number(editingDraft.expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [editingDraft, visible, checking, state.status, locale]);
  function update(state: SaveState) {
    if (state.status === "saved") {
      const { listId, wishId, kind } = state.receipt;
      if (state.draftId) inbox.discard(state.draftId);
      edit(undefined);
      nav.show(
        wishId
          ? { kind: "wish", listId, wishId }
          : { kind: "list", listId, page: 1 },
      );
      if (kind === "reserve" || kind === "cancel" || kind === "revoke")
        rebuildStack((n) => n + 1);
      AccessibilityInfo.announceForAccessibilityWithOptions(
        {
          list: tr("List created", "Lista luotu"),
          wish: tr("Wish saved", "Toive tallennettu"),
          reserve: tr("Reserved by you", "Sinun varaamasi"),
          cancel: tr("Reservation canceled", "Varaus peruttu"),
          revoke: tr("Reservation revoked", "Varaus poistettu"),
        }[kind],
        { queue: true },
      );
      render({ status: "ready" });
    } else if (state.status === "ready" && state.error) {
      const { code, retryAt } = state.error;
      if (retryAt) setRetryAt(retryAt);
      const message =
        postingErrorMessage(t, code) ??
        (state.kind === "reserve" &&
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
                      "Check the fields and try a different photo or remove it.",
                      "Tarkista tiedot ja kokeile toista kuvaa tai poista kuva.",
                    )
                  : tr(
                      "This item may have changed or you may have lost access. Check the latest details.",
                      "Kohde on voinut muuttua tai käyttöoikeutesi on päättynyt. Tarkista ajantasaiset tiedot.",
                    ));
      Alert.alert(
        code === "premium_required"
          ? tr("Premium required", "Tarvitset Premiumin")
          : tr("Couldn’t save", "Tallennus ei onnistunut"),
        message,
      );
      // Failed edits keep the original editor and draft intact.
      if (
        state.kind === "reserve" ||
        state.kind === "cancel" ||
        state.kind === "revoke"
      )
        rebuildStack((n) => n + 1);
      render({ status: "ready" });
    } else {
      if (state.status === "unknown" && state.retryAt)
        setRetryAt(state.retryAt);
      render(state);
    }
  }
  // The save controller survives language changes. Deliver announcements
  // and errors using the latest committed language.
  const [changes] = useState(() =>
    saves(origin, user.id, controller, pendingSave(), () => uuid.v4(), update),
  );
  useLayoutEffect(() => {
    changes.setListener(update);
  });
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
  const showAccount =
    visible && !checking && !blocked && nav.current.kind === "account";
  const parent = nav.stack.at(-2);
  const card = useAccountProfile(
    controller,
    showAccount && !ownerMode && editor?.kind !== "profile",
  );
  const accountAvatar = useAccountAvatar(
    controller,
    user.username,
    !ownerMode &&
      visible &&
      !checking &&
      !blocked &&
      nav.current.kind !== "account",
  );
  // Root feeds can scroll behind the native bar. Keep editors and detail
  // actions in their own safe area, clear of the glass.
  const tabHeight = useTabBarHeight();
  const rootFeed =
    nav.stack.length === 1 &&
    (nav.current.kind === "lists" ||
      nav.current.kind === "browse" ||
      nav.current.kind === "favorites" ||
      nav.current.kind === "reservations");
  const read = useMemo(() => tabRead(controller, locale), [controller, locale]);
  const { leave, leaving } = useLeaveList(controller, locale, () => {
    nav.select("mine", true);
    nav.shared(true);
  });
  const tabsDisabled = busy || blocked || checking || !visible || leaving;
  useLayoutEffect(() => {
    if (tabsDisabled) read.cancel();
    return read.cancel;
  }, [read, tabsDisabled]);
  const prompted = useRef<Arrival>(undefined);
  // A link arriving during a save must not discard the editor or its receipt.
  useEffect(() => {
    if (
      !arrival ||
      leaving ||
      savingEditor ||
      blocked ||
      busy ||
      checking ||
      !visible
    )
      return;
    if (editor) {
      if (prompted.current === arrival) return;
      prompted.current = arrival;
      Alert.alert(
        locale === "fi" ? "Avataanko linkki?" : "Open this link?",
        locale === "fi"
          ? "Tallentamattomat muutokset katoavat."
          : "Your unsaved edits will be lost.",
        [
          {
            text: locale === "fi" ? "Jatka muokkausta" : "Keep editing",
            style: "cancel",
            onPress: consumeLink,
          },
          {
            text: locale === "fi" ? "Hylkää ja avaa" : "Discard and open",
            style: "destructive",
            onPress: () => edit(undefined),
          },
        ],
      );
      return;
    }
    const target = arrival.target;
    if (target.kind === "invitation" || target.kind === "group") {
      // Let the previous editor finish dismissing before opening the review.
      const frame = requestAnimationFrame(() => {
        edit(target);
        consumeLink();
      });
      return () => cancelAnimationFrame(frame);
    }
    nav.arrive(target);
    consumeLink();
  }, [
    arrival,
    leaving,
    editor,
    savingEditor,
    blocked,
    busy,
    checking,
    visible,
    nav,
    consumeLink,
    locale,
  ]);
  function abandon() {
    changes.abandon();
    edit(undefined);
    nav.reset();
    rebuildStack((n) => n + 1);
  }
  return (
    <ControlsContext.Provider value={{ c, t, ...preferences }}>
      {!tabsDisabled &&
        !arrival &&
        !editor &&
        !savingEditor &&
        nav.current.kind !== "review" &&
        nav.current.kind !== "account" &&
        inbox.open &&
        inbox.idea && (
          <SharedDraftPicker
            key={inbox.idea.id}
            idea={inbox.idea}
            controller={controller}
            close={inbox.close}
            discard={() => {
              if (inbox.idea) inbox.discard(inbox.idea.id);
            }}
            choose={(listId, draft) => {
              inbox.close();
              edit({ kind: "wish", listId, draft });
            }}
            create={() => edit({ kind: "list" })}
          />
        )}
      <View
        style={{ flex: 1, opacity: blocked ? 0 : 1 }}
        pointerEvents={blocked || leaving ? "none" : "auto"}
        accessibilityElementsHidden={blocked}
      >
        {/* A change of tab is never an iOS push or pop, even at different depths. */}
        <TabTransition
          tab={nav.selected}
          enabled={!tabsDisabled && !ownerMode && !editor && rootFeed}
        >
          <NavigationStack
            key={stackVersion}
            nav={nav}
            accountRoot={
              showAccount &&
              parent?.kind === "account" &&
              !parent.section &&
              !editor
                ? account({ ...nav, current: parent }, { card })
                : undefined
            }
            disabled={tabsDisabled || savingEditor}
            reduceMotion={preferences.reduceMotion}
            cancel={() => cancelRef.current?.()}
            editor={
              editor?.kind === "password" ? (
                <PasswordEditor
                  controller={controller}
                  state={sessionState}
                  cancelRef={cancelRef}
                  close={() => {
                    controller.resetNotice();
                    edit(undefined);
                  }}
                />
              ) : editor?.kind === "group" ? (
                <GroupEditor
                  key={editor.reservationId}
                  id={editor.reservationId}
                  controller={controller}
                  active={!checking && visible && !blocked}
                  busy={savingEditor}
                  setBusy={setSavingEditor}
                  cancelRef={cancelRef}
                  close={() => {
                    edit(undefined);
                    read.cancel();
                    rebuildStack((n) => n + 1);
                  }}
                  switchAccount={
                    pilotMode
                      ? undefined
                      : async () => {
                          await controller.signOut();
                          receiveLink({ locale, target: editor });
                        }
                  }
                  exit={() => {
                    edit(undefined);
                    read.cancel();
                    nav.select("reservations", true);
                    rebuildStack((n) => n + 1);
                  }}
                  openWish={(listId, wishId) => {
                    edit(undefined);
                    read.cancel();
                    if (
                      nav.current.kind !== "wish" ||
                      nav.current.wishId !== wishId
                    )
                      nav.open({ kind: "wish", listId, wishId });
                    rebuildStack((n) => n + 1);
                  }}
                />
              ) : editor?.kind === "sharing" ||
                editor?.kind === "invitation" ? (
                <SharingEditor
                  key={JSON.stringify(editor)}
                  target={editor}
                  controller={controller}
                  origin={origin}
                  active={!checking && visible && !blocked}
                  busy={savingEditor}
                  setBusy={setSavingEditor}
                  cancelRef={cancelRef}
                  close={() => edit(undefined)}
                  switchAccount={
                    pilotMode
                      ? undefined
                      : async (invitationId) => {
                          await controller.signOut();
                          receiveLink({
                            locale,
                            target: { kind: "invitation", invitationId },
                          });
                        }
                  }
                  exit={(listId) => {
                    edit(undefined);
                    read.cancel();
                    nav.reset();
                    nav.shared(true);
                    if (listId) nav.open({ kind: "list", listId, page: 1 });
                    rebuildStack((n) => n + 1);
                  }}
                />
              ) : editor && !ownerMode && !postingReady ? (
                <PostingRules
                  key={checking || !visible || blocked ? "paused" : "active"}
                  controller={controller}
                  ready={setPostingReady}
                  close={() => edit(undefined)}
                  cancelRef={cancelRef}
                  active={!checking && visible && !blocked}
                />
              ) : editor?.kind === "manageWish" ? (
                <WishManager
                  target={editor}
                  controller={controller}
                  active={!checking && visible && !blocked}
                  busy={savingEditor}
                  setBusy={setSavingEditor}
                  cancelRef={cancelRef}
                  close={() => edit(undefined)}
                  finish={(destination) => {
                    edit(undefined);
                    read.cancel();
                    if (destination) {
                      nav.afterWish(
                        editor.wishId,
                        destination === "list"
                          ? { kind: "list", listId: editor.listId, page: 1 }
                          : { kind: "wish", ...destination },
                      );
                      rebuildStack((n) => n + 1);
                    } else if (editor.mode !== "copy") {
                      nav.show({
                        kind: "wish",
                        listId: editor.listId,
                        wishId: editor.wishId,
                      });
                    }
                  }}
                />
              ) : editor?.kind === "settings" ? (
                <ListSettingsEditor
                  controller={controller}
                  listId={editor.listId}
                  removed={() => {
                    edit(undefined);
                    read.cancel();
                    nav.reset();
                    rebuildStack((n) => n + 1);
                  }}
                  active={!checking && visible && !blocked}
                  busy={savingEditor}
                  setBusy={setSavingEditor}
                  cancelRef={cancelRef}
                  close={() => edit(undefined)}
                />
              ) : editor?.kind === "profile" ? (
                <ProfileEditor
                  controller={controller}
                  profile={editor.profile}
                  cancelRef={cancelRef}
                  active={!checking && visible && !blocked}
                  busy={savingEditor}
                  setBusy={setSavingEditor}
                  close={() => edit(undefined)}
                />
              ) : (
                editor && (
                  <Editor
                    cancelRef={cancelRef}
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
                      void changes.submit(
                        input,
                        editor.kind === "wish" ? editor.draft?.id : undefined,
                      );
                    }}
                  />
                )
              )
            }
          >
            {!checking &&
              !blocked &&
              visible &&
              (nav.current.kind === "account" ? (
                account(nav, {
                  card,
                  editProfile: pilotMode
                    ? undefined
                    : (profile) => edit({ kind: "profile", profile }),
                  editPassword: pilotMode
                    ? undefined
                    : () => edit({ kind: "password" }),
                })
              ) : nav.current.kind === "review" ? (
                <ReservationReview
                  key={JSON.stringify(nav.current)}
                  controller={controller}
                  target={nav.current}
                  back={nav.back ?? nav.reset}
                  disabled={!!retryAt || !!ownerMode || savingEditor}
                  saving={savingEditor}
                  setBusy={setSavingEditor}
                  started={(reservationId) => {
                    read.cancel();
                    nav.select("reservations", true);
                    edit({ kind: "group", reservationId });
                    rebuildStack((n) => n + 1);
                  }}
                  reservations={() => nav.select("reservations", true)}
                  submit={(input) => {
                    if (!ownerMode) void changes.submit(input);
                  }}
                />
              ) : nav.current.kind === "home" ? (
                ownerMode ? (
                  <Home nav={nav} audience="owner" />
                ) : (
                  <Home
                    nav={nav}
                    controller={controller}
                    audience="verified"
                    accountAvatar={accountAvatar}
                    createList={() => edit({ kind: "list" })}
                  />
                )
              ) : (
                <RecordsScreen
                  key={screenKey(nav.current)}
                  reopenDraft={inbox.idea ? inbox.reopen : undefined}
                  bottomBar={rootFeed ? tabHeight : 0}
                  tabRead={read}
                  prepareCategories={!tabsDisabled}
                  logo={logo}
                  origin={origin}
                  username={user.username}
                  accountAvatar={accountAvatar}
                  target={nav.current}
                  controller={read.reader}
                  incoming={ownerMode ? undefined : controller.incoming}
                  groupInbox={ownerMode ? undefined : controller.groupInbox}
                  favorite={ownerMode ? undefined : controller.favorite}
                  report={ownerMode ? undefined : controller.report}
                  leave={ownerMode ? undefined : leave}
                  block={ownerMode ? undefined : controller.changeBlock}
                  {...{ nav, locale, ownerMode }}
                  edit={ownerRead ? undefined : edit}
                  disabled={!!retryAt}
                />
              ))}
          </NavigationStack>
        </TabTransition>
        {!editor &&
          (nav.current.kind !== "review" ||
            nav.current.action === "privacy") && (
            <Tabs
              nav={nav}
              read={read}
              disabled={tabsDisabled}
              floating={rootFeed}
              owner={!!ownerMode}
              {...preferences}
            />
          )}
      </View>
      {blocked && (
        <SafeAreaView
          style={{ position: "absolute", inset: 0, backgroundColor: c.paper }}
        >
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
                {state.kind === "reserve" || state.kind === "cancel" ? (
                  <Button
                    label={t("View my reservations")}
                    onPress={() => {
                      changes.abandon();
                      nav.select("reservations", true);
                      rebuildStack((n) => n + 1);
                    }}
                  />
                ) : (
                  <Button label={t("My lists")} onPress={abandon} />
                )}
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
