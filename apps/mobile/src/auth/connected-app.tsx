import { fetch as expoFetch } from "expo/fetch";
import { Image } from "expo-image";
import { useLocales } from "expo-localization";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState, useRef, type ComponentRef } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useColorScheme,
  View,
  type TextInputProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { resolveLocale, type Locale } from "@/i18n/config";
import { createText } from "@/i18n/text";
import {
  registrationRequest,
  verificationRequest,
  signInRequest,
  recoveryRequest,
} from "@/mobile-api/v1/contracts";
import { logos, palettes, styles } from "../prototype/ui";
import { useNavigation } from "../records/navigation";
import {
  listenForLinks,
  website,
  liveWebsite,
  type Arrival,
} from "../records/links";
import { promptForLink } from "../records/share";
import { Visitor } from "../records/visitor";
import { Workspace } from "../records/workspace";
import { createApi, type Action, type Failure, type OwnerMode } from "./api";
import { AppleAction } from "./apple-action";
import { GoogleAction } from "./google-action";
import { Challenge } from "./challenge";
import { deviceSession, type State } from "./session";
import { credentials } from "./storage";

type Form = "sessions" | "registration" | "recovery" | "verification";
const actions = {
  registration: "sign_up",
  recovery: "password_recovery",
  "verification/resend": "verification_resend",
} as const;

export function ConnectedApp({
  origin,
  ownerMode,
}: {
  origin: string;
  ownerMode?: OwnerMode;
}) {
  if (origin === liveWebsite && !ownerMode)
    throw new Error("Use the dedicated owner build");
  const [state, setState] = useState<State>({ status: "checking" });
  // Keep the draft mounted, hidden, during a brief session check. Credentials
  // and permission to show data still come only from the session controller.
  const [workspaceUser, setWorkspaceUser] =
    useState<NonNullable<State["session"]>["user"]>();
  const nav = useNavigation();
  const [arrival, setArrival] = useState<
    Arrival & { authenticate?: boolean }
  >();
  const [api] = useState(() => createApi(origin, expoFetch, ownerMode));
  useEffect(
    () => (ownerMode ? undefined : listenForLinks(setArrival)),
    [ownerMode],
  );
  const [controller] = useState(() =>
    deviceSession(api, credentials(origin), (next) => {
      if (next.status === "signingOut") setArrival(undefined);
      if (
        next.status === "signedOut" ||
        next.status === "signingOut" ||
        next.status === "locked"
      )
        nav.reset();
      if (next.status !== "checking") setWorkspaceUser(next.session?.user);
      setState(next);
    }),
  );
  const [locale, setLocale] = useState<Locale>(
    resolveLocale(useLocales()[0]?.languageCode ?? "en"),
  );
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    void controller.restore();
    const subscription = AppState.addEventListener("change", (next) => {
      setVisible(next === "active");
      if (next === "background") controller.suspend();
      if (next === "active") void controller.resume();
    });
    return () => {
      subscription.remove();
      controller.suspend();
    };
  }, [controller]);
  const expires = state.session?.expiresAt;
  useEffect(() => {
    if (!expires) return;
    const interval = setInterval(() => {
      if (Date.now() >= Date.parse(expires)) void controller.restore();
    }, 30000);
    return () => clearInterval(interval);
  }, [controller, expires]);

  const user = workspaceUser;
  const checking = state.status === "checking";
  const dismiss = () => setArrival(undefined);
  if (
    state.status === "signedOut" &&
    arrival &&
    !arrival.authenticate &&
    !state.busy
  ) {
    return (
      <Visitor
        key={JSON.stringify(arrival)}
        {...{ api, origin, arrival, visible }}
        close={dismiss}
        signIn={(target) => {
          setLocale(arrival.locale);
          setArrival({ ...arrival, target, authenticate: true });
        }}
      />
    );
  }
  const account = (
    <AccountScreen
      key={state.status}
      ownerMode={ownerMode}
      dismissLink={arrival && !user?.emailVerified ? dismiss : undefined}
      {...{ origin, state, controller, locale, setLocale, visible }}
    />
  );
  if (!user?.emailVerified) return account;
  return (
    <>
      {checking && account}
      <View
        style={{
          flex: 1,
          display: checking ? "none" : "flex",
          opacity: visible ? 1 : 0,
        }}
        accessibilityElementsHidden={!visible || checking}
      >
        <Workspace
          key={JSON.stringify([user.id, locale])}
          {...{
            user,
            origin,
            nav,
            locale,
            controller,
            account,
            visible,
            checking,
          }}
          ownerMode={ownerMode}
          arrival={arrival}
          consumeLink={dismiss}
          busy={!!state.busy}
        />
      </View>
    </>
  );
}

function useFormDraft() {
  const [initial, setInitial] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
    code: "",
  });
  const draft = useRef(initial);
  function clearSecrets() {
    draft.current = {
      ...draft.current,
      password: "",
      confirmPassword: "",
      code: "",
    };
    setInitial(draft.current);
  }
  function update(key: keyof typeof initial, value: string) {
    draft.current = { ...draft.current, [key]: value };
  }
  return { initial, clearSecrets, update, read: () => draft.current };
}

function AccountScreen({
  ownerMode,
  dismissLink,
  origin,
  state,
  controller,
  locale,
  setLocale,
  visible,
}: {
  origin: string;
  state: State;
  ownerMode?: OwnerMode;
  dismissLink?: () => void;
  controller: ReturnType<typeof deviceSession>;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  visible: boolean;
}) {
  const theme = useColorScheme() === "dark" ? "dark" : "light";
  const c = palettes[theme];
  const t = createText(locale);
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  const [mode, setMode] = useState<Form>("sessions");
  const { initial, clearSecrets, update, read } = useFormDraft();
  const [inputs] = useState(
    () => new Map<string, ComponentRef<typeof TextInput>>(),
  );
  const [validation, setValidation] = useState("");
  const [challenge, setChallenge] = useState<keyof typeof actions>();
  const [elapsed, setElapsed] = useState<number>();
  const waiting = (path: Action) =>
    state.limitedAction === path &&
    !!state.retryAt &&
    state.retryAt !== elapsed;
  const actionLabel = (path: Action, label: string) => {
    if (!waiting(path) || !state.retryAt) return label;
    const time = new Date(state.retryAt).toLocaleTimeString(
      locale === "fi" ? "fi-FI" : "en-GB",
    );
    return tr(`${label} after ${time}`, `${label} klo ${time} jälkeen`);
  };
  const session = state.session;
  const form = session ? "verification" : mode;
  const busy = state.busy || !!challenge;
  const title = {
    sessions: t("Sign in"),
    registration: t("Create account"),
    recovery: t("Reset password"),
    verification: t("Verify your email"),
  }[form];
  const notice = (code?: Failure) => {
    switch (code) {
      case undefined:
        return "";
      case "apple_canceled":
        return tr(
          "Apple sign-in was canceled. You can try again.",
          "Apple-kirjautuminen peruttiin. Voit yrittää uudelleen.",
        );
      case "apple_failed":
        return tr(
          "Apple sign-in failed. Try again or use email.",
          "Apple-kirjautuminen epäonnistui. Yritä uudelleen tai käytä sähköpostia.",
        );
      case "apple_link_required":
        return tr(
          "Sign in to your existing Wishlist account first. Then connect Apple in Account using your Wishlist password.",
          "Kirjaudu ensin nykyiselle Wishlist-tilillesi. Yhdistä sitten Apple-tili tiliasetuksissa Wishlist-salasanallasi.",
        );
      case "google_failed":
        return tr(
          "Google sign-in failed. Try again or use email.",
          "Google-kirjautuminen epäonnistui. Yritä uudelleen tai käytä sähköpostia.",
        );
      case "google_link_required":
        return t(
          "If you already have a Wishlist account, sign in with email first, then connect Google in account settings.",
        );
      case "incorrect_password":
        return t("Incorrect current password");
      case "google_canceled":
        return session
          ? t("Connecting Google was canceled. You can try again.")
          : t("Google sign-in was canceled. You can try again or use email.");
      case "not_found":
        return ownerMode
          ? tr(
              "Mobile access is unavailable. You can still use wishlist.fi in Safari.",
              "Mobiilikäyttö ei ole saatavilla. Voit silti käyttää wishlist.fi-sivustoa Safarissa.",
            )
          : tr("This item is unavailable.", "Kohde ei ole saatavilla.");
      case "invalid_credentials":
        return t("Incorrect email or password");
      case "invalid_code":
        return t(
          "This code is invalid or expired. Request a new code and try again.",
        );
      case "registration_failed":
        return t(
          "Unable to register with these details. Try signing in or recovering your password.",
        );
      case "challenge_failed":
        return t("Please complete the security check and try again.");
      case "rate_limited":
        return t("Too many attempts. Please try again later.");
      case "sent":
        return t("A new code has been sent. Check your inbox.");
      case "password-setup":
        return t(
          "If a new link can be sent, it will arrive at your account email. Use the latest link to set a password.",
        );
      case "recovery":
        return t(
          "If an account matches that email, you will receive a reset link.",
        );
      case "session_required":
        return tr(
          "Your session ended. Sign in again.",
          "Istuntosi päättyi. Kirjaudu uudelleen.",
        );
      case "local_only":
        return tr(
          "Signed out on this iPhone. We couldn’t confirm sign-out on the server.",
          "Kirjauduit ulos tästä iPhonesta. Uloskirjautumista palvelimelta ei voitu vahvistaa.",
        );
      case "storage":
        return tr(
          "Couldn’t update your saved sign-in. Unlock your iPhone and try again.",
          "Kirjautumistietojen päivitys ei onnistunut. Avaa iPhonen lukitus ja yritä uudelleen.",
        );
      default:
        return tr(
          "Couldn’t confirm the result. Check your connection and try again.",
          "Tulosta ei voitu vahvistaa. Tarkista yhteys ja yritä uudelleen.",
        );
    }
  };
  const message = validation || notice(state.notice);
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  useEffect(() => {
    const delay = (state.retryAt ?? 0) - Date.now();
    if (state.retryAt) {
      const timer = setTimeout(
        () => setElapsed(state.retryAt),
        Math.max(0, delay),
      );
      return () => clearTimeout(timer);
    }
  }, [state.retryAt]);
  function change(next: Form) {
    setMode(next);
    clearSecrets();
    setValidation("");
    controller.resetNotice();
  }
  function submit(path: Form | "verification/resend" = form, token?: string) {
    if (state.busy || waiting(path)) return;
    const fields = read();
    const data = { email: fields.email, password: fields.password };
    const parsed =
      path === "registration"
        ? registrationRequest.safeParse({
            ...data,
            username: fields.username,
            confirmPassword: fields.confirmPassword,
            locale,
            challenge: token ?? "",
          })
        : path === "verification"
          ? verificationRequest.safeParse({ code: fields.code })
          : path === "recovery"
            ? recoveryRequest.safeParse({
                email: fields.email,
                challenge: token ?? "",
              })
            : path === "verification/resend"
              ? { success: true as const, data: { challenge: token ?? "" } }
              : signInRequest.safeParse(data);
    controller.resetNotice();
    if (!parsed.success) {
      const name = String(parsed.error.issues[0]?.path[0]);
      const errors: Record<string, string> = {
        email: t("Enter a valid email address"),
        username: t("Use 2–40 letters, numbers, underscores, or hyphens."),
        confirmPassword: t("Passwords do not match"),
        code: t("Enter the eight-letter code"),
        password:
          path === "registration"
            ? t("Use 12–128 characters.")
            : fields.password
              ? t("Use at most 128 characters")
              : tr("Enter your password.", "Anna salasanasi."),
      };
      setValidation(errors[name] ?? title);
      inputs.get(name)?.focus();
      return;
    }
    setValidation("");
    Keyboard.dismiss();
    if (token === undefined && path !== "sessions" && path !== "verification") {
      setChallenge(path);
      return;
    }
    void controller.submit(path, parsed.data);
  }
  const button = (
    label: string,
    press: () => void,
    primary = false,
    disabled = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={press}
      style={({ pressed }) => [
        styles.button,
        {
          opacity: pressed || disabled ? 0.65 : 1,
          backgroundColor: primary ? "#ffd803" : "transparent",
          borderColor: primary ? "#292731" : c.edge,
        },
      ]}
    >
      <Text
        style={[
          styles.text,
          styles.bold,
          { color: primary ? "#292731" : c.ink, textAlign: "center" },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
  // Keep the native editor in charge of typing and AutoFill. Each form switch
  // remounts its inputs with only the fields we deliberately retained.
  const input = (
    key: keyof typeof initial,
    label: string,
    props: TextInputProps,
  ) => (
    <View style={{ gap: 6 }}>
      <Text style={[styles.text, { color: c.ink }]}>{label}</Text>
      <TextInput
        key={`${form}-${key}`}
        ref={(ref) => {
          if (ref) inputs.set(key, ref);
          else inputs.delete(key);
        }}
        accessibilityLabel={label}
        editable={!busy}
        defaultValue={initial[key]}
        autoCorrect={false}
        spellCheck={false}
        autoCapitalize="none"
        style={[
          styles.text,
          styles.input,
          { borderColor: c.edge, color: c.ink, backgroundColor: c.surface },
        ]}
        onChangeText={(value) => {
          update(key, value);
          setValidation("");
        }}
        {...props}
      />
    </View>
  );
  const feedback = message ? (
    <Text
      accessibilityRole="alert"
      style={[
        styles.text,
        styles.body,
        {
          color:
            state.notice === "sent" ||
            state.notice === "recovery" ||
            state.notice === "password-setup"
              ? c.ink
              : c.danger,
        },
      ]}
    >
      {message}
    </Text>
  ) : null;
  const logout = button(t("Sign out"), () => void controller.signOut());
  const loading = state.status === "checking" || state.status === "signingOut";
  return (
    <SafeAreaView
      edges={session?.user.emailVerified ? ["left", "right", "top"] : undefined}
      style={{ flex: 1, backgroundColor: c.paper }}
    >
      <StatusBar style={theme === "dark" ? "light" : "dark"} />
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, opacity: visible ? 1 : 0 }}
        accessibilityElementsHidden={!visible}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={false}
          contentContainerStyle={{
            padding: 22,
            gap: 18,
            width: "100%",
            maxWidth: 510,
            alignSelf: "center",
          }}
        >
          <View style={[styles.row, { justifyContent: "flex-start", gap: 18 }]}>
            <Image
              source={logos[theme]}
              style={{ width: 158, height: 32 }}
              contentFit="contain"
              accessible
              accessibilityLabel="Wishlist"
            />
            {button(
              tr("Suomi", "English"),
              () => setLocale(locale === "fi" ? "en" : "fi"),
              false,
              busy,
            )}
          </View>
          <Text style={[styles.text, styles.note, { color: c.muted }]}>
            {ownerMode
              ? origin === liveWebsite
                ? ownerMode === "read"
                  ? tr("wishlist.fi · Read only", "wishlist.fi · Vain luku")
                  : tr(
                      "wishlist.fi · Private lists",
                      "wishlist.fi · Yksityiset listat",
                    )
                : tr(
                    "Rehearsal · Test accounts only",
                    "Harjoitus · Vain testitileille",
                  )
              : tr(
                  "Development · Test accounts only",
                  "Kehitysversio · Vain testitileille",
                )}
          </Text>
          {loading ? (
            <ActivityIndicator
              color={c.ink}
              accessibilityLabel={tr(
                "Updating session",
                "Päivitetään istuntoa",
              )}
            />
          ) : state.status === "locked" ? (
            <>
              {feedback}
              {button(t("Try again"), () => void controller.restore(), true)}
              {logout}
            </>
          ) : (
            <>
              <Text
                accessibilityRole="header"
                style={[styles.heading, { fontSize: 35, color: c.ink }]}
              >
                {session?.user.emailVerified ? t("Account") : title}
              </Text>
              {dismissLink && (
                <>
                  <Text style={[styles.text, styles.note, { color: c.muted }]}>
                    {tr(
                      "After sign-in and verification, we’ll check this link again. Nothing is reserved yet.",
                      "Tarkistamme linkin uudelleen kirjautumisen ja vahvistuksen jälkeen. Mitään ei ole vielä varattu.",
                    )}
                  </Text>
                  {button(
                    tr("Forget this link", "Unohda linkki"),
                    dismissLink,
                    false,
                    busy,
                  )}
                </>
              )}
              {session && (
                <Text style={[styles.text, styles.bold, { color: c.ink }]}>
                  @{session.user.username}
                </Text>
              )}
              {!session?.user.emailVerified && (
                <>
                  {form === "verification" ? (
                    <>
                      <Text
                        style={[styles.text, styles.body, { color: c.muted }]}
                      >
                        {t("Enter the eight letters from your latest email.")}
                      </Text>
                      {input("code", t("Verification code"), {
                        textContentType: "oneTimeCode",
                        autoCapitalize: "characters",
                        onSubmitEditing: () => submit(),
                      })}
                    </>
                  ) : (
                    <>
                      {form === "registration" &&
                        input("username", t("Username"), {
                          textContentType: "none",
                        })}
                      {input("email", t("Email"), {
                        textContentType:
                          form === "sessions" ? "username" : "emailAddress",
                        keyboardType: "email-address",
                        onSubmitEditing: () =>
                          form === "recovery"
                            ? submit()
                            : inputs.get("password")?.focus(),
                      })}
                      {form !== "recovery" &&
                        input("password", t("Password"), {
                          secureTextEntry: true,
                          textContentType:
                            form === "registration"
                              ? "newPassword"
                              : "password",
                          onSubmitEditing: () =>
                            form === "sessions"
                              ? submit()
                              : inputs.get("confirmPassword")?.focus(),
                        })}
                      {form === "registration" && (
                        <>
                          <Text
                            style={[
                              styles.text,
                              styles.note,
                              { color: c.muted },
                            ]}
                          >
                            {t("Use 12–128 characters.")}
                          </Text>
                          {input("confirmPassword", t("Confirm password"), {
                            secureTextEntry: true,
                            textContentType: "newPassword",
                            onSubmitEditing: () => submit(),
                          })}
                        </>
                      )}
                    </>
                  )}
                  {feedback}
                  {challenge ? (
                    <>
                      <Challenge
                        url={`${origin}/api/v1/challenge?action=${actions[challenge]}&lang=${locale}`}
                        onResult={(token) => {
                          setChallenge(undefined);
                          if (token === undefined)
                            setValidation(
                              t(
                                "Please complete the security check and try again.",
                              ),
                            );
                          else submit(challenge, token);
                        }}
                      />
                      {button(t("Cancel"), () => setChallenge(undefined))}
                    </>
                  ) : (
                    <>
                      {state.busy && <ActivityIndicator color={c.ink} />}
                      {button(
                        actionLabel(
                          form,
                          form === "recovery"
                            ? t("Send reset link")
                            : form === "verification"
                              ? t("Verify email")
                              : title,
                        ),
                        () => submit(),
                        true,
                        busy || waiting(form),
                      )}
                      {!ownerMode && !session && form !== "recovery" && (
                        <>
                          <AppleAction
                            controller={controller}
                            state={state}
                            locale={locale}
                          />
                          <GoogleAction
                            controller={controller}
                            state={state}
                            locale={locale}
                          />
                        </>
                      )}
                      {ownerMode ? null : session ? (
                        button(
                          actionLabel(
                            "verification/resend",
                            t("Send a new code"),
                          ),
                          () => submit("verification/resend"),
                          false,
                          busy || waiting("verification/resend"),
                        )
                      ) : form === "sessions" ? (
                        <>
                          {button(
                            t("Forgot your password?"),
                            () => change("recovery"),
                            false,
                            busy,
                          )}
                          {button(
                            t("Create account"),
                            () => change("registration"),
                            false,
                            busy,
                          )}
                        </>
                      ) : (
                        button(
                          t("Sign in"),
                          () => change("sessions"),
                          false,
                          busy,
                        )
                      )}
                    </>
                  )}
                </>
              )}
              {!ownerMode && session?.user.emailVerified && (
                <>
                  {[AppleAction, GoogleAction].map((Provider) => (
                    <Provider
                      key={Provider === AppleAction ? "apple" : "google"}
                      controller={controller}
                      state={state}
                      locale={locale}
                      passwordSetup={button(
                        actionLabel(
                          "password-setup",
                          t("Send password setup link"),
                        ),
                        () => void controller.submit("password-setup", {}),
                        false,
                        busy || waiting("password-setup"),
                      )}
                    />
                  ))}
                  {feedback}
                </>
              )}
              {!ownerMode &&
                website(origin) !== liveWebsite &&
                !dismissLink &&
                (session?.user.emailVerified || form === "sessions") &&
                button(
                  tr("Open test link", "Avaa testilinkki"),
                  () => promptForLink(origin, locale),
                  false,
                  busy,
                )}
              {session && logout}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
