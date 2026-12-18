import { Image } from "expo-image";
import { useEffect, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  Text,
  TextInput,
  useColorScheme,
  View,
} from "react-native";
import type { Locale } from "@/i18n/config";
import { createText } from "@/i18n/text";
import { palettes, styles } from "../prototype/ui";
import type { deviceSession, State } from "./session";

type Controller = ReturnType<typeof deviceSession>;
const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

export function GoogleAction({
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
  const [options, setOptions] =
    useState<Awaited<ReturnType<Controller["googleOptions"]>>>(null);
  const [password, setPassword] = useState("");
  const theme = useColorScheme() === "dark" ? "dark" : "light";
  const c = palettes[theme];
  const t = createText(locale);
  useEffect(() => {
    if (!clientId) return;
    const abort = new AbortController();
    void controller
      .googleOptions(clientId, abort.signal)
      .then((result) => {
        if (!abort.signal.aborted) setOptions(result);
      })
      .catch(() => {
        if (!abort.signal.aborted) setOptions(null);
      });
    return () => abort.abort();
  }, [controller, state.session]);
  if (!options || !clientId) return null;
  const connect = !!options.account;
  if (options.account?.googleConnected && !options.account.hasPassword)
    return (
      <View style={{ gap: 10 }}>
        <Text
          accessibilityRole="header"
          style={[styles.text, styles.bold, { color: c.ink }]}
        >
          {t("Set a password")}
        </Text>
        <Text style={[styles.text, styles.body, { color: c.ink }]}>
          {t(
            "You use Google to sign in. You can also set a password using a secure link sent to your account email.",
          )}
        </Text>
        {passwordSetup}
        {state.busy && (
          <ActivityIndicator
            color={c.ink}
            accessibilityLabel={t("Please wait…")}
          />
        )}
      </View>
    );
  if (options.account?.googleConnected)
    return (
      <Text style={[styles.text, { color: c.ink }]}>
        {t("Google is connected to your account.")}
      </Text>
    );
  if (connect && !options.account?.hasPassword) return null;
  const disabled = !!state.busy || (connect && !password);
  const label = connect ? t("Connect Google") : t("Continue with Google");
  function submit() {
    if (!clientId || disabled) return;
    Keyboard.dismiss();
    void controller.google(
      clientId,
      connect
        ? { intent: "connect", locale, password }
        : { intent: "sign-in", locale },
    );
    setPassword("");
  }
  return (
    <View style={{ gap: 10 }}>
      {connect && (
        <>
          <Text style={[styles.text, styles.bold, { color: c.ink }]}>
            {t("Connect Google")}
          </Text>
          <Text style={[styles.text, { color: c.ink }]}>
            {t("Current password")}
          </Text>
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
          {state.busy && <ActivityIndicator color={c.ink} />}
        </>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={submit}
        style={({ pressed }) => [
          styles.button,
          {
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            backgroundColor: theme === "dark" ? "#131314" : "#fff",
            borderColor: theme === "dark" ? "#8e918f" : "#747775",
            opacity: disabled || pressed ? 0.65 : 1,
          },
        ]}
      >
        <Image
          source={require("../../../../public/google-g.png")}
          style={{ height: 20, width: 20 }}
          accessible={false}
        />
        <Text
          style={{
            fontWeight: "500",
            fontSize: 16,
            flexShrink: 1,
            color: theme === "dark" ? "#e3e3e3" : "#1f1f1f",
          }}
        >
          {label}
        </Text>
      </Pressable>
    </View>
  );
}
