"use client";
import {
  type ReactNode,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ActionFeedback } from "@/components/form/action-feedback";
import { EMPTY_ACTION_STATE } from "@/components/form/utils/to-action-state";
import styles from "@/components/shell.module.css";
import {
  ImagePicker,
  type SelectedImage,
} from "@/features/media/components/image-picker";
import type { MediaImage as ImageDetails } from "@/features/media/types";
import { suggestionUrl } from "@/features/media/utils/image-suggestion";
import { notifyFormChanged } from "@/i18n/form-changes";
import { Link } from "@/i18n/navigation";
import { useText } from "@/i18n/use-text";
import { listPath, wishPath } from "@/paths";
import { addWish, editWish } from "../actions/manage-wish";
import { currencies, priceInputValue, type WishCurrency } from "../utils/money";
import { WishCardPreview } from "./wish-card-preview";
import editor from "./wish-editor.module.css";

type WishValues = {
  id: string;
  title: string;
  description: string | null;
  externalUrl: string | null;
  priceMinor: number | null;
  currency: WishCurrency | null;
  priority: number | null;
  hidden: boolean;
  image: ImageDetails | null;
};

function Field({
  id,
  label,
  hint,
  errors,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  errors?: string[];
  children: ReactNode;
}) {
  const t = useText();
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children}
      <p
        id={`${id}-help`}
        className={errors?.length ? styles["error-text"] : styles.muted}
      >
        {errors?.map(t.message).join(" ") ?? hint}
      </p>
    </div>
  );
}

export function WishForm({
  listId,
  wish,
}: {
  listId: string;
  wish?: WishValues;
}) {
  const t = useText();

  const imageSection = useRef<HTMLDetailsElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [image, setImage] = useState<SelectedImage | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const previewUrl = image?.previewUrl;
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  const [state, action, pending] = useActionState(
    wish ? editWish.bind(null, listId, wish.id) : addWish.bind(null, listId),
    { ...EMPTY_ACTION_STATE, timestamp: 0 },
  );
  const prefix = useId();
  const defaults = {
    title: wish?.title ?? "",
    description: wish?.description ?? "",
    externalUrl: wish?.externalUrl ?? "",
    price: priceInputValue(wish?.priceMinor ?? null, t.locale),
    currency: wish?.currency ?? "EUR",
    priority: wish?.priority?.toString() ?? "",
  };

  const fieldValue = (name: keyof typeof defaults) => {
    const value = state.payload?.get(name);
    return typeof value === "string" ? value : defaults[name];
  };
  const [draft, setDraft] = useState(() => ({
    title: fieldValue("title"),
    externalUrl: fieldValue("externalUrl"),
    price: fieldValue("price"),
    currency: fieldValue("currency"),
    priority: fieldValue("priority"),
  }));
  const fieldProps = (name: keyof typeof defaults) => ({
    id: `${prefix}-${name}`,
    name,
    defaultValue: fieldValue(name),
    "aria-invalid": !!state.fieldErrors[name]?.length,
    "aria-describedby": `${prefix}-${name}-help`,
  });
  const showDetails =
    (["description", "price", "priority"] as const).some((name) =>
      Boolean(fieldValue(name) || state.fieldErrors[name]?.length),
    ) || Boolean(state.fieldErrors.currency?.length);

  return (
    <form
      ref={form}
      action={action}
      className={editor.layout}
      onChange={(event) => {
        const field = event.target;
        if (
          !(
            field instanceof HTMLInputElement ||
            field instanceof HTMLSelectElement
          ) ||
          !Object.hasOwn(draft, field.name)
        )
          return;
        const { name, value } = field;
        setDraft((previous) => ({ ...previous, [name]: value }));
        if (
          name === "externalUrl" &&
          imageSection.current &&
          suggestionUrl(value)
        )
          imageSection.current.open = true;
      }}
      onInvalidCapture={(event) => {
        const section =
          event.target instanceof Element
            ? event.target.closest("details")
            : null;
        if (section) section.open = true;
      }}
      aria-busy={pending || preparing}
    >
      <ActionFeedback state={state} />

      <div className={editor.panel}>
        <fieldset disabled={pending} className={editor.fields}>
          <legend className={styles["visually-hidden"]}>
            {t("Wish details")}
          </legend>

          <Field
            id={`${prefix}-title`}
            label={t("Title")}
            hint={t("The only required field. Up to 200 characters.")}
            errors={state.fieldErrors.title}
          >
            <input {...fieldProps("title")} required maxLength={200} />
          </Field>

          <Field
            id={`${prefix}-externalUrl`}
            label={t("Product link (optional)")}
            hint={t("A full link starting with https:// or http://.")}
            errors={state.fieldErrors.externalUrl}
          >
            <input {...fieldProps("externalUrl")} type="url" maxLength={2048} />
          </Field>

          <div className={editor.sections}>
            <details
              className={editor.section}
              ref={imageSection}
              open={Boolean(
                wish?.image || suggestionUrl(fieldValue("externalUrl")),
              )}
            >
              <summary>{t("Wish image")}</summary>
              <fieldset disabled={pending} className={editor.fields}>
                <legend className={styles["visually-hidden"]}>
                  {t("Wish image")}
                </legend>
                {removeImage && (
                  <input type="hidden" name="removeImage" value="on" />
                )}
                <ImagePicker
                  preparing={preparing}
                  setPreparing={(busy) => {
                    if (busy && imageSection.current)
                      imageSection.current.open = true;
                    setPreparing(busy);
                  }}
                  value={image}
                  onChange={(value) => {
                    if (imageSection.current) imageSection.current.open = true;
                    setImage(value);
                    if (value) setRemoveImage(false);
                    notifyFormChanged(form.current);
                  }}
                  resetKey={state.timestamp}
                  productUrl={draft.externalUrl}
                  listId={listId}
                  creating={!wish}
                  currentImage={wish?.image ?? null}
                  removing={removeImage}
                  onToggleRemoval={() => {
                    setRemoveImage((value) => !value);
                    notifyFormChanged(form.current);
                  }}
                />
              </fieldset>
            </details>
            <details
              className={editor.section}
              key={state.timestamp}
              open={showDetails}
            >
              <summary>{t("Description, price and priority")}</summary>
              <div className={editor.fields}>
                <Field
                  id={`${prefix}-description`}
                  label={t("Description (optional)")}
                  hint={t(
                    "Details, sizes, or anything worth remembering. Up to 4,000 characters.",
                  )}
                  errors={state.fieldErrors.description}
                >
                  <textarea
                    {...fieldProps("description")}
                    rows={4}
                    maxLength={4000}
                  />
                </Field>

                <div className={styles["form-row"]}>
                  <Field
                    id={`${prefix}-price`}
                    label={t("Price (optional)")}
                    hint={t(
                      "For example, 12.50 or 12,50. Leave blank for no price.",
                    )}
                    errors={state.fieldErrors.price}
                  >
                    <input
                      {...fieldProps("price")}
                      inputMode="decimal"
                      maxLength={20}
                    />
                  </Field>

                  <Field
                    id={`${prefix}-currency`}
                    label={t("Currency")}
                    hint={t("Required only when a price is entered.")}
                    errors={state.fieldErrors.currency}
                  >
                    <select {...fieldProps("currency")}>
                      <option value="">{t("Choose a currency")}</option>
                      {currencies.map((currency) => (
                        <option key={currency} value={currency}>
                          {currency}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                <Field
                  id={`${prefix}-priority`}
                  label={t("Priority (optional)")}
                  hint={t("Five stars is the highest priority.")}
                  errors={state.fieldErrors.priority}
                >
                  <select {...fieldProps("priority")}>
                    <option value="">{t("No priority")}</option>
                    {[1, 2, 3, 4, 5].map((priority) => (
                      <option key={priority} value={priority}>
                        {t.plural("{count} star", "{count} stars", priority)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </details>
          </div>
          <div
            key={`visibility-${state.timestamp}`}
            className={editor.visibility}
          >
            <label className={styles["checkbox-label"]}>
              <input
                type="checkbox"
                name="hidden"
                defaultChecked={
                  state.payload
                    ? state.payload.get("hidden") === "on"
                    : (wish?.hidden ?? false)
                }
                aria-describedby={`${prefix}-hidden-help`}
              />
              {t("Hide this wish from viewers")}
            </label>
            <p id={`${prefix}-hidden-help`} className={styles.muted}>
              {wish
                ? t(
                    "Only list admins can see hidden wishes. Hiding a wish ends its active reservation.",
                  )
                : t("Only list admins can see hidden wishes.")}
            </p>
          </div>
        </fieldset>
        <div className={styles.actions}>
          <button
            type="submit"
            disabled={pending || preparing}
            className={styles.button}
          >
            {pending ? t("Saving…") : wish ? t("Save changes") : t("Add wish")}
          </button>
          <Link href={wish ? wishPath(listId, wish.id) : listPath(listId)}>
            {t("Cancel")}
          </Link>
        </div>
      </div>
      <WishCardPreview
        title={draft.title}
        price={draft.price}
        currency={draft.currency}
        priority={draft.priority}
        selected={image}
        currentImage={removeImage ? null : (wish?.image ?? null)}
      />
    </form>
  );
}
