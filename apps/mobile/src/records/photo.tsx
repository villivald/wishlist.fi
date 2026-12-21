import { File } from "expo-file-system";
import { Image } from "expo-image";
import * as Picker from "expo-image-picker";
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { MAX_IMAGE_BYTES } from "@/features/media/types";
import { suggestionRequest } from "@/mobile-api/v1/changes";
import { RequestError } from "../auth/api";
import { Button, Field, Label, Panel, Row, useControls } from "../prototype/ui";
import type { Controller } from "./artwork";
import type { Photo } from "./changes";

export type Selection = Photo & { uri: string; fromUrl?: string };
type Preview = { url: string; photo?: Selection };
function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function choosePhoto(): Promise<Selection | undefined> {
  const result = await Picker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.85,
    preferredAssetRepresentationMode:
      Picker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (result.canceled) return;
  const uri = result.assets[0].uri;
  const file = new File(uri);
  if (!file.size || file.size > MAX_IMAGE_BYTES) throw new Error();
  return { file, uri, alt: "" };
}

export function PhotoField({
  listId,
  url,
  controller,
  selected,
  change,
}: {
  listId: string;
  url: string;
  controller: Controller;
  selected?: Selection;
  change: (photo?: Selection) => void;
}) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [picking, setPicking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [dismissed, dismiss] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [limit, setLimit] = useState(0);
  const loading = tr("Looking for a product image…", "Etsitään tuotekuvaa…");
  const canSuggest =
    !selected &&
    !picking &&
    url !== dismissed &&
    suggestionRequest.safeParse({ listId, url }).success;
  useEffect(() => {
    if (!limit) return;
    const timer = setTimeout(
      () => setLimit(0),
      Math.max(0, limit - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [limit]);
  useEffect(() => {
    if (!canSuggest || limit || preview?.url === url) return;
    const task = new AbortController();
    const timer = setTimeout(async () => {
      AccessibilityInfo.announceForAccessibility(loading);
      try {
        const file = await controller.suggest(listId, url, task.signal);
        const photo = file
          ? { file, uri: await dataUrl(file), fromUrl: url, alt: "" }
          : undefined;
        if (!task.signal.aborted) setPreview({ url, photo });
      } catch (error) {
        if (task.signal.aborted) return;
        const retryAt = error instanceof RequestError ? error.retryAt : 0;
        if (retryAt > Date.now()) setLimit(retryAt);
        setPreview({ url });
      }
    }, 750);
    const timeout = setTimeout(() => {
      task.abort();
      setPreview({ url });
    }, 23000);
    return () => {
      clearTimeout(timer);
      clearTimeout(timeout);
      task.abort();
    };
  }, [canSuggest, controller, listId, loading, url, limit, preview?.url]);
  const result = canSuggest && preview?.url === url ? preview : undefined;
  const picture = selected ?? result?.photo;
  async function pick() {
    if (picking) return;
    setPicking(true);
    setFailed(false);
    try {
      const selection = await choosePhoto();
      if (!selection) return;
      change(selection);

      dismiss(url);
    } catch {
      setFailed(true);
    } finally {
      setPicking(false);
    }
  }
  return (
    <>
      <Label kind="bold">{t("Image (optional)")}</Label>
      {picture && (
        <Panel tone={selected ? 2 : 0}>
          <Label kind="bold">
            {selected
              ? tr("Selected photo", "Valittu kuva")
              : tr("Suggested photo", "Kuvaehdotus")}
          </Label>
          <Image
            accessible
            accessibilityLabel={picture.alt || t("Image (optional)")}
            source={{ uri: picture.uri }}
            cachePolicy="none"
            style={{ width: "100%", height: 165, borderRadius: 14 }}
            contentFit="contain"
          />
          {selected ? (
            <>
              <Field
                key={selected.uri}
                label={tr(
                  "Image description (optional)",
                  "Kuvan kuvaus (valinnainen)",
                )}
                defaultValue={selected.alt}
                maxLength={300}
                onChangeText={(alt) => change({ ...selected, alt })}
              />
              <Button
                label={tr("Remove photo", "Poista kuva")}
                onPress={() => {
                  dismiss(url);
                  change();
                }}
              />
            </>
          ) : (
            <Button
              kind="primary"
              label={tr("Use this photo", "Käytä tätä kuvaa")}
              onPress={() => {
                dismiss(url);
                change(picture);
              }}
            />
          )}
        </Panel>
      )}
      {canSuggest && !picture && (
        <Label kind="note">
          {limit
            ? tr(
                `Try again after ${new Date(limit).toLocaleTimeString()}.`,
                `Yritä uudelleen klo ${new Date(limit).toLocaleTimeString()} jälkeen.`,
              )
            : result
              ? tr(
                  "No photo available. Choose your own or save without one.",
                  "Kuvaa ei löytynyt. Valitse oma kuva tai tallenna ilman kuvaa.",
                )
              : loading}
        </Label>
      )}
      {canSuggest && (
        <Row>
          {!picture && (result || limit > 0) && (
            <Button
              label={t("Try again")}
              disabled={!!limit}
              onPress={() => {
                setPreview(undefined);
              }}
            />
          )}
          <Button
            kind="plain"
            label={tr("Dismiss", "Ohita")}
            onPress={() => dismiss(url)}
          />
        </Row>
      )}
      {failed && (
        <Label kind="error">
          {tr(
            "Choose a JPEG, PNG or WebP up to 3 MB.",
            "Valitse enintään 3 Mt:n JPEG-, PNG- tai WebP-kuva.",
          )}
        </Label>
      )}
      <Button
        icon="photo"
        label={tr("Choose a photo", "Valitse kuva")}
        onPress={pick}
        busy={picking}
      />
    </>
  );
}
