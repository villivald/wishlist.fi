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
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { postingErrorMessage } from "@/features/moderation/posting-rules";
import { suggestUsername } from "@/features/auth/utils/username";
import { editableProfile } from "@/mobile-api/v1/contracts";
import { RequestError } from "../auth/api";
import {
  Button,
  Toggle,
  Field,
  Label,
  styles,
  useControls,
  useFormFields,
} from "../prototype/ui";
import { Picture, type Controller } from "./artwork";
import { choosePhoto, type Selection } from "./photo";
import {
  fields,
  same,
  submitProfile,
  type Draft,
  type Profile,
} from "./profile";

export function ProfileEditor({
  profile,
  controller,
  active,
  cancelRef,
  busy,
  setBusy,
  close,
}: {
  profile: Profile;
  controller: Controller;
  active: boolean;
  cancelRef: Ref<() => void>;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
}) {
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { height, fontScale } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const { bind, report, scrollRef } = useFormFields();
  const [base, setBase] = useState(profile);
  const [draft, setDraft] = useState(() => fields(profile));
  const [error, setError] = useState<{
    field: keyof Draft | "alt";
    message: string;
  }>();
  const [uncertain, setUncertain] =
    useState<Parameters<Controller["saveProfile"]>[0]>();
  const [badge, setBadge] = useState(profile.showPremiumBadge);
  const [photo, setPhoto] = useState<Selection | null>();
  const [picking, setPicking] = useState(false);
  const image = photo === undefined ? base.image : photo;
  const photoError = tr(
    "Choose a still JPEG, PNG or WebP up to 3 MB and 20 megapixels.",
    "Valitse enintään 3 Mt:n ja 20 megapikselin JPEG-, PNG- tai WebP-kuva.",
  );
  const task = useRef<AbortController | null>(null);
  const suggestion = suggestUsername(base.email);
  const dirty =
    !same(fields(base), draft) ||
    photo !== undefined ||
    badge !== base.showPremiumBadge;
  const locked = busy || picking || !!uncertain;
  async function pick() {
    if (locked) return;
    Keyboard.dismiss();
    setPicking(true);
    try {
      const selection = await choosePhoto();
      if (selection) {
        setPhoto(selection);
        setError(undefined);
      }
    } catch {
      Alert.alert(photoError);
    } finally {
      setPicking(false);
    }
  }
  const discard = tr("Discard", "Hylkää");
  function cancel() {
    if (task.current) return;
    if (!dirty && !uncertain) {
      close();
      return;
    }
    Alert.alert(
      tr("Discard changes?", "Hylätäänkö muutokset?"),
      uncertain
        ? tr(
            "The save may already have reached Wishlist. Closing won’t undo it.",
            "Profiili on voitu jo tallentaa. Sulkeminen ei peru tallennusta.",
          )
        : tr(
            "Your unsaved edits will be lost.",
            "Tallentamattomat muutokset katoavat.",
          ),
      [
        { text: tr("Keep editing", "Jatka muokkausta"), style: "cancel" },
        { text: discard, style: "destructive", onPress: close },
      ],
    );
  }
  useImperativeHandle(cancelRef, () => cancel);
  useEffect(() => {
    if (!active) {
      task.current?.abort();
      task.current = null;
      setBusy(false);
    }
    return () => task.current?.abort();
  }, [active, setBusy]);
  function invalid(field: keyof Draft | "alt", message: string) {
    setError({ field, message });
    report(field, message);
  }
  function change(field: keyof Draft, value: string) {
    setDraft((old) => ({ ...old, [field]: value }));
    setError(undefined);
  }
  function saved() {
    close();
    AccessibilityInfo.announceForAccessibilityWithOptions(t("Profile saved."), {
      queue: true,
    });
  }
  function conflict(latest: Profile) {
    Alert.alert(
      tr("Profile changed", "Profiili on muuttunut"),
      tr(
        "The saved profile differs from your draft. Load the latest profile to replace this draft.",
        "Tallennettu profiili poikkeaa luonnoksestasi. Uusien tietojen lataaminen korvaa tämän luonnoksen.",
      ),
      [
        { text: tr("Keep editing", "Jatka muokkausta"), style: "cancel" },
        {
          text: tr("Load latest", "Lataa uusimmat"),
          style: "destructive",
          onPress: () => {
            setBase(latest);
            setBadge(latest.showPremiumBadge);
            setPhoto(undefined);
            setDraft(fields(latest));
            setError(undefined);
            setUncertain(undefined);
          },
        },
      ],
    );
  }
  async function submit() {
    if (!active || task.current) return;
    const parsed = editableProfile.safeParse({
      ...draft,
      username: draft.username.trim().replace(/^@/, ""),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      invalid(issue.path[0] as keyof Draft, t.message(issue.message));
      return;
    }
    if (photo && !photo.alt.trim()) {
      invalid(
        "alt",
        t("Briefly describe the image for people using screen readers."),
      );
      return;
    }
    const input: Parameters<Controller["saveProfile"]>[0] = uncertain ?? {
      previousImageId: base.image?.id ?? null,
      previousShowPremiumBadge: base.showPremiumBadge,
      showPremiumBadge: badge,
      photoAction: photo ? "replace" : photo === null ? "remove" : "keep",
      photo: photo ?? undefined,
      ...parsed.data,
      previousName: base.name,
      previousUsername: base.username,
      previousDescription: base.description,
    };
    Keyboard.dismiss();
    const request = new AbortController();
    task.current = request;
    setBusy(true);
    setError(undefined);
    // A timeout or suspension may occur after the server commits. Check the
    // saved values before offering a new write. Never replay a draft on resume.
    setUncertain(input);
    const timer = setTimeout(() => {
      request.abort();
      task.current = null;
      setBusy(false);
    }, 20000);
    try {
      const result = await submitProfile(
        controller,
        input,
        uncertain ? "check" : "save",
        request.signal,
      );
      if (request.signal.aborted) return;
      if (result === "saved") {
        saved();
        return;
      }
      setUncertain(undefined);
      if (result !== "original") conflict(result);
      else
        Alert.alert(
          tr("Changes not confirmed", "Muutoksia ei vahvistettu"),
          tr(
            "Your original profile is still visible. Review your draft before saving again.",
            "Alkuperäinen profiilisi näkyy yhä. Tarkista luonnos ennen uutta tallennusta.",
          ),
        );
    } catch (error) {
      // A failed read must keep the draft locked until it can be checked.
      if (
        request.signal.aborted ||
        uncertain ||
        !(error instanceof RequestError)
      )
        return;
      const rejected = postingErrorMessage(t, error.code);
      if (rejected) {
        setUncertain(undefined);
        Alert.alert(rejected);
        return;
      }
      switch (error.code) {
        case "username_taken":
          setUncertain(undefined);
          invalid("username", t("This username is taken. Choose another."));
          break;
        case "rate_limited":
          setUncertain(undefined);
          Alert.alert(
            tr("Please wait", "Odota hetki"),
            new Date(error.retryAt).toLocaleTimeString(),
          );
          break;
        case "premium_required":
          setUncertain(undefined);
          setBadge(false);
          setBase({ ...base, premiumActive: false });
          Alert.alert(
            tr(
              "Premium is no longer active. Review your edits and save without the badge.",
              "Premium ei ole enää voimassa. Tarkista tiedot ja tallenna ilman merkkiä.",
            ),
          );
          break;
        case "invalid_request":
        case "too_large":
          setUncertain(undefined);
          Alert.alert(
            photo
              ? photoError
              : tr(
                  "Check your profile details.",
                  "Tarkista profiilisi tiedot.",
                ),
          );
      }
    } finally {
      clearTimeout(timer);
      if (task.current === request) {
        task.current = null;
        setBusy(false);
      }
    }
  }
  const action = (
    <View style={[styles.action, { borderColor: c.border }]}>
      {uncertain && !busy && (
        <Label kind="error">
          {tr(
            "Save not confirmed. Check your profile before trying again.",
            "Tallennusta ei vahvistettu. Tarkista profiili ennen uutta yritystä.",
          )}
        </Label>
      )}
      <Button
        kind="primary"
        testID="save-profile"
        label={
          uncertain && !busy
            ? tr("Check saved profile", "Tarkista tallennus")
            : t("Save profile")
        }
        busy={busy}
        disabled={picking || (!dirty && !uncertain)}
        onPress={() => void submit()}
      />
    </View>
  );
  const field = (key: keyof Draft) => ({
    ...bind(key),
    testID: `profile-${key}`,
    editable: !locked,
    value: draft[key],
    onChangeText: (value: string) => change(key, value),
    error: error?.field === key ? error.message : undefined,
  });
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
          <Label kind="heading">{t("Edit profile")}</Label>
          <Label kind="note">
            {t(
              "Your name, avatar, and About you appear in People when you have a list visible to anyone.",
            )}{" "}
            {t("Your email stays private.")}
          </Label>
          {photo ? (
            <Image
              source={{ uri: photo.uri }}
              accessible
              accessibilityLabel={
                photo.alt || tr("Selected photo", "Valittu kuva")
              }
              contentFit="cover"
              cachePolicy="none"
              style={{ width: 96, height: 96, borderRadius: 48 }}
            />
          ) : image && base.image ? (
            <Picture
              key={base.image.id}
              source={base.image}
              controller={controller}
              size="avatar"
              avatarSize={96}
            />
          ) : null}
          <Button
            testID="choose-avatar"
            icon="photo"
            label={
              image
                ? t("Replace image")
                : tr("Choose profile photo", "Valitse profiilikuva")
            }
            busy={picking}
            disabled={locked}
            onPress={() => void pick()}
          />
          {photo && (
            <Field
              {...bind("alt")}
              testID="avatar-description"
              label={t("Image description")}
              editable={!locked}
              value={photo.alt}
              maxLength={300}
              error={error?.field === "alt" ? error.message : undefined}
              onChangeText={(alt) => {
                setPhoto({ ...photo, alt });
                setError(undefined);
              }}
            />
          )}
          {photo === null && (
            <Label kind="note">
              {tr(
                "Your photo will be removed when you save.",
                "Kuva poistetaan, kun tallennat.",
              )}
            </Label>
          )}
          {(image || photo === null) && (
            <Button
              kind="plain"
              testID="reset-avatar"
              disabled={locked}
              label={
                photo === null
                  ? tr("Undo removal", "Peru poisto")
                  : photo && base.image
                    ? tr("Keep original photo", "Säilytä alkuperäinen kuva")
                    : t("Remove image")
              }
              onPress={() => {
                setPhoto(photo === undefined ? null : undefined);
                setError(undefined);
              }}
            />
          )}
          <Field
            {...field("name")}
            label={t("Display name")}
            maxLength={80}
            autoCapitalize="words"
          />
          <Field
            {...field("username")}
            label={t("Username")}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={41}
          />
          <Label kind="note">
            {t("Your username is visible to other people.")}{" "}
            {t("Use 2–40 letters, numbers, underscores, or hyphens.")}
          </Label>
          {suggestion && suggestion !== base.username && (
            <Button
              kind="plain"
              testID="suggest-username"
              disabled={locked || suggestion === draft.username}
              label={`${t("Use email suggestion")} · @${suggestion}`}
              onPress={() => change("username", suggestion)}
            />
          )}
          {/* iOS can retain a populated multiline input’s original font when
              Dynamic Type changes. Recreate it with the current draft. */}
          <Field
            key={fontScale}
            {...field("description")}
            label={t("About you")}
            multiline
            maxLength={1000}
          />
          <Toggle
            testID="premium-badge"
            label={t("Show a Premium badge on my public profile")}
            value={badge}
            onChange={setBadge}
            disabled={locked || (!base.premiumActive && !base.showPremiumBadge)}
          />
          <Label kind="note">
            {t(
              "Optional. Visible in People only while Premium is active. You can hide it at any time.",
            )}
          </Label>
          {inline && action}
        </ScrollView>
        {!inline && action}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
