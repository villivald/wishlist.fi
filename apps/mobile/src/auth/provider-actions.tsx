import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Keyboard, View } from "react-native";
import type { Locale } from "@/i18n/config";
import { createText } from "@/i18n/text";
import { Button, Field, Label, Panel, useControls } from "../prototype/ui";
import type { Controller } from "../records/artwork";
import { RequestError } from "./api";
import { AppleAction } from "./apple-action";
import { GoogleAction } from "./google-action";
import type { State } from "./session";

const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
type Provider = "apple" | "google";

async function loadApple(controller: Controller, signal: AbortSignal) {
  if (process.env.EXPO_PUBLIC_APPLE_SIGN_IN !== "1") return;
  const apple = await import("expo-apple-authentication");
  if (!(await apple.isAvailableAsync()) || signal.aborted) return;
  const action = await controller.appleOptions(signal);
  if (action !== "none") return { apple, action };
}

async function loadGoogle(controller: Controller, signal: AbortSignal) {
  if (!clientId) return;
  const options = await controller.googleOptions(clientId, signal);
  if (!options) return;
  if (!options.account) return "sign-in";
  if (options.account.googleConnected) return "connected";
  if (options.account.hasPassword) return "connect";
}

// Keep the two checks independent. A slow provider must not block email or the other provider.
function useOption<T>(
  load: (controller: Controller, signal: AbortSignal) => Promise<T>,
  controller: Controller,
  session: State["session"],
) {
  const [revision, retry] = useState(0);
  const [result, setResult] = useState<{
    session: State["session"];
    option?: T;
    failed?: boolean;
  }>();
  useEffect(() => {
    const task = new AbortController();
    const timer = setTimeout(() => {
      task.abort();
      setResult({ session, failed: true });
    }, 15000);
    void load(controller, task.signal)
      .then((option) => {
        if (!task.signal.aborted) setResult({ session, option });
      })
      .catch((error: unknown) => {
        if (!task.signal.aborted)
          setResult({
            session,
            failed: !(
              error instanceof RequestError && error.code === "not_found"
            ),
          });
      })
      .finally(() => clearTimeout(timer));
    return () => {
      task.abort();
      clearTimeout(timer);
    };
  }, [controller, load, revision, session]);
  return {
    ...(result?.session === session ? result : undefined),
    retry: () => {
      setResult(undefined);
      retry((n) => n + 1);
    },
  };
}

export function ProviderActions({
  controller,
  state,
  locale,
  busy,
  beforeSignIn,
  reveal,
  feedback,
}: {
  controller: Controller;
  state: State;
  locale: Locale;
  busy: boolean;
  beforeSignIn?: () => void;
  reveal?: (y: number, animated: boolean) => void;
  feedback?: ReactNode;
}) {
  const t = createText(locale);
  const fi = locale === "fi";
  const { reduceMotion } = useControls();
  const { session } = state;
  const apple = useOption(loadApple, controller, session);
  const google = useOption(loadGoogle, controller, session);
  const [selection, select] = useState<{
    provider: Provider;
    session: State["session"];
  }>();
  const selected =
    selection?.session === session ? selection?.provider : undefined;
  function choose(provider?: Provider) {
    Keyboard.dismiss();
    controller.resetNotice();
    select(provider ? { provider, session } : undefined);
  }
  function action(
    provider: Provider,
    disabled: boolean,
    password?: string,
    clear?: () => void,
  ) {
    function submit() {
      if (disabled) return;
      Keyboard.dismiss();
      clear?.();
      if (!session) beforeSignIn?.();
      const input =
        password === undefined
          ? { intent: "sign-in" as const, locale }
          : { intent: "connect" as const, password, locale };
      if (provider === "apple") void controller.apple(input);
      else if (clientId) void controller.google(clientId, input);
    }
    if (provider === "apple" && apple.option)
      return (
        <AppleAction
          apple={apple.option.apple}
          disabled={disabled}
          submit={submit}
        />
      );
    if (provider === "google" && google.option)
      return (
        <GoogleAction
          label={t("Continue with Google")}
          disabled={disabled}
          submit={submit}
        />
      );
    return null;
  }

  const labels = {
    apple: fi ? "Yhdistä Apple-tili" : "Connect Apple",
    google: t("Connect Google"),
  };
  return (
    <>
      {!selected && feedback}
      {(["apple", "google"] as const).map((provider) => {
        const status =
          provider === "apple" ? apple.option?.action : google.option;
        if (status === "sign-in" && !session)
          return <Fragment key={provider}>{action(provider, busy)}</Fragment>;
        if (!session) return null;
        if (status === "connected" || status === "password-setup")
          return (
            <Label key={provider}>
              {provider === "google"
                ? t("Google is connected to your account.")
                : fi
                  ? "Apple-tili on yhdistetty."
                  : "Apple is connected to your account."}
            </Label>
          );
        if (status !== "connect") return null;
        return (
          <Button
            key={provider}
            icon={selected === provider ? "chevron.up" : "chevron.down"}
            label={labels[provider]}
            selected={selected === provider}
            disabled={busy}
            onPress={() => choose(selected === provider ? undefined : provider)}
          />
        );
      })}
      {selected && (
        <View
          key={selected}
          onLayout={({ nativeEvent }) =>
            reveal?.(nativeEvent.layout.y, !reduceMotion)
          }
        >
          <Connection
            title={labels[selected]}
            busy={busy}
            locale={locale}
            cancel={() => choose()}
            confirm={(disabled, password, clear) =>
              action(selected, disabled, password, clear)
            }
            feedback={feedback}
          />
        </View>
      )}
      {(apple.failed || google.failed) && (
        <Panel>
          <Label kind="error">
            {fi
              ? "Kaikkia kirjautumistapoja ei voitu ladata."
              : "Some sign-in options couldn’t load."}
          </Label>
          <Button
            label={t("Try again")}
            disabled={busy}
            onPress={() => {
              if (apple.failed) apple.retry();
              if (google.failed) google.retry();
            }}
          />
        </Panel>
      )}
    </>
  );
}

function Connection({
  title,
  locale,
  busy,
  cancel,
  confirm,
  feedback,
}: {
  title: string;
  locale: Locale;
  busy: boolean;
  cancel: () => void;
  confirm: (
    disabled: boolean,
    password: string,
    clear: () => void,
  ) => ReactNode;
  feedback: ReactNode;
}) {
  const t = createText(locale);
  const [password, setPassword] = useState("");
  const tooLong = password.length > 128;
  return (
    <Panel>
      <Label>
        {locale === "fi"
          ? "Vahvista yhdistäminen Wishlist-salasanallasi."
          : "Use your Wishlist password to confirm the connection."}
      </Label>
      <Field
        label={t("Current password")}
        accessibilityLabel={`${title}, ${t("Current password")}`}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        textContentType="password"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
        error={tooLong ? t("Use at most 128 characters") : undefined}
      />
      {!busy && feedback}
      {confirm(busy || !password || tooLong, password, () => setPassword(""))}
      <Button
        label={t("Cancel")}
        kind="plain"
        disabled={busy}
        onPress={cancel}
      />
    </Panel>
  );
}
