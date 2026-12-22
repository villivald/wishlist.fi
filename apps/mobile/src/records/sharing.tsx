import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  AccessibilityInfo,
  Alert,
  KeyboardAvoidingView,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { listAccessLabels } from "@/features/wishlist/list-access";
import type {
  AccessDetails,
  InvitationDetail,
  SharingChange,
} from "@/mobile-api/v1/sharing-contracts";
import { RequestError } from "../auth/api";
import {
  Button,
  Label,
  Panel,
  Row,
  styles,
  useControls,
} from "../prototype/ui";
import type { Controller } from "./artwork";
import { postingErrorMessage } from "@/features/moderation/posting-rules";
import { PostingRules } from "./posting-rules";
import { ReportMenu } from "./report-menu";
import { ShareRecord } from "./share";
import type { InvitationTarget } from "./links";
import { ListSettingsEditor } from "./list-settings-editor";
import { People, type InviteDraft } from "./sharing-people";

export type SharingTarget =
  { kind: "sharing"; listId: string } | InvitationTarget;
type Props = {
  target: SharingTarget;
  controller: Controller;
  origin: string;
  active: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  cancelRef: Ref<() => void>;
  exit: (listId?: string | null) => void;
  switchAccount: (id: string) => Promise<void>;
};

function useSharingRead<T>(
  active: boolean,
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  paused = false,
) {
  const [result, set] = useState<{
    key: string;
    value: T | "missing" | "offline";
  }>();
  const [revision, update] = useState(0);
  const request = useEffectEvent(load);
  if (!active && result) set(undefined);
  useEffect(() => {
    if (!active || paused) return;
    const task = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function fetchLatest() {
      timer = setTimeout(() => {
        task.abort();
        set({ key, value: "offline" });
      }, 18000);
      try {
        const value = await request(task.signal);
        if (task.signal.aborted) return;
        set({ key, value });
        clearTimeout(timer);
        timer = setTimeout(fetchLatest, 30000);
      } catch (error) {
        clearTimeout(timer);
        if (!task.signal.aborted)
          set({
            key,
            value:
              error instanceof RequestError && error.code === "not_found"
                ? "missing"
                : "offline",
          });
      }
    }
    void fetchLatest();
    return () => {
      clearTimeout(timer);
      task.abort();
    };
  }, [active, key, revision, paused]);
  return {
    result: active && result?.key === key ? result.value : undefined,
    refresh: () => {
      set(undefined);
      update((n) => n + 1);
    },
  };
}

export function IncomingInvitations({
  load,
  open,
}: {
  load: Controller["incoming"];
  open: (target: InvitationTarget) => void;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const [page, go] = useState(1);
  const { result, refresh } = useSharingRead(true, String(page), (signal) =>
    load(page, signal),
  );
  if (!result) return null;
  if (typeof result === "string")
    return (
      <Button
        label={fi ? "Lataa kutsut uudelleen" : "Retry invitations"}
        onPress={refresh}
      />
    );
  if (!result.items.length && page === 1 && !result.hasNext) return null;
  return (
    <Panel>
      <Label kind="title">{fi ? "Listakutsut" : "List invitations"}</Label>
      {result.items.map((item) => (
        <Button
          key={item.id}
          kind="row"
          icon="envelope"
          testID={`invitation-${item.id}`}
          label={`@${item.invitedBy} · ${item.role === "ADMIN" ? t("Admin") : t("Member")}`}
          onPress={() => open({ kind: "invitation", invitationId: item.id })}
        />
      ))}
      {(page > 1 || result.hasNext) && (
        <Row>
          {page > 1 && (
            <Button
              label={fi ? "Edellinen" : "Previous"}
              onPress={() => go(page - 1)}
            />
          )}
          {result.hasNext && (
            <Button
              label={fi ? "Seuraava" : "Next"}
              onPress={() => go(page + 1)}
            />
          )}
        </Row>
      )}
    </Panel>
  );
}

export function SharingEditor(props: Props) {
  const {
    target,
    controller,
    origin,
    active,
    busy,
    setBusy,
    close,
    cancelRef,
    exit,
    switchAccount,
  } = props;
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [screen, show] = useState<"share" | "people" | "visibility">("share");
  const [rulesRequired, requireRules] = useState(false);
  const [canPublish, allowPublication] = useState(false);
  const [members, memberPage] = useState(1);
  const [pending, invitePage] = useState(1);
  const [draft, edit] = useState<InviteDraft>();
  const request = useRef<AbortController | null>(null);
  const [feedback, notify] = useState("");
  const [error, warn] = useState("");
  const [tab, select] = useState<"members" | "pending">("members");
  const { result, refresh } = useSharingRead<AccessDetails | InvitationDetail>(
    active && screen !== "visibility" && !rulesRequired,
    `${members}-${pending}`,
    (signal) =>
      target.kind === "invitation"
        ? controller.invitation(target.invitationId, signal)
        : controller.sharing(target.listId, members, pending, signal),
    busy,
  );
  useEffect(() => () => request.current?.abort(), []);
  function back() {
    if (busy) return;
    if (screen === "people") {
      const leave = () => {
        edit(undefined);
        show("share");
        warn("");
        notify("");
      };
      if (draft)
        Alert.alert(
          tr("Discard invitation?", "Hylätäänkö kutsu?"),
          tr(
            "Your unsent changes will be lost.",
            "Lähettämättömät muutokset katoavat.",
          ),
          [
            { text: t("Cancel"), style: "cancel" },
            {
              text: tr("Discard", "Hylkää"),
              style: "destructive",
              onPress: leave,
            },
          ],
        );
      else leave();
    } else close();
  }
  const visibilityRef = useRef<() => void>(null);
  useImperativeHandle(cancelRef, () =>
    screen === "visibility" || rulesRequired
      ? () => visibilityRef.current?.()
      : back,
  );
  if (rulesRequired || (screen === "visibility" && !canPublish))
    return (
      <PostingRules
        controller={controller}
        active={active}
        ready={() => {
          allowPublication(true);
          requireRules(false);
        }}
        close={() => {
          show("people");
          requireRules(false);
        }}
        cancelRef={visibilityRef}
      />
    );
  if (screen === "visibility" && target.kind === "sharing")
    return (
      <ListSettingsEditor
        visibilityOnly
        listId={target.listId}
        controller={controller}
        active={active}
        busy={busy}
        setBusy={setBusy}
        cancelRef={visibilityRef}
        close={() => show("people")}
        removed={() => exit()}
      />
    );
  const invite = target.kind === "invitation";
  const data = typeof result === "object" ? result : null;
  async function save(change?: SharingChange) {
    if (request.current || !active || !data) return;
    const task = new AbortController();
    request.current = task;
    setBusy(true);
    warn("");
    notify("");
    const timer = setTimeout(() => task.abort(), 25000);
    try {
      if (target.kind === "invitation" && "invitedBy" in data) {
        const { role, hidden, invitedBy } = data;
        const joined = await controller.join(
          target.invitationId,
          { confirmed: true, role, hidden, invitedBy },
          task.signal,
        );
        if (!joined.listId)
          Alert.alert(
            tr("Invitation accepted", "Kutsu hyväksytty"),
            tr(
              "The list is hidden. You can open it when an admin makes it visible.",
              "Lista on piilotettu. Voit avata sen, kun ylläpitäjä palauttaa sen näkyviin.",
            ),
          );
        exit(joined.listId);
      } else if (target.kind === "sharing" && "members" in data && change) {
        await controller.manageSharing(target.listId, change, task.signal);
        if (
          change.action === "role" &&
          data.members.some((m) => m.id === change.membershipId && m.self)
        ) {
          exit();
          return;
        }
        if (change.action === "invite") {
          edit(undefined);
          select("pending");
          invitePage(1);
        }
        if (change.action === "remove" && data.members.length === 1)
          memberPage(Math.max(1, members - 1));
        if (change.action === "revoke" && data.invitations.length === 1)
          invitePage(Math.max(1, pending - 1));
        const message =
          change.action === "invite"
            ? tr(
                "Check the invitation status below.",
                "Tarkista kutsun tila alta.",
              )
            : t("Changes saved.");
        notify(message);
        AccessibilityInfo.announceForAccessibility(message);
      }
    } catch (cause) {
      const code = cause instanceof RequestError ? cause.code : "connection";
      if (code === "rules_required") {
        requireRules(true);
        return;
      }
      warn(
        postingErrorMessage(t, code) ??
          (code === "premium_required"
            ? tr(
                "The list owner needs Premium for this change.",
                "Listan omistajalla on oltava Premium tätä muutosta varten.",
              )
            : code === "rate_limited"
              ? tr(
                  "Too many changes. Try again later.",
                  "Liian monta muutosta. Yritä myöhemmin uudelleen.",
                )
              : code === "connection" || code === "server_error"
                ? tr(
                    "Couldn’t confirm the change. Check My lists or List access before retrying.",
                    "Muutosta ei voitu vahvistaa. Tarkista Omat listat tai Listan käyttöoikeudet ennen uutta yritystä.",
                  )
                : change?.action === "invite"
                  ? tr(
                      "Check the recipient and visibility. If there’s a pending invitation, cancel it before replacing it.",
                      "Tarkista vastaanottaja ja näkyvyys. Peru avoin kutsu ennen uuden lähettämistä.",
                    )
                  : tr(
                      "This invitation or access has changed. Check the latest details.",
                      "Kutsu tai käyttöoikeus on muuttunut. Tarkista ajantasaiset tiedot.",
                    )),
      );
    } finally {
      clearTimeout(timer);
      request.current = null;
      // Resuming the paused read rechecks access without blanking the form.
      setBusy(false);
    }
  }
  const title = invite
    ? t("List invitation")
    : screen === "share"
      ? tr("Share", "Jaa")
      : t("List access");
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.paper }}
      onAccessibilityEscape={back}
    >
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={styles.header}>
          <Button
            navigation
            compact
            kind="plain"
            icon="chevron.left"
            label={tr("Back", "Takaisin")}
            disabled={busy}
            onPress={back}
          />
          {busy && <Label kind="note">{tr("Saving…", "Tallennetaan…")}</Label>}
        </View>
        <ScrollView
          pointerEvents={busy ? "none" : "auto"}
          accessibilityElementsHidden={busy}
          key={screen}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={styles.content}
        >
          <Label kind="heading">{title}</Label>
          {!!error && <Label kind="error">{error}</Label>}
          {!!feedback && <Label kind="bold">{feedback}</Label>}
          {!result ? (
            <Label kind="note">{tr("Loading…", "Ladataan…")}</Label>
          ) : typeof result === "string" ? (
            <>
              <Label kind="error">
                {result === "offline"
                  ? tr("Check your connection.", "Tarkista verkkoyhteys.")
                  : invite
                    ? tr(
                        "Invitation unavailable. Sign in with the invited account or ask for a new invitation.",
                        "Kutsu ei ole saatavilla. Kirjaudu kutsutulla tilillä tai pyydä uusi kutsu.",
                      )
                    : tr(
                        "You no longer have access to these settings.",
                        "Et voi enää hallita tämän listan asetuksia.",
                      )}
              </Label>
              <Button label={t("Try again")} onPress={refresh} />
              {target.kind === "invitation" && result === "missing" && (
                <Button
                  label={tr("Switch account", "Vaihda tiliä")}
                  onPress={() =>
                    Alert.alert(
                      t("Sign out"),
                      tr(
                        "Sign in again with the invited account.",
                        "Kirjaudu uudelleen kutsutulla tilillä.",
                      ),
                      [
                        { text: t("Cancel"), style: "cancel" },
                        {
                          text: t("Sign out"),
                          onPress: () =>
                            void switchAccount(target.invitationId),
                        },
                      ],
                    )
                  }
                />
              )}
            </>
          ) : "invitedBy" in result ? (
            <Panel>
              <Row>
                <Label kind="title">@{result.invitedBy}</Label>
                <ReportMenu
                  kind="invitation"
                  targetId={result.id}
                  title={t("List invitation")}
                  username={result.invitedBy}
                  send={controller.report}
                  block={controller.changeBlock}
                  refresh={refresh}
                />
              </Row>
              <Label kind="bold">
                {result.role === "ADMIN" ? t("Admin") : t("Member")}
              </Label>
              <Label>
                {result.role === "ADMIN"
                  ? tr(
                      "You can edit the list and manage access, even while hidden.",
                      "Voit muokata listaa ja hallita käyttöoikeuksia myös listan ollessa piilotettu.",
                    )
                  : result.hidden
                    ? tr(
                        "The list is hidden. You can join now and open it when an admin makes it visible.",
                        "Lista on piilotettu. Voit liittyä nyt ja avata listan, kun ylläpitäjä palauttaa sen näkyviin.",
                      )
                    : tr(
                        "You can view the list and reserve wishes when reservations are enabled.",
                        "Näet listan ja voit varata toiveita, jos varaukset on sallittu.",
                      )}
              </Label>
              <Label kind="note">
                {tr("Expires", "Vanhenee")} ·{" "}
                {new Date(result.expiresAt).toLocaleDateString(t.locale)}
              </Label>
              {result.canAccept && (
                <Label kind="note">
                  {tr(
                    "We’ll notify the inviter when you accept.",
                    "Ilmoitamme kutsujalle, kun hyväksyt kutsun.",
                  )}
                </Label>
              )}
              {result.canAccept ? (
                <Button
                  kind="primary"
                  testID="accept-invitation"
                  label={tr("Accept invitation", "Hyväksy kutsu")}
                  onPress={() => void save()}
                />
              ) : (
                <Label>
                  {tr(
                    "The list owner needs Premium to enable acceptance.",
                    "Kutsun hyväksyminen edellyttää listan omistajan Premium-tilausta.",
                  )}
                </Label>
              )}
            </Panel>
          ) : (
            <>
              <Label kind="title">{result.title}</Label>
              {screen === "share" ? (
                <>
                  <Label>{t(listAccessLabels[result.access])}</Label>
                  <Button
                    kind="row"
                    icon="person.2"
                    label={t("List access")}
                    testID="list-access"
                    onPress={() => show("people")}
                  />
                  <ShareRecord
                    standalone
                    origin={origin}
                    locale={t.locale === "fi" ? "fi" : "en"}
                    target={{ kind: "list", listId: result.id, page: 1 }}
                    hidden={result.access === "HIDDEN"}
                  />
                </>
              ) : (
                <People
                  block={controller.changeBlock}
                  refresh={refresh}
                  data={result}
                  draft={draft}
                  edit={edit}
                  visibility={() => {
                    notify("");
                    warn("");
                    show("visibility");
                  }}
                  tab={tab}
                  select={select}
                  memberPage={memberPage}
                  invitePage={invitePage}
                  submit={(change) => void save(change)}
                />
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
