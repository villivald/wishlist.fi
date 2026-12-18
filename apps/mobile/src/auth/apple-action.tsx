import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, Text, TextInput, useColorScheme, View } from "react-native";
import { createText } from "@/i18n/text";
import type { Locale } from "@/i18n/config";
import { palettes, styles } from "../prototype/ui";
import type { deviceSession, State } from "./session";

type Controller = ReturnType<typeof deviceSession>;
type Apple = typeof import("expo-apple-authentication");
export function AppleAction({
  controller,
  state,
  locale,
  passwordSetup,
}: {
  controller: Controller;
  state: State;
  locale: Locale;
  passwordSetup?: ReactNode;
}) {
  const [provider, setProvider] = useState<{
    apple: Apple;
    session: State["session"];
    action: Awaited<ReturnType<Controller["appleOptions"]>>;
  }>();
  const [password, setPassword] = useState("");
  const dark = useColorScheme() === "dark";
  const c = palettes[dark ? "dark" : "light"];
  const t = createText(locale);
  const fi = locale === "fi";
  useEffect(() => {
    if (process.env.EXPO_PUBLIC_APPLE_SIGN_IN !== "1") return;
    const abort = new AbortController();
    async function load() {
      const apple = await import("expo-apple-authentication");
      if (!(await apple.isAvailableAsync()) || abort.signal.aborted) return;
      const action = await controller.appleOptions(abort.signal);
      if (!abort.signal.aborted) {
        setPassword("");
        setProvider({ apple, action, session: state.session });
      }
    }
    void load().catch(() => {
      if (!abort.signal.aborted) setProvider(undefined);
    });
    return () => abort.abort();
  }, [controller, state.session]);
  if (
    !provider ||
    provider.session !== state.session ||
    provider.action === "none"
  )
    return null;
  const { apple, action } = provider;
  const text = [styles.text, styles.body, { color: c.ink }];
  if (action === "connected")
    return (
      <Text style={text}>
        {fi
          ? "Apple-tili on yhdistetty."
          : "Apple is connected to your account."}
      </Text>
    );
  if (action === "password-setup")
    return (
      <View style={{ gap: 10 }}>
        <Text
          accessibilityRole="header"
          style={[styles.text, styles.bold, { color: c.ink }]}
        >
          {t("Set a password")}
        </Text>
        <Text style={text}>
          {fi
            ? "Kirjaudut sisään Apple-tililläsi. Saat sähköpostitse linkin salasanan asettamista varten."
            : "You sign in with Apple. Set a password by email to use the same account on the website."}
        </Text>
        {passwordSetup}
      </View>
    );
  const connect = action === "connect";
  const disabled = state.busy || (connect && !password);
  function submit() {
    if (disabled) return;
    Keyboard.dismiss();
    void controller.apple(
      connect
        ? { intent: "connect", password, locale }
        : { intent: "sign-in", locale },
    );
    setPassword("");
  }
  return (
    <View style={{ gap: 10 }}>
      {connect && (
        <>
          <Text
            accessibilityRole="header"
            style={[styles.text, styles.bold, { color: c.ink }]}
          >
            {fi ? "Yhdistä Apple-tili" : "Connect Apple"}
          </Text>
          <Text style={text}>{t("Current password")}</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            accessibilityLabel={t("Current password")}
            textContentType="password"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            editable={!state.busy}
            style={[
              styles.text,
              styles.input,
              { borderColor: c.edge, color: c.ink, backgroundColor: c.surface },
            ]}
            onSubmitEditing={submit}
          />
        </>
      )}
      <View
        pointerEvents={disabled ? "none" : "auto"}
        accessibilityState={{ disabled: !!disabled }}
        style={{ opacity: disabled ? 0.55 : 1 }}
      >
        <apple.AppleAuthenticationButton
          buttonType={apple.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={
            dark
              ? apple.AppleAuthenticationButtonStyle.WHITE
              : apple.AppleAuthenticationButtonStyle.BLACK
          }
          cornerRadius={12}
          style={{ width: "100%", height: 52 }}
          onPress={submit}
        />
      </View>
    </View>
  );
}
