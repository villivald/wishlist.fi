import { uuid } from "expo";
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
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { postingErrorMessage } from "@/features/moderation/posting-rules";
import type {
  WishAddress,
  WishCommand,
  WishReviewData,
} from "@/mobile-api/v1/wish-actions";
import { RequestError } from "../auth/api";
import {
  Button,
  Label,
  Panel,
  Toggle,
  styles,
  useControls,
} from "../prototype/ui";
import { Picture, type Controller } from "./artwork";
import { Editor } from "./editor";
import {
  matchesSave,
  rebaseWish,
  type EditCommand,
  type WishDraft,
  type WishTarget,
} from "./wish-edit";

type Command = WishCommand | EditCommand;
type Result = WishReviewData | "offline" | "lost";
export function WishManager({
  target,
  controller,
  active,
  busy,
  setBusy,
  close,
  finish,
  cancelRef,
}: {
  target: WishTarget;
  controller: Controller;
  active: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  finish: (target?: WishAddress | "list") => void;
  cancelRef: Ref<() => void>;
}) {
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { mode, listId, wishId } = target;
  const { fontScale, height } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const [result, receive] = useState<Result>();
  const [base, setBase] = useState<WishReviewData>();
  const [initial, seed] = useState<WishDraft>();
  const [selected, select] = useState<string[]>([]);
  const [revision, retry] = useState(0);
  const [requestId] = useState(() => uuid.v4());
  const draft = useRef<WishDraft>(undefined);
  const cancelEditor = useRef<() => void>(null);
  const task = useRef<AbortController | null>(null);
  const pending = useRef<Command | undefined>(undefined);
  const current = typeof result === "object" ? result : undefined;
  const editing = mode === "edit";
  const conflict =
    editing && current && base && base.version !== current.version;
  const ready = !!current && active && !conflict;
  const transfer = mode === "copy" || mode === "move";
  const access = (value: WishReviewData["access"]) =>
    value === "HIDDEN"
      ? t("Hidden")
      : value === "PRIVATE"
        ? tr("Invited people", "Kutsutut")
        : t("Public");
  const actions = {
    edit: t("Edit wish"),
    copy: tr("Copy wish", "Kopioi toive"),
    move: t("Move wish"),
    hide: tr("Hide wish", "Piilota toive"),
    unhide: tr("Show wish", "Näytä toive"),
    fulfill: t("Mark as fulfilled"),
    reopen: t("Reopen wish"),
    delete: t("Delete wish"),
  };
  const title = actions[mode];
  const lost = tr(
    "This wish or your access has changed.",
    "Toive tai käyttöoikeutesi on muuttunut.",
  );
  const uncertain = tr(
    "The change wasn’t confirmed. Check the saved wish before trying again.",
    "Muutosta ei vahvistettu. Tarkista tallennettu toive ennen uutta yritystä.",
  );
  function confirmSuccess(destination?: WishAddress) {
    finish(
      mode === "delete" ? "list" : mode === "move" ? destination : undefined,
    );
    AccessibilityInfo.announceForAccessibilityWithOptions(
      mode === "delete"
        ? tr("Wish deleted.", "Toive poistettu.")
        : mode === "copy"
          ? tr("Wish copied.", "Toive kopioitu.")
          : mode === "move"
            ? tr("Wish moved.", "Toive siirretty.")
            : t("Changes saved."),
      { queue: true },
    );
  }
  function cancel() {
    if (task.current) return;
    if (editing && cancelEditor.current) cancelEditor.current();
    else close();
  }
  useImperativeHandle(cancelRef, () => cancel);
  const received = useEffectEvent((next: Result) => {
    if (!active || task.current) return;
    const last = pending.current;
    if (next === "offline") {
      receive(next);
      return;
    }
    pending.current = undefined;
    if (next === "lost") {
      if (last && (mode === "delete" || mode === "move")) finish("list");
      else close();
      Alert.alert(last ? uncertain : lost);
      return;
    }
    if (last?.action === "save" && base && matchesSave(last, base, next)) {
      confirmSuccess();
      return;
    }
    if (last) Alert.alert(uncertain);
    if (!editing && !transfer && base && base.version !== next.version) {
      close();
      if (!last) Alert.alert(lost);
      return;
    }
    if (!base) setBase(next);
    if (
      transfer &&
      current &&
      (next.version !== current.version ||
        JSON.stringify(next.destinations) !==
          JSON.stringify(current.destinations))
    ) {
      select([]);
      Alert.alert(
        tr(
          "Review the updated lists before continuing.",
          "Tarkista päivitetyt listat ennen jatkamista.",
        ),
      );
    }
    if (
      (mode === "hide" && next.hidden) ||
      (mode === "unhide" && !next.hidden) ||
      (mode === "fulfill" && next.fulfilled) ||
      (mode === "reopen" && !next.fulfilled)
    ) {
      close();
      if (!last) Alert.alert(lost);
      return;
    }
    receive(next);
  });
  useEffect(() => {
    if (!active) {
      task.current?.abort();
      task.current = null;
      setBusy(false);
    }
    return () => {
      task.current?.abort();
      receive(undefined);
      select([]);
    };
  }, [active, setBusy]);
  useEffect(() => {
    if (!active || busy) return;
    const read = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function review() {
      timer = setTimeout(() => {
        read.abort();
        received("offline");
      }, 15000);
      try {
        const value = await controller.reviewWish(
          { listId, wishId },
          mode === "copy" || mode === "move" ? mode : "manage",
          read.signal,
        );
        if (read.signal.aborted) return;
        clearTimeout(timer);
        received(value);
        timer = setTimeout(review, 30000);
      } catch (error) {
        clearTimeout(timer);
        if (!read.signal.aborted)
          received(
            error instanceof RequestError && error.code === "not_found"
              ? "lost"
              : "offline",
          );
      }
    }
    void review();
    return () => {
      clearTimeout(timer);
      read.abort();
    };
  }, [controller, listId, wishId, mode, revision, active, busy]);
  async function apply(input: Command) {
    if (task.current || !ready || busy) return;
    const write = new AbortController();
    task.current = write;
    pending.current = input;
    setBusy(true);
    const timer = setTimeout(() => write.abort(), 30000);
    try {
      const results = await controller.changeWish(
        { listId, wishId },
        input,
        write.signal,
      );
      if (task.current !== write) return;
      pending.current = undefined;
      confirmSuccess(results?.[0]);
    } catch (error) {
      if (task.current !== write) return;
      const code = error instanceof RequestError ? error.code : "connection";
      if (code === "connection" || code === "server_error") {
        receive(undefined);
        return;
      }
      pending.current = undefined;
      if (code === "not_found") {
        close();
        Alert.alert(lost);
        return;
      }
      if (code === "stale_version" || code === "unavailable") {
        receive(undefined);
        select([]);
        Alert.alert(
          tr(
            "Review the latest wish and list access before trying again.",
            "Tarkista toive ja listan käyttöoikeudet ennen uutta yritystä.",
          ),
        );
        return;
      }
      Alert.alert(
        postingErrorMessage(t, code) ??
          (code === "rate_limited"
            ? tr(
                "Please wait before trying again.",
                "Odota hetki ennen uutta yritystä.",
              )
            : tr(
                "Check the fields and try a different photo or remove it.",
                "Tarkista tiedot ja kokeile toista kuvaa tai poista kuva.",
              )),
      );
    } finally {
      clearTimeout(timer);
      if (task.current === write) {
        task.current = null;
        setBusy(false);
      }
    }
  }
  const chosen =
    current?.destinations.filter((item) => selected.includes(item.id)) ?? [];
  const label = (item: WishReviewData["destinations"][number]) =>
    [
      item.title,
      item.ownerUsername && `@${item.ownerUsername}`,
      access(item.access),
    ]
      .filter(Boolean)
      .join(" · ");
  function submit() {
    if (!current || mode === "edit") return;
    const confirmation = { version: current.version, confirmed: true as const };
    if (mode === "move" || mode === "copy") {
      const destinations = chosen.map((item): [string, typeof item.access] => [
        item.id,
        item.access,
      ]);
      Alert.alert(title, chosen.map(label).join("\n"), [
        { text: t("Cancel"), style: "cancel" },
        {
          text: title,
          onPress: () =>
            void apply(
              mode === "copy"
                ? { action: mode, ...confirmation, destinations, requestId }
                : { action: mode, ...confirmation, destinations },
            ),
        },
      ]);
    } else void apply({ ...confirmation, action: mode });
  }
  const reservedMove = mode === "move" && current?.reserved;
  const action = (
    <Button
      testID="confirm-wish"
      kind={mode === "delete" ? "danger" : "primary"}
      busy={busy}
      disabled={!!reservedMove || (transfer && !chosen.length)}
      label={
        mode === "copy"
          ? tr(
              `Copy to selected lists (${chosen.length})`,
              `Kopioi valituille listoille (${chosen.length})`,
            )
          : title
      }
      onPress={submit}
    />
  );
  const warning =
    mode === "delete"
      ? tr(
          "This permanently removes the wish, its photo, reservations and favorites.",
          "Toive, sen kuva, varaukset ja suosikkimerkinnät poistetaan pysyvästi.",
        )
      : mode === "hide" || mode === "fulfill"
        ? tr(
            "Only list admins will see this wish. Any active reservation will end.",
            "Vain listan ylläpitäjät näkevät toiveen. Mahdollinen varaus päättyy.",
          )
        : tr(
            "The list’s visibility still applies. Previous reservations will stay ended.",
            "Listan näkyvyys on edelleen voimassa. Aiemmat varaukset eivät palaudu.",
          );
  return (
    <>
      {editing && base && (
        <View style={{ flex: 1, display: ready && !busy ? "flex" : "none" }}>
          <Editor
            key={base.version}
            existing={{
              base,
              initial,
              remember: (value) => {
                draft.current = value;
              },
              save: (input) => void apply(input),
            }}
            active={ready}
            target={{ kind: "wish", listId }}
            privateOnly={false}
            close={close}
            controller={controller}
            cancelRef={cancelEditor}
          />
        </View>
      )}
      {(!editing || !ready || busy) && (
        <SafeAreaView
          style={{ flex: 1, backgroundColor: c.paper }}
          onAccessibilityEscape={cancel}
        >
          <View style={styles.header}>
            <Button
              label={t("Cancel")}
              kind="plain"
              compact
              navigation
              disabled={busy}
              onPress={cancel}
            />
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            <Label kind="heading">{title}</Label>
            {busy ? (
              <Label>{tr("Saving…", "Tallennetaan…")}</Label>
            ) : result === "offline" ? (
              <Panel>
                <Label>
                  {tr(
                    "Reconnect to check the latest wish.",
                    "Tarkista toive yhdistämällä verkkoon.",
                  )}
                </Label>
                <Button
                  label={t("Try again")}
                  onPress={() => retry((n) => n + 1)}
                />
              </Panel>
            ) : active && current ? (
              <>
                <Label kind="title">{current.title}</Label>
                <Label kind="note">
                  {current.listTitle} · {access(current.access)}
                </Label>
                {current.hidden && <Label>{t("Hidden")}</Label>}
                {current.fulfilled && <Label>{t("Fulfilled")}</Label>}
                {current.reserved && <Label>{t("Reserved")}</Label>}
                {conflict && base?.fields && current.fields ? (
                  <Panel>
                    <Label kind="bold">
                      {tr("This wish has changed", "Toive on muuttunut")}
                    </Label>
                    <Label>
                      {tr(
                        "Review the latest version. Keep only the fields you edited or load the saved wish.",
                        "Tarkista uusin versio. Säilytä vain muokkaamasi tiedot tai lataa tallennettu toive.",
                      )}
                    </Label>
                    {current.image && (
                      <Picture
                        source={current.image}
                        controller={controller}
                        size="wish"
                      />
                    )}
                    <Label>
                      {[
                        current.fields.description,
                        current.fields.externalUrl,
                        current.fields.price &&
                          `${current.fields.price} ${current.fields.currency}`,
                        current.fields.priority &&
                          `★ ${current.fields.priority}/5`,
                      ]
                        .filter(Boolean)
                        .join("\n")}
                    </Label>
                    <Button
                      label={tr("Keep my edits", "Säilytä muutokseni")}
                      onPress={() => {
                        if (base.fields && draft.current && current.fields)
                          seed(
                            rebaseWish(
                              base.fields,
                              draft.current,
                              current.fields,
                            ),
                          );
                        setBase(current);
                      }}
                    />
                    <Button
                      label={tr("Discard my edits", "Hylkää muutokseni")}
                      onPress={() => {
                        seed(undefined);
                        setBase(current);
                      }}
                    />
                  </Panel>
                ) : transfer ? (
                  <>
                    <Label>
                      {reservedMove
                        ? tr(
                            "End the reservation before moving this wish.",
                            "Lopeta varaus ennen toiveen siirtämistä.",
                          )
                        : mode === "copy"
                          ? tr(
                              "Choose one or more of your lists. Reservations and favorites stay with the original.",
                              "Valitse yksi tai useampi oma lista. Varaukset ja suosikit säilyvät alkuperäisellä toiveella.",
                            )
                          : tr(
                              "Choose one list you manage. Check who will see the wish.",
                              "Valitse yksi hallinnoimasi lista. Tarkista, kuka näkee toiveen.",
                            )}
                    </Label>
                    {!current.destinations.length && (
                      <Label>
                        {tr(
                          "Create another list first.",
                          "Luo ensin toinen lista.",
                        )}
                      </Label>
                    )}
                    {!reservedMove &&
                      current.destinations.map((item) =>
                        mode === "copy" ? (
                          <Toggle
                            key={item.id}
                            testID={`destination-${item.id}`}
                            label={label(item)}
                            value={selected.includes(item.id)}
                            onChange={(on) =>
                              select((old) =>
                                on
                                  ? [...old, item.id]
                                  : old.filter((id) => id !== item.id),
                              )
                            }
                          />
                        ) : (
                          <Button
                            key={item.id}
                            testID={`destination-${item.id}`}
                            label={label(item)}
                            selected={selected.includes(item.id)}
                            onPress={() => select([item.id])}
                          />
                        ),
                      )}
                  </>
                ) : (
                  <Label>{warning}</Label>
                )}
                {!editing && inline && action}
              </>
            ) : (
              <Label>
                {tr("Checking the wish…", "Tarkistetaan toivetta…")}
              </Label>
            )}
          </ScrollView>
          {!editing && ready && !inline && !busy && (
            <View style={[styles.action, { borderColor: c.border }]}>
              {action}
            </View>
          )}
        </SafeAreaView>
      )}
    </>
  );
}
