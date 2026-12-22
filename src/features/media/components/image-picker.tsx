"use client";
import { Check, Info, Trash2, Upload } from "lucide-react";
import {
  type ChangeEvent,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import shell from "@/components/shell.module.css";
import { useText } from "@/i18n/use-text";
import { MediaError, type MediaImage as ImageDetails } from "../types";
import { suggestionUrl } from "../utils/image-suggestion";
import { prepareUpload } from "../utils/prepare-upload";
import { ImagePreview } from "./image-preview";
import { ImageSuggestion } from "./image-suggestion";
import { ImageUploadGuidance } from "./image-upload-guidance";
import styles from "./media.module.css";
import { MediaImage } from "./media-image";

export type SelectedImage = {
  file: File;
  alt: string;
  previewUrl: string;
  source?: "link";
};
const subscribe = () => () => {};

export function ImagePicker({
  value,
  onChange,
  resetKey,
  preparing,
  setPreparing,
  productUrl,
  listId,
  creating = true,
  currentImage = null,
  removing = false,
  onToggleRemoval,
}: {
  value: SelectedImage | null;
  onChange: (image: SelectedImage | null) => void;
  resetKey: number;
  preparing: boolean;
  setPreparing: (busy: boolean) => void;
  productUrl: string;
  listId: string;
  creating?: boolean;
  currentImage?: ImageDetails | null;
  removing?: boolean;
  onToggleRemoval?: () => void;
}) {
  const t = useText();

  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const selectedHeading = useRef<HTMLHeadingElement>(null);
  const focusSelection = useRef(false);
  const [error, setError] = useState("");
  const [skippedUrl, setSkippedUrl] = useState("");
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const file = value?.file;
  const url = suggestionUrl(productUrl);

  useEffect(() => {
    // Restore the native selection after React resets a form with validation errors.
    if (file && input.current) {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.current.files = transfer.files;
      input.current.setCustomValidity("");
      if (focusSelection.current) {
        selectedHeading.current?.focus();
        focusSelection.current = false;
      }
    } else if (input.current) {
      input.current.value = "";
    }
  }, [file, resetKey]);

  const select = async (event: ChangeEvent<HTMLInputElement>) => {
    const field = event.currentTarget;
    const source = field.files?.[0];
    if (!source) return;
    // Never let the original enter a form submission, including Enter on a text field.
    field.value = "";
    field.setCustomValidity(t("Preparing image…"));
    setPreparing(true);
    setError("");
    try {
      const prepared = await prepareUpload(source);
      if (field !== input.current) return;
      const transfer = new DataTransfer();
      transfer.items.add(prepared);
      field.files = transfer.files;
      field.setCustomValidity("");
      setSkippedUrl(url);
      focusSelection.current = true;
      onChange({
        file: prepared,
        alt: value?.alt ?? "",
        previewUrl: URL.createObjectURL(prepared),
      });
    } catch (reason) {
      if (field !== input.current) return;
      const message =
        reason instanceof MediaError
          ? reason.message
          : "Couldn’t resize this image. Choose a smaller one.";
      if (file) {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        field.files = transfer.files;
      }
      field.setCustomValidity(file ? "" : t.message(message));
      setError(message);
      uploadButton.current?.focus();
    } finally {
      setPreparing(false);
    }
  };

  const clear = () => {
    if (input.current) {
      input.current.value = "";
      input.current.setCustomValidity("");
    }
    setError("");
    onChange(null);
    uploadButton.current?.focus();
  };

  return (
    <div className={styles.picker}>
      <div className={styles["panel-header"]}>
        <h2 className={styles["panel-heading"]}>{t("Image (optional)")}</h2>
        <p className={styles.hint}>
          {creating
            ? t("The image is saved when you add the wish.")
            : t("Image changes are saved with the wish details.")}
        </p>
      </div>
      {currentImage && (
        <div className={styles["current-row"]} data-removing={removing}>
          <div className={styles["current-preview"]}>
            <MediaImage image={currentImage} compact sizes="72px" />
          </div>
          <div className={styles["current-copy"]}>
            <p className={styles["image-label"]}>{t("Current image")}</p>
            {!value && onToggleRemoval && (
              <button
                type="button"
                className={
                  removing ? shell["secondary-button"] : styles["quiet-button"]
                }
                disabled={preparing}
                onClick={onToggleRemoval}
              >
                {!removing && <Trash2 size={16} aria-hidden="true" />}
                {removing ? t("Keep current image") : t("Remove image")}
              </button>
            )}
          </div>
        </div>
      )}
      {removing && (
        <p className={styles["change-note"]} role="status">
          <Info size={17} aria-hidden="true" />
          <span>
            {t("The current image will be removed when you save changes.")}
          </span>
        </p>
      )}
      {!preparing && !value && url && skippedUrl !== url && (
        <ImageSuggestion
          key={url}
          url={url}
          listId={listId}
          onDismiss={() => {
            setSkippedUrl(url);
            uploadButton.current?.focus();
          }}
          onSelect={(image) => {
            setError("");
            setSkippedUrl(url);
            focusSelection.current = true;
            onChange(image);
          }}
        />
      )}
      {value && (
        <section
          className={styles["selected-image"]}
          aria-labelledby={`${id}-selected`}
        >
          <div className={styles["selection-header"]}>
            <h3
              id={`${id}-selected`}
              ref={selectedHeading}
              tabIndex={-1}
              className={styles["selection-heading"]}
            >
              <Check size={18} aria-hidden="true" />
              {t("Selected image")}
            </h3>
            <button
              type="button"
              className={styles["quiet-button"]}
              disabled={preparing}
              onClick={clear}
            >
              {t("Remove selected image")}
            </button>
          </div>
          <ImagePreview
            src={value.previewUrl}
            alt={value.alt || t("Selected image preview")}
          />
          <p className={styles.filename}>
            {value.source === "link"
              ? t("Image from product link")
              : value.file.name}
          </p>
          {currentImage && (
            <p className={styles["change-note"]} role="status">
              <Info size={17} aria-hidden="true" />
              <span>
                {t(
                  "The selected image will replace the current one when you save changes.",
                )}
              </span>
            </p>
          )}
          <div className={shell.field}>
            <label htmlFor={`${id}-alt`}>
              {t("Image description (optional)")}
            </label>
            <input
              id={`${id}-alt`}
              name="imageAlt"
              readOnly={preparing}
              maxLength={300}
              value={value.alt}
              onChange={(event) =>
                onChange({ ...value, alt: event.currentTarget.value })
              }
              aria-describedby={`${id}-alt-help`}
            />
            <p id={`${id}-alt-help`} className={shell["field-help"]}>
              {t(
                "Describe the image for people using screen readers. If blank, your wish title is used.",
              )}
            </p>
          </div>
        </section>
      )}
      <div className={styles["upload-area"]}>
        <label htmlFor={`${id}-file`} className={shell["visually-hidden"]}>
          {t("Image (optional)")}
        </label>
        <input
          ref={input}
          id={`${id}-file`}
          type="file"
          name="image"
          accept="image/jpeg,image/png,image/webp"
          className={shell["visually-hidden"]}
          tabIndex={-1}
          disabled={!ready}
          onChange={select}
          onInvalid={(event) => {
            event.preventDefault();
            uploadButton.current?.focus();
          }}
          aria-invalid={!!error}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
        />
        <button
          ref={uploadButton}
          type="button"
          className={`${shell["secondary-button"]} ${styles["upload-button"]}`}
          disabled={!ready || preparing}
          onClick={() => input.current?.click()}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
        >
          <Upload size={18} aria-hidden="true" />
          {t("Choose image")}
        </button>
        {preparing && <p role="status">{t("Preparing image…")}</p>}
        <ImageUploadGuidance kind="wish" id={`${id}-help`} compact />
        {error && (
          <p id={`${id}-error`} role="alert" className={shell["error-text"]}>
            {t.message(error)}
          </p>
        )}
        {!value && error && (
          <button
            type="button"
            className={styles["quiet-button"]}
            disabled={preparing}
            onClick={clear}
          >
            {t("Remove selected image")}
          </button>
        )}
      </div>
    </div>
  );
}
