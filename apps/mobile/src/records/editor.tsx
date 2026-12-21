import { useRecords } from "./use-records";
import { useImperativeHandle, useState, type Ref } from "react";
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
  Row,
  Toggle,
  styles,
  useControls,
  useFormFields,
} from "../prototype/ui";
import { ThemeChoices } from "../theme-choices";
import type { Controller } from "./artwork";
import type { Change } from "./changes";
import { PhotoField, type Selection } from "./photo";

export type EditorTarget = { kind: "list" } | { kind: "wish"; listId: string };
const priorities = ["", "1", "2", "3", "4", "5"] as const;
// Mount separately so an old private list title cannot survive a return from
// another app. The form itself holds only the user's own unsaved inputs.
function ParentTitle({
  controller,
  listId,
}: {
  controller: Controller;
  listId: string;
}) {
  const { t } = useControls();
  const [route] = useState(() => ({ kind: "list" as const, listId, page: 1 }));
  const { result } = useRecords(controller, route);
  if (!result) return null;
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
}: {
  cancelRef: Ref<() => void>;
  privateOnly: boolean;
  target: EditorTarget;
  active: boolean;
  controller: Controller;
  close: () => void;
  submit: (value: Change) => void;
}) {
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { height, fontScale } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const { bind, report, scrollRef } = useFormFields();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [access, setAccess] = useState<ListAccess>("PUBLIC");
  const [reservationsEnabled, enable] = useState(true);
  const [theme, setTheme] = useState<ListThemeId>("classic");
  const [externalUrl, setUrl] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<WishCurrency>("EUR");
  const [priority, setPriority] = useState<(typeof priorities)[number]>("");
  const [hidden, hide] = useState(false);
  const [photo, select] = useState<Selection>();
  const [invalid, setInvalid] = useState("");
  const list = target.kind === "list";
  const name = list ? t("Create list") : t("Add wish");
  function cancel() {
    if (
      !title &&
      !description &&
      !price &&
      !photo &&
      !externalUrl &&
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
    const input = {
      title,
      description,
      externalUrl,
      price,
      currency,
      priority,
      hidden,
    };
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
    submit(
      target.kind === "list"
        ? { kind: "list", input: fields }
        : { kind: "wish", listId: target.listId, input, photo },
    );
  }
  const button = (
    <Button
      kind="primary"
      testID={list ? "save-list" : "save-wish"}
      label={list ? name : tr("Save wish", "Tallenna toive")}
      onPress={save}
    />
  );
  const notes = (
    <Field
      multiline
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
              {active && (
                <ParentTitle controller={controller} listId={target.listId} />
              )}
              <Field
                label={t("Product link (optional)")}
                {...bind("externalUrl")}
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
                  <Label kind="bold">{t("List visibility")}</Label>
                  <Choices
                    items={[
                      ["PUBLIC", t("Public")],
                      ["PRIVATE", t("Invited people")],
                      ["HIDDEN", t("Hidden")],
                    ]}
                    selected={access}
                    choose={setAccess}
                  />
                  <Label kind="note">
                    {access === "PUBLIC"
                      ? tr(
                          "Anyone can find this list in Browse.",
                          "Kuka tahansa löytää listan Selaa-näkymästä.",
                        )
                      : access === "PRIVATE"
                        ? tr(
                            "Premium · Only invited people and guests with a guest link can view it.",
                            "Premium · Vain kutsutut ja vieraslinkin saaneet näkevät listan.",
                          )
                        : tr(
                            "Only you and list admins can see it.",
                            "Vain sinä ja listan ylläpitäjät näette listan.",
                          )}
                  </Label>
                  {access !== "HIDDEN" && (
                    <Toggle
                      label={t("Reservations enabled")}
                      value={reservationsEnabled}
                      onChange={enable}
                    />
                  )}
                  <Label kind="bold">{t("Choose a theme for your list")}</Label>
                  <Label kind="note">
                    {tr(
                      "Classic is free. Other themes require Premium.",
                      "Klassinen on maksuton. Muut teemat edellyttävät Premiumia.",
                    )}
                  </Label>
                  <ThemeChoices value={theme} choose={setTheme} />
                </>
              )}
            </>
          ) : (
            <>
              <PhotoField
                controller={controller}
                listId={target.listId}
                url={active && !privateOnly ? externalUrl.trim() : ""}
                selected={photo}
                change={select}
              />
              <Field
                label={t("Price (optional)")}
                {...bind("price")}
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
              <Row>
                {priorities.map((value) => (
                  <Button
                    key={value}
                    compact
                    label={value || t("No priority")}
                    selected={priority === value}
                    spokenLabel={
                      value
                        ? tr(`Priority ${value} of 5`, `Tärkeys ${value}/5`)
                        : undefined
                    }
                    onPress={() => setPriority(value)}
                  />
                ))}
              </Row>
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
