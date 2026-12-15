import { Image } from "expo-image";
import * as Picker from "expo-image-picker";
import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Keyboard,
  View,
} from "react-native";
import { MAX_IMAGE_BYTES } from "@/features/media/types";
import { currencies } from "@/features/wish/utils/money";
import {
  changeUrl,
  initialDraft,
  sampleUrl,
  saveOnce,
  suggestionAllowed,
  validate,
  type Draft,
  type Photo,
  type Wish,
} from "./model";
import {
  art,
  Button,
  Choices,
  Field,
  Label,
  Notice,
  Panel,
  Row,
  Screen,
  styles,
  Toggle,
  useFormFields,
  useDelay,
  useDemo,
} from "./ui";

import { listTitle } from "./library";
export function usePickImage(
  picking: boolean,
  setPicking: (busy: boolean) => void,
  setPhotoError: (message: string) => void,
  apply: (uri: string) => void,
) {
  const { t } = useDemo();
  const pick = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const result = await Picker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
        preferredAssetRepresentationMode:
          Picker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled) return;
      const image = result.assets[0];
      if ((image.fileSize ?? 0) > MAX_IMAGE_BYTES) {
        setPhotoError(t("Choose an image up to 3 MB."));
        return;
      }
      if (!/\.(jpe?g|png|webp)$/i.test(image.uri)) {
        setPhotoError(t("Choose a JPEG, PNG, or WebP image."));
        return;
      }
      apply(image.uri);
    } catch {
      setPhotoError(
        t(
          "The image could not be loaded. You can upload your own or continue without one.",
        ),
      );
    } finally {
      setPicking(false);
    }
  };
  return pick;
}

export function photoSource(photo: Photo) {
  if (photo.source === "library") return { uri: photo.uri };
  return art[photo.source === "shop" ? "coffee" : photo.source];
}

function Suggestion({ url, choose }: { url: string; choose: () => void }) {
  const { t, s, tr } = useDemo();
  const [status, setStatus] = useState<"loading" | "failed" | "ready">(
    "loading",
  );
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setStatus(
          s.scenario === "noPhoto" && attempt === 0 ? "failed" : "ready",
        ),
      2500,
    );
    return () => clearTimeout(timer);
  }, [url, s.scenario, attempt]);
  const label =
    status === "loading"
      ? t("Looking for an image…")
      : status === "failed"
        ? t("No image found. You can upload your own or continue without one.")
        : t("Suggested product image");
  useEffect(() => AccessibilityInfo.announceForAccessibility(label), [label]);
  if (status === "loading")
    return (
      <View style={styles.split}>
        <ActivityIndicator />
        <Label kind="note">{label}</Label>
      </View>
    );
  if (status === "failed")
    return (
      <Panel>
        <Label>{label}</Label>
        <Button
          label={t("Try again")}
          onPress={() => {
            setStatus("loading");
            retry((n) => n + 1);
          }}
        />
      </Panel>
    );
  return (
    <Panel tone={1}>
      <View style={styles.split}>
        <Image
          source={art.coffee}
          style={styles.thumb}
          accessible
          accessibilityLabel={tr(
            "Red and white coffee cup",
            "Punavalkoinen kahvikuppi",
          )}
        />
        <View style={styles.copy}>
          <Label kind="bold">{label}</Label>
          <Label kind="note">
            {tr(
              "Sample photo. Choose it to attach it.",
              "Esimerkkikuva. Lisää se valitsemalla.",
            )}
          </Label>
        </View>
      </View>
      <Button label={t("Use this image")} onPress={choose} />
    </Panel>
  );
}

export function Editor({ original }: { original?: Wish }) {
  const { s, t, tr, go, set } = useDemo();
  const [baseline] = useState<Draft>(original ?? initialDraft);
  const [draft, setDraft] = useState(baseline);
  const [linkVersion, resetLink] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [previous, setPrevious] = useState<Photo>();
  const [photoError, setPhotoError] = useState("");
  const [picking, setPicking] = useState(false);
  const [uncertain, setUncertain] = useState<Wish>();
  const { waiting, run } = useDelay();
  const { bind, report, scrollRef } = useFormFields();
  const result = validate(draft);
  const errors = submitted && !result.success ? result.error.issues : [];
  const errorFor = (name: string) => {
    const issue = errors.find((e) => e.path[0] === name);
    return issue ? t.message(issue.message) : undefined;
  };
  const change = (patch: Partial<Draft>) =>
    setDraft((old) => ({ ...old, ...patch }));
  const choose = (photo?: Photo) => {
    setPrevious(draft.photo);
    change({ photo });
    setPhotoError("");
  };
  const pick = usePickImage(picking, setPicking, setPhotoError, (uri) =>
    choose({ source: "library", uri, alt: "" }),
  );
  const cancel = () => {
    if (draft === baseline) {
      go("back");
      return;
    }
    Alert.alert(
      tr("Discard changes?", "Hylätäänkö muutokset?"),
      tr(
        "Your unsaved edits will be lost.",
        "Tallentamattomat muutokset katoavat.",
      ),
      [
        { text: tr("Keep editing", "Jatka muokkausta"), style: "cancel" },
        {
          text: tr("Discard", "Hylkää"),
          style: "destructive",
          onPress: () => go("back"),
        },
      ],
    );
  };
  function finish(wish: Wish) {
    go(
      original ? "back" : "wish",
      { selected: wish.id, wishes: saveOnce(s.wishes, wish), notice: "saved" },
      true,
    );
  }
  function save() {
    setSubmitted(true);
    if (!result.success) {
      // The link appears before the title on iPhone.
      const issue =
        result.error.issues.find((item) => item.path[0] === "externalUrl") ??
        result.error.issues[0];
      report(String(issue.path[0]), t.message(issue.message));
      return;
    }
    Keyboard.dismiss();
    const saved: Wish = {
      ...draft,
      title: result.data.title,
      description: result.data.description ?? "",
      externalUrl: result.data.externalUrl ?? "",
      price: draft.price.trim(),
      id:
        original?.id ??
        Math.max(0, ...s.wishes.map((w) => w.id), ...s.removed) + 1,
      list: s.listName,
    };
    run(() => {
      if (s.scenario === "lost") {
        set((old) => ({ ...old, wishes: saveOnce(old.wishes, saved) }));
        setUncertain(saved);
      } else finish(saved);
    });
  }
  const list = s.owned.find((item) => item.id === s.listName);
  const busy = waiting || picking;
  const title = original ? t("Edit wish") : t("Add wish");
  if (uncertain)
    return (
      <Screen
        title={title}
        form
        back={false}
        action={
          <Button
            kind="primary"
            label={tr("Check save status", "Tarkista tallennus")}
            busy={waiting}
            onPress={() =>
              run(() => {
                const stored = s.wishes.find(
                  (wish) => wish.id === uncertain.id,
                );
                if (stored)
                  go(
                    original ? "back" : "wish",
                    { selected: stored.id, notice: "saved" },
                    true,
                  );
                else setUncertain(undefined);
              })
            }
          />
        }
      >
        <Notice error>
          {tr(
            "Connection lost. Your wish may already be saved. Check before trying again.",
            "Yhteys katkesi. Toive on ehkä jo tallennettu. Tarkista tilanne ennen uutta yritystä.",
          )}
        </Notice>
        <Label kind="title">{uncertain.title}</Label>
      </Screen>
    );
  const photo = draft.photo;
  return (
    <Screen
      title={title}
      form
      scrollRef={scrollRef}
      back={cancel}
      busy={busy}
      action={
        <Button
          kind="primary"
          label={
            waiting
              ? tr("Saving…", "Tallennetaan…")
              : original
                ? t("Save changes")
                : tr("Save wish", "Tallenna toive")
          }
          onPress={save}
          busy={waiting}
          disabled={picking}
        />
      }
    >
      <Label kind="note">
        {list ? listTitle(list, tr) : t("Wishes for a day off")}
      </Label>
      <View
        style={{ gap: 15 }}
        pointerEvents={busy ? "none" : "auto"}
        accessibilityElementsHidden={waiting}
      >
        <Field
          label={t("Product link (optional)")}
          placeholder="https://"
          key={linkVersion}
          defaultValue={draft.externalUrl}
          autoCorrect={false}
          autoCapitalize="none"
          keyboardType="url"
          maxLength={2048}
          {...bind("externalUrl")}
          error={errorFor("externalUrl")}
          onChangeText={(value) => {
            setDraft((old) => changeUrl(old, value));
            if (previous?.source === "shop") setPrevious(undefined);
          }}
        />
        {!draft.externalUrl && (
          <Button
            kind="plain"
            icon="link"
            label={tr("Use sample shop link", "Kokeile esimerkkilinkkiä")}
            onPress={() => {
              resetLink((n) => n + 1);
              setDraft((old) => changeUrl(old, sampleUrl));
            }}
          />
        )}
        {/* Let iOS own the live text and selection while typing. The draft mirrors it for validation. */}
        <Field
          label={t("Title")}
          autoCorrect={false}
          maxLength={200}
          defaultValue={baseline.title}
          {...bind("title")}
          error={errorFor("title")}
          onChangeText={(title) => change({ title })}
        />
        <Label kind="bold">{t("Image (optional)")}</Label>
        {photo ? (
          <Panel tone={2}>
            <Image
              style={[styles.hero, { maxHeight: 240 }]}
              contentFit="contain"
              source={photoSource(photo)}
              accessible
              accessibilityLabel={
                photo.alt || draft.title || t("Selected image preview")
              }
            />
            <Label kind="bold">{tr("Selected photo", "Valittu kuva")}</Label>
            <Field
              label={t("Image description (optional)")}
              maxLength={300}
              key={photo.source === "library" ? photo.uri : photo.source}
              defaultValue={photo.alt}
              onChangeText={(alt) => change({ photo: { ...photo, alt } })}
            />
            <Button label={t("Remove image")} onPress={() => choose()} />
          </Panel>
        ) : (
          suggestionAllowed(draft.externalUrl) && (
            <Suggestion
              key={draft.externalUrl.trim()}
              url={draft.externalUrl.trim()}
              choose={() => choose({ source: "shop", alt: "" })}
            />
          )
        )}
        {previous && (
          <Button
            kind="plain"
            label={tr("Undo photo change", "Kumoa kuvan muutos")}
            onPress={() => {
              change({ photo: previous });
              setPrevious(undefined);
            }}
          />
        )}
        {photoError && <Notice error>{photoError}</Notice>}
        <Button
          icon="photo"
          label={
            photo
              ? t("Replace image")
              : tr("Choose from Photos", "Valitse Kuvat-apista")
          }
          busy={picking}
          onPress={pick}
        />
        {!photo && (
          <Label kind="note">
            {tr(
              "Save without a photo at any time.",
              "Voit tallentaa toiveen myös ilman kuvaa.",
            )}
          </Label>
        )}
        <Field
          label={t("Price (optional)")}
          keyboardType="decimal-pad"
          maxLength={20}
          {...bind("price")}
          error={errorFor("price")}
          defaultValue={baseline.price}
          onChangeText={(price) => change({ price })}
        />
        <Label kind="bold">{t("Currency")}</Label>
        <Choices
          items={currencies.map((id) => [id, id] as const)}
          selected={draft.currency}
          choose={(currency) => change({ currency })}
        />
        <Label kind="bold">{t("Priority (optional)")}</Label>
        <Row>
          {["", "1", "2", "3", "4", "5"].map((priority) => (
            <Button
              compact
              key={priority}
              spokenLabel={
                priority
                  ? tr(`Priority ${priority} of 5`, `Tärkeys ${priority}/5`)
                  : undefined
              }
              label={priority || t("No priority")}
              selected={draft.priority === priority}
              onPress={() => change({ priority })}
            />
          ))}
        </Row>
        <Field
          multiline
          {...bind("description")}
          error={errorFor("description")}
          label={t("Description (optional)")}
          maxLength={4000}
          defaultValue={baseline.description}
          onChangeText={(description) => change({ description })}
        />
        <Toggle
          label={t("Hide this wish from viewers")}
          value={draft.hidden}
          onChange={(hidden) => change({ hidden })}
        />
      </View>
    </Screen>
  );
}
