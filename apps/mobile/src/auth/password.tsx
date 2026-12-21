import {
  useEffect,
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
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { passwordChangeRequest } from "@/mobile-api/v1/contracts";
import {
  Button,
  Field,
  Label,
  Panel,
  styles,
  useControls,
  useFormFields,
} from "../prototype/ui";
import type { Controller } from "../records/artwork";
import type { State } from "./session";

export function PasswordAction({
  controller,
  busy,
  edit,
  setupLabel,
  waiting,
}: {
  controller: Controller;
  busy: boolean;
  edit: () => void;
  setupLabel: string;
  waiting: boolean;
}) {
  const { t } = useControls();
  const [action, setAction] = useState<
    Awaited<ReturnType<Controller["passwordAction"]>> | "failed"
  >();
  const [revision, retry] = useState(0);
  useEffect(() => {
    const task = new AbortController();
    const timer = setTimeout(() => {
      task.abort();
      setAction("failed");
    }, 15000);
    void controller
      .passwordAction(task.signal)
      .then((result) => {
        if (!task.signal.aborted) setAction(result);
      })
      .catch(() => {
        if (!task.signal.aborted) setAction("failed");
      })
      .finally(() => clearTimeout(timer));
    return () => {
      task.abort();
      clearTimeout(timer);
    };
  }, [controller, revision]);
  if (action === "none") return null;
  if (action === "failed")
    return (
      <Panel>
        <Label kind="error">
          {t.locale === "fi"
            ? "Salasana-asetuksia ei voitu ladata."
            : "Couldn’t load your password settings."}
        </Label>
        <Button
          label={t("Try again")}
          disabled={busy}
          onPress={() => {
            setAction(undefined);
            retry((n) => n + 1);
          }}
        />
      </Panel>
    );
  if (action === "setup")
    return (
      <Panel>
        <Label kind="bold">{t("Set a password")}</Label>
        <Label>
          {t.locale === "fi"
            ? "Avaa uusin sähköpostilinkki selaimessa. Voit jatkossakin kirjautua samalla tavalla kuin ennen."
            : "Open the latest email link in your browser. You can still use your existing sign-in method."}
        </Label>
        <Button
          label={setupLabel}
          disabled={busy || waiting}
          onPress={() => void controller.submit("password-setup", {})}
        />
      </Panel>
    );
  return (
    <Button
      kind="row"
      icon="key"
      label={action ? t("Change password") : t("Password")}
      disabled={!action || busy}
      onPress={edit}
    />
  );
}

type Key = "currentPassword" | "password" | "confirmPassword";

export function PasswordEditor({
  controller,
  state,
  cancelRef,
  close,
}: {
  controller: Controller;
  state: State;
  cancelRef: Ref<() => void>;
  close: () => void;
}) {
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { bind, scrollRef, report } = useFormFields();
  const draft = useRef({
    currentPassword: "",
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState<{ field: Key; message: string }>();
  const saved = state.notice === "password_changed";
  const wrong = state.notice === "incorrect_password";
  const busy = !!state.busy;
  const retryAt =
    state.limitedAction === "password" ? state.retryAt : undefined;
  const [elapsed, setElapsed] = useState<number>();
  const waiting = !!retryAt && elapsed !== retryAt;
  useEffect(() => {
    if (!retryAt) return;
    const timer = setTimeout(
      () => setElapsed(retryAt),
      Math.max(0, retryAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [retryAt]);
  const status = saved
    ? t("Password changed. Your other sessions have been signed out.")
    : waiting
      ? t("Too many attempts. Please try again later.")
      : state.notice === "invalid_request"
        ? t("Use 12–128 characters.")
        : "";
  useEffect(() => {
    if (saved)
      draft.current = {
        currentPassword: "",
        password: "",
        confirmPassword: "",
      };
    if (status) AccessibilityInfo.announceForAccessibility(status);
  }, [saved, status]);
  const incorrect = t("Incorrect current password");
  useEffect(() => {
    if (wrong) report("currentPassword", incorrect);
  }, [wrong, incorrect, report]);
  function cancel() {
    if (busy) return;
    if (saved || !Object.values(draft.current).some(Boolean)) return close();
    Alert.alert(
      tr("Discard changes?", "Hylätäänkö muutokset?"),
      tr(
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
  function submit() {
    if (busy || waiting || saved) return;
    const parsed = passwordChangeRequest.safeParse(draft.current);
    if (!parsed.success) {
      const fields = draft.current;
      const field: Key =
        !fields.currentPassword || fields.currentPassword.length > 128
          ? "currentPassword"
          : fields.password.length < 12 || fields.password.length > 128
            ? "password"
            : "confirmPassword";
      const message =
        field === "confirmPassword"
          ? t("Passwords do not match")
          : field === "password"
            ? t("Use 12–128 characters.")
            : fields.currentPassword
              ? t("Use at most 128 characters")
              : tr("Enter your current password.", "Anna nykyinen salasanasi.");
      setError({ field, message });
      report(field, message);
      return;
    }
    Keyboard.dismiss();
    setError(undefined);
    void controller.submit("password", parsed.data);
  }
  function field(key: Key, label: string) {
    return (
      <Field
        {...bind(key)}
        label={label}
        editable={!busy}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        textContentType={key === "currentPassword" ? "password" : "newPassword"}
        error={
          key === "currentPassword" && wrong
            ? incorrect
            : error?.field === key
              ? error.message
              : undefined
        }
        onChangeText={(value) => {
          draft.current[key] = value;
          setError(undefined);
          if (state.notice) controller.resetNotice();
        }}
        {...(key === "confirmPassword" && {
          onSubmitEditing: submit,
          returnKeyType: "done" as const,
        })}
      />
    );
  }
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
            label={saved ? tr("Done", "Valmis") : t("Cancel")}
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
          <Label kind="heading">{t("Change password")}</Label>
          {saved ? (
            <Panel>
              <Label>{status}</Label>
            </Panel>
          ) : (
            <>
              <Label>
                {tr(
                  "You’ll stay signed in on this iPhone. Your other devices will be signed out.",
                  "Pysyt kirjautuneena tässä iPhonessa. Muista laitteista kirjaudutaan ulos.",
                )}
              </Label>
              {field("currentPassword", t("Current password"))}
              {field("password", t("New password"))}
              <Label kind="note">{t("Use 12–128 characters.")}</Label>
              {field("confirmPassword", t("Confirm password"))}
              {!!status && <Label kind="error">{status}</Label>}
              <Button
                kind="primary"
                label={
                  waiting
                    ? tr(
                        `Try again after ${new Date(retryAt).toLocaleTimeString()}`,
                        `Yritä uudelleen klo ${new Date(retryAt).toLocaleTimeString()} jälkeen`,
                      )
                    : t("Save changes")
                }
                disabled={waiting}
                busy={busy}
                onPress={submit}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
