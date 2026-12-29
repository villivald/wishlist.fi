import { AccountDeletion } from "./deletion";
import { Help } from "./help";
import { fetch as expoFetch } from "expo/fetch";
import { Image } from "expo-image";
import { useLocales } from "expo-localization";
import { StatusBar } from "expo-status-bar";
import {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type ComponentRef,
} from "react";
import {
  AccessibilityInfo,
  Alert,
  ActivityIndicator,
  AppState,
  Appearance,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Settings,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
  type TextInputProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { resolveLocale, type Locale } from "@/i18n/config";
import { createText } from "@/i18n/text";
import {
  registrationRequest,
  verificationRequest,
  signInRequest,
  recoveryRequest,
} from "@/mobile-api/v1/contracts";
import {
  Avatar,
  Button,
  Choices,
  Email,
  Label,
  Panel,
  logos,
  palettes,
  styles,
  useControls,
  useHeadingSize,
} from "../prototype/ui";

import {
  listenForLinks,
  website,
  liveWebsite,
  type Arrival,
} from "../records/links";
import { GuestHost, useOpenGuest } from "../records/guest-view";
import { promptForLink } from "../records/share";
import { Visitor, type Entry } from "../records/visitor";
import type { Navigation } from "../records/navigation";
import type { AccountSettings } from "./account-profile";
import { unbindInbox } from "../records/shared-draft";
import { Workspace } from "../records/workspace";
import { createApi, type Action, type Failure, type OwnerMode } from "./api";
import { ProviderActions } from "./provider-actions";
import { Challenge } from "./challenge";
import { deviceSession, type State } from "./session";
import { credentials } from "./storage";
import { devicePreferences, type DeviceAppearance } from "./device-preferences";
import { PasswordAction } from "./password";
import { BlockedAccounts } from "./blocked-accounts";
import { EmailLanguage } from "./email-language";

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
  const [api] = useState(() => createApi(origin, expoFetch, ownerMode));
  return (
    <GuestHost api={api}>
      <ConnectedScreens api={api} origin={origin} ownerMode={ownerMode} />
    </GuestHost>
  );
}
function ConnectedScreens({
  origin,
  ownerMode,
  api,
}: {
  origin: string;
  ownerMode?: OwnerMode;
  api: ReturnType<typeof createApi>;
}) {
  const [state, setState] = useState<State>({ status: "checking" });
  // Keep the draft mounted, hidden, during a brief session check. Credentials
  // and permission to show data still come only from the session controller.
  const [workspaceUser, setWorkspaceUser] =
    useState<NonNullable<State["session"]>["user"]>();
  const language = useLocales()[0]?.languageCode;
  const [preferences] = useState(() =>
    ownerMode && ownerMode !== "daily"
      ? undefined
      : devicePreferences(Settings),
  );
  const [initial] = useState(
    () =>
      preferences?.load(language) ?? {
        locale: resolveLocale(language),
        appearance: "auto" as const,
      },
  );
  const [appearance, setAppearance] = useState<DeviceAppearance>(
    initial.appearance,
  );
  const [locale, setLocale] = useState<Locale>(initial.locale);
  useLayoutEffect(() => {
    Appearance.setColorScheme(appearance);
  }, [appearance]);
  function chooseLanguage(value: Locale) {
    preferences?.language(value);
    setLocale(value);
  }
  const [arrival, setArrival] = useState<Arrival>();
  const [entry, setEntry] = useState<Entry>();
  useEffect(
    () =>
      ownerMode
        ? undefined
        : listenForLinks(setArrival, () => {
            Alert.alert(
              locale === "fi"
                ? "Linkkiä ei voitu avata"
                : "Couldn’t open this link",
              locale === "fi"
                ? "Tarkista linkki tai avaa se selaimessa."
                : "Check the link or open it in your browser.",
            );
          }),
    [ownerMode, locale],
  );
  const [controller] = useState(() =>
    deviceSession(api, credentials(origin), (next) => {
      if (next.status === "signingOut" || next.status === "locked") {
        setArrival((link) =>
          next.status === "signingOut" &&
          (link?.target.kind === "invitation" || link?.target.kind === "group")
            ? link
            : undefined,
        );
        setEntry(undefined);
      }
      if (
        !ownerMode &&
        next.status === "signedOut" &&
        (next.notice === "session_required" || next.notice === "local_only")
      ) {
        setEntry({ mode: "sessions" });
      }
      if (next.status === "signedOut" && next.notice === "account_deleted") {
        setArrival(undefined);
        setEntry({ mode: "sessions" });
      }
      if (
        next.status === "signedOut" ||
        next.status === "signingOut" ||
        (next.status === "signedIn" && !next.session?.user.emailVerified)
      )
        unbindInbox();
      if (next.status !== "checking") setWorkspaceUser(next.session?.user);
      setState(next);
    }),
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
  function cancelEntry() {
    setEntry(undefined);
    controller.resetNotice();
  }
  const account = (
    nav?: Navigation,
    forget?: () => void,
    settings?: AccountSettings,
  ) => (
    <AccountScreen
      key={state.status}
      nav={nav}
      appearance={appearance}
      chooseAppearance={(value) => {
        preferences?.appearance(value);
        setAppearance(value);
      }}
      ownerMode={ownerMode}
      dismissLink={forget}
      settings={settings}
      initialMode={!nav ? entry?.mode : undefined}
      cancelEntry={entry && !nav && !checking ? cancelEntry : undefined}
      setLocale={chooseLanguage}
      {...{ origin, state, controller, locale, visible }}
    />
  );
  if (!user?.emailVerified) {
    if (
      ownerMode ||
      state.status === "locked" ||
      state.status === "signingOut" ||
      (checking && !user)
    )
      return account();
    return (
      <Visitor
        {...{
          api,
          origin,
          locale,
          arrival,
          entry,
          account,
          cancel: cancelEntry,
        }}
        unverified={!!user}
        busy={!!state.busy || checking}
        visible={visible && !checking}
        start={setEntry}
        signOut={() => void controller.signOut()}
        consumeLink={() => {
          setEntry(undefined);
          dismiss();
        }}
      />
    );
  }
  return (
    <>
      <View
        pointerEvents={visible && !checking ? "auto" : "none"}
        style={{
          flex: 1,
          opacity: visible && !checking ? 1 : 0,
        }}
        accessibilityElementsHidden={!visible || checking}
      >
        <Workspace
          key={user.id}
          first={entry?.target}
          {...{
            user,
            origin,
            locale,
            controller,
            visible,
            checking,
          }}
          account={(nav, settings) => account(nav, undefined, settings)}
          ownerMode={ownerMode}
          arrival={arrival}
          consumeLink={dismiss}
          sessionState={state}
        />
      </View>
      {checking && (
        <View style={{ position: "absolute", inset: 0 }}>{account()}</View>
      )}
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

function ProfilePanel({
  card: { profile, portrait, retry },
  username,
  busy,
  editProfile,
}: Pick<AccountSettings, "card" | "editProfile"> & {
  username: string;
  busy: boolean;
}) {
  const { width, fontScale } = useWindowDimensions();
  const stack = width / fontScale < 330;
  const name = profile?.name || profile?.username || username;
  const { t } = useControls();
  return (
    <Panel tone={1}>
      <View style={stack ? { gap: 10 } : styles.split}>
        {profile?.image && portrait ? (
          <Image
            source={portrait}
            style={{ width: 68, height: 68, borderRadius: 34 }}
            accessible
            accessibilityLabel={profile.image.alt}
            cachePolicy="none"
          />
        ) : (
          <Avatar size={68} name={name} />
        )}
        <View style={stack ? { gap: 4 } : styles.copy}>
          <Label kind="title">
            {profile?.name || `@${profile?.username ?? username}`}
          </Label>
          {!!profile?.name && <Label kind="note">@{profile.username}</Label>}
          {profile && <Email address={profile.email} />}
        </View>
      </View>
      {!!profile?.description && <Label>{profile.description}</Label>}
      {editProfile && (
        <Button
          icon="pencil"
          testID="edit-profile"
          disabled={busy || !profile}
          label={t("Edit profile")}
          onPress={() => {
            if (profile) editProfile(profile);
          }}
        />
      )}
      {profile === null && (
        <>
          <Label kind="error">
            {t.locale === "fi"
              ? "Profiilin lataus epäonnistui."
              : "Couldn’t load your profile."}
          </Label>
          <Button label={t("Try again")} onPress={retry} />
        </>
      )}
    </Panel>
  );
}

function AccountScreen({
  nav,
  settings,
  appearance,
  chooseAppearance,
  ownerMode,
  dismissLink,
  initialMode,
  cancelEntry,
  origin,
  state,
  controller,
  locale,
  setLocale,
  visible,
}: {
  origin: string;
  state: State;
  nav?: Navigation;
  settings?: AccountSettings;
  appearance: DeviceAppearance;
  chooseAppearance: (value: DeviceAppearance) => void;
  ownerMode?: OwnerMode;
  dismissLink?: () => void;
  initialMode?: Entry["mode"];
  cancelEntry?: () => void;
  controller: ReturnType<typeof deviceSession>;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  visible: boolean;
}) {
  const openGuest = useOpenGuest();
  const { editProfile, editPassword } = settings ?? {};
  const insets = useSafeAreaInsets();
  const headingSize = useHeadingSize();
  const back = nav?.back;
  const leave = back ?? cancelEntry;
  const section =
    nav?.current.kind === "account" ? nav.current.section : undefined;
  const theme = useColorScheme() === "dark" ? "dark" : "light";
  const c = palettes[theme];
  const t = createText(locale);
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  const [help, showHelp] = useState(false);
  const [mode, setMode] = useState<Form>(initialMode ?? "sessions");
  const { initial, clearSecrets, update, read } = useFormDraft();
  const [inputs] = useState(
    () => new Map<string, ComponentRef<typeof TextInput>>(),
  );
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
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
      case "account_deleted":
        return t("Your account has been deleted.");
      case "deletion_uncertain":
        return tr(
          "We couldn’t confirm deletion. Check your sign-in before trying again.",
          "Poistoa ei voitu vahvistaa. Tarkista kirjautumisesi ennen uutta yritystä.",
        );
      case "apple_canceled":
        if (session)
          return tr(
            "Connecting Apple was canceled. You can try again.",
            "Apple-tilin yhdistäminen peruttiin. Voit yrittää uudelleen.",
          );
        return tr(
          "Apple sign-in was canceled. You can try again.",
          "Apple-kirjautuminen peruttiin. Voit yrittää uudelleen.",
        );
      case "apple_failed":
        if (session)
          return tr(
            "Couldn’t connect Apple. Check your account settings and try again.",
            "Apple-tilin yhdistäminen epäonnistui. Tarkista tiliasetuksesi ja yritä uudelleen.",
          );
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
        if (session) return t("Could not connect Google. Please try again.");
        return tr(
          "Google sign-in failed. Try again or use email.",
          "Google-kirjautuminen epäonnistui. Yritä uudelleen tai käytä sähköpostia.",
        );
      case "google_link_required":
        return t(
          "If you already have a Wishlist account, sign in with email first, then connect Google in account settings.",
        );
      case "password_changed":
        return t("Password changed. Your other sessions have been signed out.");
      case "provider_uncertain":
        return tr(
          "We couldn’t confirm the connection. Check your sign-in, then review Profile and settings.",
          "Yhdistämistä ei voitu vahvistaa. Tarkista kirjautuminen ja avaa sitten Profiili ja asetukset.",
        );
      case "password_uncertain":
        return tr(
          "We couldn’t confirm the password change. Check your sign-in. If your session ended, try the new password.",
          "Salasanan vaihtoa ei voitu vahvistaa. Tarkista kirjautuminen. Jos istuntosi päättyi, kokeile uutta salasanaa.",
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
      case "text_rejected":
        return t(
          "Check the wording and remove threats, harassment, private details or spam.",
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
  const foreground = !nav || nav.current === nav.stack.at(-1);
  useEffect(() => {
    if (foreground && message)
      AccessibilityInfo.announceForAccessibility(message);
  }, [foreground, message]);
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
      accessibilityLanguage={locale}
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
        accessibilityLanguage={locale}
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
      accessibilityLanguage={locale}
      style={[
        styles.text,
        styles.body,
        {
          color:
            state.notice === "account_deleted" ||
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
  const preferenceTitle = tr("Language and appearance", "Kieli ja ulkoasu");
  const logout = back ? (
    <Button
      kind="plain"
      icon="rectangle.portrait.and.arrow.right"
      label={t("Sign out")}
      onPress={() =>
        Alert.alert(
          t("Sign out"),
          tr(
            "Sign out on this iPhone?",
            "Kirjaudutaanko ulos tällä iPhonella?",
          ),
          [
            { text: t("Cancel"), style: "cancel" },
            {
              text: t("Sign out"),
              style: "destructive",
              onPress: () => void controller.signOut(),
            },
          ],
        )
      }
      disabled={busy}
    />
  ) : (
    button(t("Sign out"), () => void controller.signOut())
  );
  const loading = state.status === "checking" || state.status === "signingOut";
  return (
    <View
      onAccessibilityEscape={!busy && visible ? leave : undefined}
      style={{
        flex: 1,
        backgroundColor: c.paper,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
        paddingBottom: session?.user.emailVerified ? 0 : insets.bottom,
      }}
    >
      <StatusBar style={theme === "dark" ? "light" : "dark"} />
      {leave && (
        <View style={styles.header}>
          <Button
            navigation
            compact
            kind="plain"
            icon="chevron.left"
            label={tr("Back", "Takaisin")}
            disabled={busy}
            onPress={leave}
          />
        </View>
      )}
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, opacity: visible ? 1 : 0 }}
        accessibilityElementsHidden={!visible}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={false}
          contentContainerStyle={
            back
              ? styles.content
              : {
                  padding: 22,
                  gap: 18,
                  width: "100%",
                  maxWidth: 510,
                  alignSelf: "center",
                }
          }
        >
          {!back && (
            <View
              style={[styles.row, { justifyContent: "flex-start", gap: 18 }]}
            >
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
          )}
          {(!back || ownerMode) && (
            <Text style={[styles.text, styles.note, { color: c.muted }]}>
              {ownerMode
                ? origin === liveWebsite
                  ? ownerMode === "daily"
                    ? tr(
                        "wishlist.fi · Live data",
                        "wishlist.fi · Oikeat tiedot",
                      )
                    : ownerMode === "read"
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
          )}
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
              {button(
                state.notice === "deletion_uncertain" ||
                  state.notice === "password_uncertain" ||
                  state.notice === "provider_uncertain"
                  ? tr("Check sign-in", "Tarkista kirjautuminen")
                  : t("Try again"),
                () => void controller.restore(),
                true,
              )}
              {logout}
            </>
          ) : (
            <>
              {back ? (
                <Label kind="heading">
                  {section === "help"
                    ? t("Help and information")
                    : section === "deletion"
                      ? t("Delete your account")
                      : section === "blocks"
                        ? t("Blocked accounts")
                        : section === "preferences"
                          ? preferenceTitle
                          : section === "profile"
                            ? t("Profile and settings")
                            : t("Account")}
                </Label>
              ) : (
                <Text
                  accessibilityRole="header"
                  accessibilityLanguage={locale}
                  style={[
                    styles.heading,
                    { fontSize: headingSize, color: c.ink },
                  ]}
                >
                  {session?.user.emailVerified ? t("Account") : title}
                </Text>
              )}
              {dismissLink && (
                <>
                  <Text style={[styles.text, styles.note, { color: c.muted }]}>
                    {tr(
                      "After sign-in and verification, we’ll check this link again. You’ll decide whether to continue.",
                      "Tarkistamme linkin uudelleen kirjautumisen ja vahvistuksen jälkeen. Päätät itse, jatkatko.",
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
              {session && settings && (!section || section === "profile") && (
                <ProfilePanel
                  card={settings.card}
                  username={session.user.username}
                  busy={!!busy}
                  editProfile={section === "profile" ? editProfile : undefined}
                />
              )}
              {session && nav && !section && (
                <>
                  {!ownerMode && (
                    <Button
                      kind="row"
                      icon="person.crop.circle"
                      disabled={busy}
                      label={t("Profile and settings")}
                      onPress={() => nav.settings("profile")}
                    />
                  )}
                  <Button
                    kind="row"
                    icon="globe"
                    label={preferenceTitle}
                    disabled={busy}
                    onPress={() => nav.settings("preferences")}
                  />
                  {(!ownerMode || ownerMode === "daily") &&
                    session.user.emailVerified && (
                      <Button
                        kind="row"
                        icon="person.crop.circle.badge.minus"
                        testID="blocked-accounts"
                        label={t("Blocked accounts")}
                        disabled={busy}
                        onPress={() => nav.settings("blocks")}
                      />
                    )}
                  {!ownerMode && session.user.emailVerified && (
                    <>
                      <Button
                        kind="row"
                        icon="questionmark.circle"
                        label={t("Help and information")}
                        testID="account-help"
                        disabled={busy}
                        onPress={() => nav.settings("help")}
                      />
                      <Button
                        kind="row"
                        icon="trash"
                        label={t("Delete account")}
                        testID="account-deletion"
                        disabled={busy}
                        onPress={() => {
                          controller.resetNotice();
                          nav.settings("deletion");
                        }}
                      />
                    </>
                  )}
                </>
              )}
              {(!ownerMode || ownerMode === "daily") &&
                session?.user.emailVerified &&
                section === "blocks" && (
                  <BlockedAccounts controller={controller} />
                )}
              {section === "help" && !ownerMode && <Help />}
              {section === "deletion" &&
                !ownerMode &&
                session?.user.emailVerified &&
                back && (
                  <AccountDeletion
                    controller={controller}
                    state={state}
                    back={back}
                  />
                )}
              {section === "preferences" && (
                <>
                  <Label kind="bold">{tr("Language", "Kieli")}</Label>
                  <Choices
                    items={[
                      ["en", "English"],
                      ["fi", "Suomi"],
                    ]}
                    selected={locale}
                    choose={setLocale}
                  />
                  <Label kind="bold">{tr("Appearance", "Ulkoasu")}</Label>
                  <Choices
                    items={[
                      ["auto", tr("System", "Laite")],
                      ["light", tr("Light", "Vaalea")],
                      ["dark", tr("Dark", "Tumma")],
                    ]}
                    selected={appearance}
                    choose={chooseAppearance}
                  />
                  <Label kind="note">
                    {ownerMode && ownerMode !== "daily"
                      ? tr(
                          "These choices apply until you restart the app.",
                          "Valinnat ovat voimassa sovelluksen uudelleenkäynnistykseen asti.",
                        )
                      : tr(
                          "These choices apply to this iPhone, even after you sign out.",
                          "Nämä valinnat säilyvät tässä iPhonessa myös uloskirjautumisen jälkeen.",
                        )}
                  </Label>
                  {!ownerMode && session?.user.emailVerified && (
                    <EmailLanguage
                      controller={controller}
                      initial={session.user.locale}
                    />
                  )}
                </>
              )}
              {session && !back && (
                <Text style={[styles.text, styles.bold, { color: c.ink }]}>
                  @{session.user.username}
                </Text>
              )}
              {!session?.user.emailVerified && !section && (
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
                          <ProviderActions
                            controller={controller}
                            state={state}
                            locale={locale}
                            busy={!!busy}
                            beforeSignIn={() => {
                              inputs.get("password")?.clear();
                              inputs.get("confirmPassword")?.clear();
                              clearSecrets();
                              setValidation("");
                            }}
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
              {section === "profile" && (
                <Label kind="note">
                  {tr("Verified account", "Vahvistettu tili")}
                </Label>
              )}
              {!ownerMode &&
                session?.user.emailVerified &&
                section === "profile" && (
                  <>
                    {editPassword && (
                      <PasswordAction
                        controller={controller}
                        busy={!!busy}
                        edit={() => {
                          controller.resetNotice();
                          editPassword();
                        }}
                        setupLabel={actionLabel(
                          "password-setup",
                          t("Send password setup link"),
                        )}
                        waiting={waiting("password-setup")}
                      />
                    )}
                    <ProviderActions
                      controller={controller}
                      state={state}
                      locale={locale}
                      busy={!!busy}
                      feedback={feedback}
                      reveal={(y, animated) =>
                        scroll.current?.scrollTo({
                          y: Math.max(0, y - 12),
                          animated,
                        })
                      }
                    />
                  </>
                )}
              {!ownerMode &&
                website(origin) !== liveWebsite &&
                !dismissLink &&
                !section &&
                (session?.user.emailVerified || form === "sessions") &&
                button(
                  tr("Open test link", "Avaa testilinkki"),
                  () => promptForLink(origin, locale, openGuest),
                  false,
                  busy,
                )}
              {!ownerMode && !session && !section && !challenge && (
                <>
                  <Button
                    testID="public-help"
                    label={
                      help
                        ? tr("Close help", "Sulje ohjeet")
                        : t("Help and information")
                    }
                    kind="plain"
                    disabled={busy}
                    onPress={() => showHelp(!help)}
                  />
                  {help && <Help />}
                </>
              )}
              {session && !section && logout}
              {back && !ownerMode && !section && (
                <Label kind="note">
                  {tr(
                    "Development · Test accounts only",
                    "Kehitysversio · Vain testitileille",
                  )}
                </Label>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
