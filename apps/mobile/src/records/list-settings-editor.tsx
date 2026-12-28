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
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { postingErrorMessage } from "@/features/moderation/posting-rules";
import { listAccessLabels } from "@/features/wishlist/list-access";
import {
  settingsSave,
  type SettingsSave,
  type SettingsAction,
  type ListReview,
  type ListSettings,
} from "@/mobile-api/v1/records";
import { listThemes } from "@/features/premium/themes";
import { ThemeChoices } from "../theme-choices";
import { usePhotoPicker } from "./photo";
import { CoverField, Visibility, ReviewChanges } from "./list-controls";
import { RequestError } from "../auth/api";
import {
  Button,
  Field,
  Label,
  Panel,
  styles,
  useControls,
  useFormFields,
} from "../prototype/ui";
import { Picture, type Controller } from "./artwork";
import {
  changed,
  compareList,
  draftFor,
  keepEdits,
  needsReview,
  requiresPremium,
  saveFields,
  type Draft,
} from "./list-settings";

type Read = ListSettings | "offline" | "lost";

export function ListSettingsEditor({
  controller,
  listId,
  active,
  busy,
  setBusy,
  close,
  removed,
  cancelRef,
  visibilityOnly = false,
}: {
  visibilityOnly?: boolean;
  controller: Controller;
  listId: string;
  active: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  removed: () => void;
  cancelRef: Ref<() => void>;
}) {
  const { c, t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { height, fontScale } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const { bind, report, scrollRef } = useFormFields();
  const picker = usePhotoPicker();
  const [draft, edit] = useState<Draft>();
  const [error, setError] = useState("");
  const [pending, check] = useState<SettingsSave>();
  const [review, showReview] = useState<ListReview>();
  const task = useRef<AbortController | null>(null);
  const deletingList = useRef(false);
  const [result, setResult] = useState<Read>();
  const [revision, retry] = useState(0);
  function refresh() {
    setResult(undefined);
    retry((n) => n + 1);
  }
  const latest = typeof result === "object" ? result : undefined;
  const input = draft ?? (latest && draftFor(latest));
  const conflict = latest && draft && draft.base.version !== latest.version;
  const restricted = !!(
    latest &&
    input &&
    !latest.premiumActive &&
    requiresPremium(input)
  );
  const reviewing = review && !conflict ? review : undefined;
  const dirty = !!draft && changed(draft);
  const saved = t("Changes saved.");
  const lost = tr(
    "You can no longer edit this list.",
    "Et voi enää muokata tätä listaa.",
  );
  const unconfirmed = tr(
    "Your changes weren’t confirmed. Review your draft before saving again.",
    "Muutoksia ei vahvistettu. Tarkista luonnos ennen uutta tallennusta.",
  );

  const uncertain = tr(
    "Deletion wasn’t confirmed. Check My lists before trying again.",
    "Poistoa ei vahvistettu. Tarkista Omat listat ennen uutta yritystä.",
  );
  function finishDelete(confirmed: boolean) {
    removed();
    if (!confirmed) Alert.alert(uncertain);
    else
      AccessibilityInfo.announceForAccessibilityWithOptions(
        tr("List deleted.", "Lista poistettu."),
        { queue: true },
      );
  }
  useEffect(() => {
    if (!active) {
      task.current?.abort();
      task.current = null;
      setBusy(false);
    }
    return () => {
      task.current?.abort();
      showReview(undefined);
      setResult(undefined);
    };
  }, [active, setBusy]);
  const received = useEffectEvent((value: Read) => {
    if (!active || busy || task.current) return;
    // A suspended deletion may already have committed. Return to the
    // library instead of treating a missing list as a demotion.
    if (deletingList.current) {
      deletingList.current = false;
      finishDelete(false);
      return;
    }
    if (
      value === "offline" ||
      (draft && value !== "lost" && draft.base.version !== value.version)
    )
      showReview(undefined);
    setResult(value);
    if (value === "lost") {
      close();
      Alert.alert(lost);
    } else if (value !== "offline" && pending && draft) {
      const status = compareList(pending, draft.base, value);
      check(undefined);
      if (status === "saved") {
        close();
        AccessibilityInfo.announceForAccessibilityWithOptions(saved, {
          queue: true,
        });
      } else if (status === "original") Alert.alert(unconfirmed);
    }
  });
  // A background transition hides privileged text. Recheck access before
  // showing the draft again, and periodically while editing on screen.
  useEffect(() => {
    if (!active || busy) return;
    const readTask = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      timer = setTimeout(() => {
        readTask.abort();
        received("offline");
      }, 15000);
      try {
        const value = await controller.listSettings(listId, readTask.signal);
        if (readTask.signal.aborted) return;
        clearTimeout(timer);
        received(value);
        timer = setTimeout(read, 30000);
      } catch (error) {
        clearTimeout(timer);
        if (!readTask.signal.aborted)
          received(
            error instanceof RequestError && error.code === "not_found"
              ? "lost"
              : "offline",
          );
      }
    }
    void read();
    return () => {
      clearTimeout(timer);
      readTask.abort();
    };
  }, [controller, listId, active, busy, revision]);

  function cancel() {
    if (task.current) return;
    if (review) {
      showReview(undefined);
      return;
    }
    if (!dirty && !pending) {
      close();
      return;
    }
    Alert.alert(
      tr("Discard changes?", "Hylätäänkö muutokset?"),
      pending
        ? tr(
            "The save may have reached Wishlist. Closing won’t undo it.",
            "Muutokset on voitu jo tallentaa. Sulkeminen ei peru tallennusta.",
          )
        : tr(
            "Your unsaved edits will be lost.",
            "Tallentamattomat muutokset katoavat.",
          ),
      [
        { text: tr("Keep editing", "Jatka muokkausta"), style: "cancel" },
        { text: tr("Discard", "Hylkää"), style: "destructive", onPress: close },
      ],
    );
  }
  useImperativeHandle(cancelRef, () => cancel);

  function confirmDelete() {
    if (!latest || busy || conflict) return;
    Alert.alert(
      t("Delete list?"),
      tr(
        `Permanently delete “${latest.title}”, its wishes and reservations? Members, invitations and shared links will lose access. This can’t be undone.`,
        `Poistetaanko ”${latest.title}”, sen toiveet ja varaukset pysyvästi? Jäsenet menettävät pääsyn, eivätkä kutsut tai jaetut linkit enää toimi. Poistoa ei voi perua.`,
      ),
      [
        { text: t("Cancel"), style: "cancel" },
        {
          text: t("Delete list"),
          style: "destructive",
          onPress: () =>
            void submit({
              action: "delete",
              confirmed: true,
              version: latest.version,
            }),
        },
      ],
    );
  }
  function save() {
    if (!input || restricted) return;
    const parsed = settingsSave.safeParse(
      saveFields(input, reviewing?.confirmation),
    );
    if (!parsed.success) {
      const message = tr("Enter a title.", "Anna nimi.");
      setError(message);
      report("title", message);
      return;
    }
    if (!reviewing && needsReview(input)) {
      const { version, access, reservationsEnabled } = parsed.data;
      void submit({ action: "review", version, access, reservationsEnabled });
    } else void submit(parsed.data);
  }
  async function submit(data: SettingsAction) {
    if (!active || task.current || pending || !latest || conflict || !input)
      return;
    Keyboard.dismiss();
    const request = new AbortController();
    task.current = request;
    setBusy(true);
    if (data.action === "save") check(data);
    const deleting = data.action === "delete";
    deletingList.current = deleting;
    const timer = setTimeout(() => request.abort(), 30000);
    try {
      const reply = await controller.changeSettings(
        listId,
        data.action === "save" && input.cover
          ? { ...data, photo: input.cover }
          : data,
        request.signal,
      );
      if (request.signal.aborted) return;
      if (deleting) {
        finishDelete(true);
        return;
      }
      if (reply) {
        showReview(reply);
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        return;
      }
      close();
      AccessibilityInfo.announceForAccessibilityWithOptions(saved, {
        queue: true,
      });
    } catch (error) {
      if (request.signal.aborted) return;
      if (
        !(error instanceof RequestError) ||
        error.code === "connection" ||
        error.code === "server_error"
      ) {
        if (deleting) finishDelete(false);
        else if (data.action === "review")
          Alert.alert(
            tr(
              "Couldn’t load the review. Try again.",
              "Tarkistus ei onnistunut. Yritä uudelleen.",
            ),
          );
        return;
      }
      check(undefined);
      if (error.code === "not_found") {
        close();
        Alert.alert(lost);
        return;
      }
      if (error.code === "stale_version") {
        if (reviewing)
          Alert.alert(
            tr(
              "The list or its reservations changed. Review again before saving.",
              "Lista tai sen varaukset ovat muuttuneet. Tarkista muutokset uudelleen.",
            ),
          );
        return;
      }
      Alert.alert(
        postingErrorMessage(t, error.code) ??
          (error.code === "rate_limited"
            ? tr(
                "Too many attempts. Try again later.",
                "Liian monta yritystä. Yritä myöhemmin uudelleen.",
              )
            : error.code === "premium_required"
              ? tr(
                  "The list owner needs Premium for this change.",
                  "Muutos edellyttää listan omistajalta Premiumia.",
                )
              : tr(
                  "Check the fields and try a different photo or remove it.",
                  "Tarkista tiedot ja kokeile toista kuvaa tai poista kuva.",
                )),
      );
    } finally {
      clearTimeout(timer);
      if (task.current === request) {
        deletingList.current = false;
        if (data.action !== "review") showReview(undefined);
        task.current = null;
        setBusy(false);
        if (request.signal.aborted && deleting) finishDelete(false);
        else if (request.signal.aborted && data.action === "review")
          Alert.alert(
            tr(
              "Couldn’t load the review. Try again.",
              "Tarkistus ei onnistunut. Yritä uudelleen.",
            ),
          );
        else if (data.action !== "review") refresh();
      }
    }
  }
  const action = (
    <>
      {restricted && (
        <Label kind="error">
          {tr(
            "The list owner needs Premium for this change.",
            "Muutos edellyttää listan omistajalta Premiumia.",
          )}
        </Label>
      )}
      <Button
        kind="primary"
        testID={reviewing ? "confirm-settings" : "save-settings"}
        label={
          reviewing
            ? tr("Confirm changes", "Vahvista muutokset")
            : t("Save changes")
        }
        busy={busy}
        disabled={
          picker.picking ||
          !dirty ||
          !!pending ||
          !!conflict ||
          !latest ||
          restricted
        }
        onPress={save}
      />
    </>
  );
  const field = (key: "title" | "description") => ({
    ...bind(key),
    testID: `settings-${key}`,
    editable: !busy && !pending,
    value: input?.[key] ?? "",
    onChangeText: (value: string) => {
      if (input) {
        edit({ ...input, [key]: value });
        if (key === "title") setError("");
      }
    },
  });
  const show = active && input && latest;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1 }}
        onAccessibilityEscape={cancel}
      >
        <View style={styles.header}>
          <Button
            navigation
            compact
            kind="plain"
            label={t("Cancel")}
            disabled={busy}
            onPress={cancel}
          />
        </View>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={styles.content}
        >
          {show && reviewing ? (
            <>
              <ReviewChanges draft={input} review={reviewing} />
              {inline && action}
            </>
          ) : show ? (
            <>
              <Label kind="heading">
                {visibilityOnly ? t("List visibility") : t("List settings")}
              </Label>
              {conflict && latest && draft && (
                <Panel>
                  <Label kind="bold">
                    {tr("This list has changed", "Lista on muuttunut")}
                  </Label>
                  <Label kind="note">
                    {tr("Latest version", "Uusin versio")} ·{" "}
                    {t(listAccessLabels[latest.access])}
                  </Label>
                  <Label>{latest.title}</Label>
                  <Label kind="note">
                    {t(listThemes[latest.theme].name)} ·{" "}
                    {latest.reservationsEnabled
                      ? t("Reservations enabled")
                      : tr("Reservations off", "Varaukset pois")}
                  </Label>
                  {latest.image && (
                    <Picture
                      key={latest.image.id}
                      source={latest.image}
                      controller={controller}
                      size="listTile"
                    />
                  )}
                  {!!latest.description && <Label>{latest.description}</Label>}
                  <Button
                    label={tr("Keep my edits", "Säilytä muutokseni")}
                    onPress={() => edit(keepEdits(draft, latest))}
                  />
                  <Button
                    label={tr("Discard my edits", "Hylkää muutokseni")}
                    onPress={() => {
                      edit(undefined);
                      setError("");
                    }}
                  />
                </Panel>
              )}
              {visibilityOnly ? (
                <Label kind="title">{input.title}</Label>
              ) : (
                <>
                  <Field
                    {...field("title")}
                    label={t("Title")}
                    maxLength={200}
                    autoCorrect={false}
                    error={error}
                  />
                  {/* Rebuild the populated iOS text view at the new Dynamic Type size. */}
                  <Field
                    key={fontScale}
                    {...field("description")}
                    multiline
                    label={t("Description (optional)")}
                    maxLength={2000}
                  />
                </>
              )}
              <View
                pointerEvents={busy ? "none" : "auto"}
                accessibilityElementsHidden={busy}
                style={{ gap: 14 }}
              >
                <Visibility
                  showTitle={!visibilityOnly}
                  access={input.access}
                  saved={latest.visibility}
                  choose={(access) => edit({ ...input, access })}
                  enabled={input.reservationsEnabled}
                  enable={(reservationsEnabled) =>
                    edit({ ...input, reservationsEnabled })
                  }
                />
                {!visibilityOnly && (
                  <>
                    <Label kind="bold">
                      {t("Choose a theme for your list")}
                    </Label>
                    {!latest.premiumActive && (
                      <Label kind="note">
                        {tr(
                          "You can keep the current theme or choose Classic. Other themes need the list owner’s Premium plan.",
                          "Voit säilyttää nykyisen teeman tai valita Klassisen. Muut teemat edellyttävät listan omistajalta Premiumia.",
                        )}
                      </Label>
                    )}
                    <ThemeChoices
                      value={input.theme}
                      allowed={latest.premiumActive ? undefined : latest.theme}
                      choose={(theme) => edit({ ...input, theme })}
                    />
                    <CoverField
                      picker={picker}
                      controller={controller}
                      current={input.base.image}
                      selection={input.cover}
                      change={(cover) =>
                        edit((current) => ({ ...(current ?? input), cover }))
                      }
                    />
                    <Button
                      testID="delete-list"
                      kind="danger"
                      label={t("Delete list")}
                      disabled={picker.picking || busy || !!conflict}
                      onPress={confirmDelete}
                    />
                  </>
                )}
              </View>
              {inline && action}
            </>
          ) : result === "offline" ? (
            <>
              <Label kind="error">
                {pending
                  ? tr(
                      "Save not confirmed. Check the saved list before trying again.",
                      "Tallennusta ei vahvistettu. Tarkista tallennettu lista ennen uutta yritystä.",
                    )
                  : tr(
                      "Couldn’t load list settings.",
                      "Listan asetuksia ei voitu ladata.",
                    )}
              </Label>
              <Button label={t("Try again")} onPress={refresh} />
            </>
          ) : (
            <Label kind="note">{t("Loading editor…")}</Label>
          )}
        </ScrollView>
        {!inline && show && (
          <View style={[styles.action, { borderColor: c.border }]}>
            {action}
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
