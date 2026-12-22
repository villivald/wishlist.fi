import { requireNativeModule } from "expo";
import { File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import * as Picker from "expo-image-picker";
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import {
  MAX_IMAGE_BYTES,
  MAX_SOURCE_IMAGE_BYTES,
} from "@/features/media/types";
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

export function usePhotoPicker() {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const [picking, setPicking] = useState(false);
  const [error, fail] = useState("");
  async function pick(change: (photo: Selection) => void) {
    if (picking) return;
    setPicking(true);
    fail("");
    try {
      // Current representation with quality 1 lets iOS copy the original
      // to the picker's cache without rendering a full-resolution bitmap.
      const result = await Picker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
        preferredAssetRepresentationMode:
          Picker.UIImagePickerPreferredAssetRepresentationMode.Current,
      });
      if (result.canceled) return;
      const { uri: original, width, height } = result.assets[0];
      const source = new File(original);
      try {
        if (source.size > MAX_SOURCE_IMAGE_BYTES) {
          fail(t("Choose an image up to 20 MB."));
          return;
        }
        if (width > 16384 || height > 16384 || width * height > 64000000) {
          fail(
            t("Choose a photo up to 64 megapixels and 16,384 pixels per side."),
          );
          return;
        }
        if (!source.size) throw new Error();
        const processor = requireNativeModule<{
          prepare(uri: string, limit: number): Promise<string>;
        }>("WishlistPhoto");
        const uri = await processor.prepare(source.uri, MAX_IMAGE_BYTES);
        const file = new File(uri);
        if (!file.size || file.size > MAX_IMAGE_BYTES) throw new Error();
        change({ file, uri, alt: "" });
      } finally {
        // Only the picker's temporary copy belongs to us.
        if (source.uri.startsWith(Paths.cache.uri.replace(/\/?$/, "/"))) {
          try {
            source.delete();
          } catch {
            /* iOS may have evicted it already. */
          }
        }
      }
    } catch {
      fail(
        fi
          ? "Kuvan käsittely epäonnistui. Valitse toinen HEIC-, JPEG-, PNG- tai WebP-kuva."
          : "Couldn’t prepare this photo. Choose another still HEIC, JPEG, PNG or WebP image.",
      );
    } finally {
      setPicking(false);
    }
  }
  return { picking, pick, error };
}
export type PhotoPicker = ReturnType<typeof usePhotoPicker>;

export function PhotoHint({ picker }: { picker: PhotoPicker }) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  return picker.error ? (
    <Label kind="error">{picker.error}</Label>
  ) : (
    <Label kind="note">
      {picker.picking
        ? fi
          ? "Kuvaa valmistellaan…"
          : "Preparing photo…"
        : fi
          ? "Enintään 20 Mt. Suuret kuvat pienennetään automaattisesti."
          : "Up to 20 MB. Large photos are resized automatically."}
    </Label>
  );
}

export function PhotoField({
  picker,
  listId,
  url,
  controller,
  selected,
  replacing,
  change,
}: {
  picker: PhotoPicker;
  listId: string;
  url: string;
  controller: Controller;
  selected?: Selection;
  replacing?: boolean;
  change: (photo?: Selection) => void;
}) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const { picking } = picker;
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
                editable={!picking}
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
                label={
                  replacing
                    ? tr("Discard replacement", "Hylkää uusi kuva")
                    : tr("Remove photo", "Poista kuva")
                }
                disabled={picking}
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
      <PhotoHint picker={picker} />
      <Button
        icon="photo"
        testID="choose-wish-photo"
        label={
          replacing
            ? tr("Replace image", "Vaihda kuva")
            : tr("Choose a photo", "Valitse kuva")
        }
        onPress={() =>
          void picker.pick((photo) => {
            dismiss(url);
            change(photo);
          })
        }
        busy={picking}
      />
    </>
  );
}
