import type { SharedDraft } from "./shared-draft";
import { File } from "expo-file-system";
import type { WishReviewData } from "@/mobile-api/v1/wish-actions";
import type { WishDraft, EditCommand } from "./wish-edit";
import { Picture } from "./artwork";
import { useRecords } from "./use-records";
import {
  useImperativeHandle,
  useState,
  type Ref,
  useLayoutEffect,
} from "react";
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ListThemeId } from "@/features/premium/themes";
import type { ListAccess } from "@/features/wishlist/list-access";
import { currencies, type WishCurrency } from "@/features/wish/utils/money";
import { createListRequest } from "@/mobile-api/v1/contracts";
import { createWishRequest } from "@/mobile-api/v1/changes";
import {
  Button,
  Choices,
  Field,
  Label,
  Panel,
  Toggle,
  styles,
  useControls,
  useFormFields,
} from "../prototype/ui";
import { CoverField, Visibility } from "./list-controls";
import { ThemeChoices } from "../theme-choices";
import type { Controller } from "./artwork";
import type { Change } from "./changes";
import { usePhotoPicker, PhotoField, type Selection } from "./photo";

export type EditorTarget =
  { kind: "list" } | { kind: "wish"; listId: string; draft?: SharedDraft };
const priorities = ["1", "2", "3", "4", "5"] as const;
// Mount separately so an old private list title cannot survive a return from
// another app. The form itself holds only the user's own unsaved inputs.
function ParentTitle({
  controller,
  listId,
  draft,
  confirm,
}: {
  draft?: SharedDraft;
  confirm: (verified: boolean) => void;
  controller: Controller;
  listId: string;
}) {
  const { t } = useControls();
  const [route] = useState(() => ({ kind: "list" as const, listId, page: 1 }));
  const { result } = useRecords(controller, route);
  const list =
    typeof result === "object" && result.kind === "list"
      ? result.list
      : undefined;
  const verified = !!list?.canManage && list.access === draft?.access;
  useLayoutEffect(() => {
    if (!draft) return;
    confirm(verified);
    return () => confirm(false);
  }, [draft, verified, confirm]);
  if (!result) return null;
  if (draft && list?.canManage) {
    const fi = t.locale === "fi";
    return (
      <>
        <Label kind="bold">{list.title}</Label>
        {!verified ? (
          <Label kind="error">
            {fi
              ? "Listan näkyvyys muuttui. Valitse lista uudelleen."
              : "List visibility changed. Choose the list again."}
          </Label>
        ) : (
          <Label kind="note">
            {list.access === "PUBLIC"
              ? fi
                ? "Kuka tahansa voi nähdä tämän toiveen."
                : "Anyone can see this wish."
              : list.access === "HIDDEN"
                ? fi
                  ? "Vain listan omistaja ja ylläpitäjät näkevät listan."
                  : "Only the owner and list admins can see the list."
                : fi
                  ? "Kutsutut ja vieraslinkin saaneet voivat nähdä toiveen."
                  : "Invited people and guests with a guest link can see this wish."}
          </Label>
        )}
      </>
    );
  }
  if (
    typeof result === "object" &&
    result.kind === "list" &&
    result.list.canManage
  )
    return <Label kind="note">{result.list.title}</Label>;
  return (
    <Label kind="error">
      {t.locale === "fi"
        ? "Listan muokkausoikeutta ei voitu vahvistaa."
        : "Couldn’t confirm permission to edit this list."}
    </Label>
  );
}

export function Editor({
  cancelRef,
  privateOnly,
  target,
  active,
  controller,
  close,
  submit,
  existing,
}: {
  cancelRef: Ref<() => void>;
  privateOnly: boolean;
  target: EditorTarget;
  active: boolean;
  controller: Controller;
  close: () => void;
  submit?: (value: Change) => void;
  existing?: {
    base: WishReviewData;
    initial?: WishDraft;
    save: (input: EditCommand) => void;
    remember: (value: WishDraft) => void;
  };
}) {
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { height, fontScale } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const { bind, report, scrollRef } = useFormFields();
  const original = existing?.base.fields;
  const start = existing?.initial?.fields ?? original;
  const draft = target.kind === "wish" ? target.draft : undefined;
  const [verified, confirm] = useState(false);
  const [suggestFor, suggest] = useState("");
  const [title, setTitle] = useState(start?.title ?? draft?.title ?? "");
  const [description, setDescription] = useState(start?.description ?? "");
  const [access, setAccess] = useState<ListAccess>("PUBLIC");
  const [reservationsEnabled, enable] = useState(true);
  const [theme, setTheme] = useState<ListThemeId>("classic");
  const [externalUrl, setUrl] = useState(
    start?.externalUrl ?? draft?.link ?? "",
  );
  const [price, setPrice] = useState(start?.price ?? "");
  const [currency, setCurrency] = useState<WishCurrency>(
    start?.currency || "EUR",
  );
  const [priority, setPriority] = useState<"" | (typeof priorities)[number]>(
    start?.priority ?? "",
  );
  const [hidden, hide] = useState(start?.hidden ?? false);
  const picker = usePhotoPicker();
  const [photo, select] = useState<Selection | undefined>(
    () =>
      existing?.initial?.photo ??
      (draft?.uri
        ? { uri: draft.uri, file: new File(draft.uri), alt: "" }
        : undefined),
  );
  const [remove, setRemove] = useState(existing?.initial?.remove ?? false);
  const input = {
    title,
    description,
    externalUrl,
    price,
    currency,
    priority,
    hidden,
  };
  useLayoutEffect(() => {
    existing?.remember({ fields: input, photo, remove });
  });
  const [invalid, setInvalid] = useState("");
  const list = target.kind === "list";
  const name = existing
    ? t("Edit wish")
    : list
      ? t("Create list")
      : t("Add wish");
  function cancel() {
    if (
      original
        ? !photo &&
          !remove &&
          Object.entries(input).every(
            ([key, value]) => original[key as keyof typeof original] === value,
          )
        : title === (draft?.title ?? "") &&
          !description &&
          !price &&
          photo?.uri === draft?.uri &&
          !photo?.alt &&
          externalUrl === (draft?.link ?? "") &&
          !hidden &&
          !priority &&
          currency === "EUR" &&
          reservationsEnabled &&
          theme === "classic" &&
          access === "PUBLIC"
    ) {
      close();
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
        { text: tr("Discard", "Hylkää"), style: "destructive", onPress: close },
      ],
    );
  }
  useImperativeHandle(cancelRef, () => cancel);
  const errors = {
    externalUrl: tr(
      "Enter a full HTTP or HTTPS link without login details.",
      "Anna täydellinen HTTP- tai HTTPS-linkki ilman kirjautumistietoja.",
    ),
    title: tr("Enter a title.", "Anna nimi."),
    price: tr(
      "Enter a non-negative price with up to two decimals.",
      "Anna nolla tai suurempi hinta enintään kahden desimaalin tarkkuudella.",
    ),
  };
  function save() {
    const fields = privateOnly
      ? {
          title,
          description,
          access: "PRIVATE" as const,
          reservationsEnabled: false,
          theme: "classic" as const,
        }
      : { title, description, access, reservationsEnabled, theme };
    const result = list
      ? createListRequest.safeParse(fields)
      : createWishRequest.safeParse(input);
    if (!result.success) {
      const key =
        (["externalUrl", "title", "price"] as const).find((k) =>
          result.error.issues.some((i) => i.path[0] === k),
        ) ?? "title";
      setInvalid(key);
      report(key, errors[key]);
      return;
    }
    Keyboard.dismiss();
    if (existing) {
      const changed = hidden !== existing.base.hidden;
      const apply = () =>
        existing.save({
          ...input,
          version: existing.base.version,
          action: "save",
          photoAction: photo ? "replace" : remove ? "remove" : "keep",
          photo,
          confirmed: changed,
        });
      if (!changed) apply();
      else
        Alert.alert(
          hidden
            ? tr("Hide wish?", "Piilotetaanko toive?")
            : tr("Show wish?", "Näytetäänkö toive?"),
          hidden
            ? tr(
                "Only list admins will see this wish. Any active reservation will end.",
                "Vain listan ylläpitäjät näkevät toiveen. Mahdollinen varaus päättyy.",
              )
            : tr(
                "The list’s visibility still applies. Previous reservations will stay ended.",
                "Listan näkyvyys on edelleen voimassa. Aiemmat varaukset eivät palaudu.",
              ),
          [
            { text: t("Cancel"), style: "cancel" },
            { text: t("Save changes"), onPress: apply },
          ],
        );
      return;
    }
    submit?.(
      target.kind === "list"
        ? { kind: "list", input: fields, photo }
        : { kind: "wish", listId: target.listId, input, photo },
    );
  }
  const button = (
    <Button
      kind="primary"
      testID={list ? "save-list" : "save-wish"}
      label={
        existing
          ? t("Save changes")
          : list
            ? name
            : tr("Save wish", "Tallenna toive")
      }
      disabled={picker.picking || (!!draft && (!active || !verified))}
      onPress={save}
    />
  );
  const notes = (
    <Field
      multiline
      defaultValue={description}
      label={t("Description (optional)")}
      maxLength={list ? 2000 : 4000}
      onChangeText={setDescription}
    />
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        onAccessibilityEscape={cancel}
      >
        <View style={styles.header}>
          <Button
            navigation
            compact
            label={t("Cancel")}
            kind="plain"
            onPress={cancel}
          />
        </View>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={styles.content}
        >
          <Label kind="heading">{name}</Label>
          {target.kind === "wish" && (
            <>
              {existing ? (
                <Label kind="note">{existing.base.listTitle}</Label>
              ) : (
                active && (
                  <ParentTitle
                    controller={controller}
                    listId={target.listId}
                    draft={draft}
                    confirm={confirm}
                  />
                )
              )}
              <Field
                label={t("Product link (optional)")}
                {...bind("externalUrl")}
                defaultValue={externalUrl}
                placeholder="https://"
                autoCorrect={false}
                autoCapitalize="none"
                keyboardType="url"
                maxLength={2048}
                error={
                  invalid === "externalUrl" ? errors.externalUrl : undefined
                }
                onChangeText={(url) => {
                  setInvalid("");
                  setUrl(url);
                  if (photo?.fromUrl && photo.fromUrl !== url.trim())
                    select(undefined);
                }}
              />
            </>
          )}
          <Field
            label={t("Title")}
            defaultValue={title}
            testID="edit-title"
            {...bind("title")}
            maxLength={200}
            autoCorrect={false}
            error={invalid === "title" ? errors.title : undefined}
            onChangeText={(value) => {
              setTitle(value);
              setInvalid("");
            }}
          />
          {target.kind === "list" ? (
            <>
              {notes}
              {privateOnly ? (
                <Panel>
                  <Label kind="bold">
                    {tr("Private list · Premium", "Yksityinen lista · Premium")}
                  </Label>
                  <Label>
                    {tr(
                      "Only you can see this list. Reservations are off. You can add wishes here for 24 hours while the list stays unshared.",
                      "Vain sinä näet tämän listan. Varaukset ovat pois käytöstä. Voit lisätä toiveita täällä 24 tunnin ajan, jos et jaa listaa.",
                    )}
                  </Label>
                </Panel>
              ) : (
                <>
                  <Visibility
                    access={access}
                    choose={setAccess}
                    enabled={reservationsEnabled}
                    enable={enable}
                  />
                  <Label kind="bold">{t("Choose a theme for your list")}</Label>
                  <Label kind="note">
                    {tr(
                      "Classic is free. Other themes require Premium.",
                      "Klassinen on maksuton. Muut teemat edellyttävät Premiumia.",
                    )}
                  </Label>
                  <ThemeChoices value={theme} choose={setTheme} />
                  <CoverField
                    picker={picker}
                    controller={controller}
                    selection={photo}
                    change={(value) => select(value ?? undefined)}
                  />
                </>
              )}
            </>
          ) : (
            <>
              {existing?.base.image && !photo && (
                <Panel>
                  {!remove && active && (
                    <Picture
                      controller={controller}
                      source={existing.base.image}
                      size="wish"
                    />
                  )}
                  <Label kind="note">
                    {remove
                      ? tr(
                          "The photo will be removed when you save.",
                          "Kuva poistetaan, kun tallennat.",
                        )
                      : existing.base.image.alt}
                  </Label>
                  <Button
                    label={
                      remove
                        ? tr("Undo removal", "Kumoa poisto")
                        : tr("Remove photo", "Poista kuva")
                    }
                    disabled={picker.picking}
                    onPress={() => setRemove(!remove)}
                  />
                </Panel>
              )}
              {draft &&
                !photo &&
                !!externalUrl.trim() &&
                suggestFor !== externalUrl.trim() && (
                  <Button
                    icon="photo"
                    label={tr("Look for a product image", "Etsi tuotekuva")}
                    disabled={!verified}
                    onPress={() => suggest(externalUrl.trim())}
                  />
                )}
              <PhotoField
                picker={picker}
                controller={controller}
                listId={target.listId}
                url={
                  active &&
                  !privateOnly &&
                  (!draft || (verified && externalUrl.trim() === suggestFor)) &&
                  (!existing?.base.image ||
                    externalUrl.trim() !== original?.externalUrl) &&
                  !remove
                    ? externalUrl.trim()
                    : ""
                }
                selected={photo}
                change={select}
                replacing={!!existing?.base.image}
              />
              <Field
                label={t("Price (optional)")}
                {...bind("price")}
                defaultValue={
                  t.locale === "fi" ? price.replace(".", ",") : price
                }
                keyboardType="decimal-pad"
                maxLength={20}
                error={invalid === "price" ? errors.price : undefined}
                onChangeText={(value) => {
                  setPrice(value);
                  setInvalid("");
                }}
              />
              <Label kind="bold">{t("Currency")}</Label>
              <Choices
                items={currencies.map((id) => [id, id] as const)}
                selected={currency}
                choose={setCurrency}
              />
              <Label kind="bold">{t("Priority (optional)")}</Label>
              <Button
                compact
                label={t("No priority")}
                selected={priority === ""}
                onPress={() => setPriority("")}
              />
              <View style={{ flexDirection: "row", gap: 6 }}>
                {priorities.map((value) => (
                  <View key={value} style={{ flex: 1 }}>
                    <Button
                      compact
                      label={value}
                      selected={priority === value}
                      spokenLabel={tr(
                        `Priority ${value} of 5`,
                        `Tärkeys ${value}/5`,
                      )}
                      onPress={() => setPriority(value)}
                    />
                  </View>
                ))}
              </View>
              {notes}
              <Toggle
                label={t("Hide this wish from viewers")}
                value={hidden}
                onChange={hide}
              />
            </>
          )}
          {inline && button}
        </ScrollView>
        {!inline && (
          <View style={[styles.action, { borderColor: c.border }]}>
            {button}
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
