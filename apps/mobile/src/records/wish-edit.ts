import { normalizeWish } from "@/features/wish/service/schemas";
import type {
  WishAddress,
  WishReviewData,
  WishCommand,
} from "@/mobile-api/v1/wish-actions";
import type { Selection } from "./photo";

export type WishTarget = WishAddress & {
  kind: "manageWish";
  mode:
    | "edit"
    | "copy"
    | "move"
    | "delete"
    | "hide"
    | "unhide"
    | "fulfill"
    | "reopen";
};
export type EditFields = NonNullable<WishReviewData["fields"]>;
export type WishDraft = {
  fields: EditFields;
  photo?: Selection;
  remove: boolean;
};
export type EditCommand = Extract<WishCommand, { action: "save" }> & {
  photo?: Selection;
};

export function rebaseWish(
  base: EditFields,
  draft: WishDraft,
  latest: EditFields,
): WishDraft {
  const fields = { ...latest };
  for (const key of Object.keys(latest) as (keyof EditFields)[]) {
    if (draft.fields[key] !== base[key])
      Object.assign(fields, { [key]: draft.fields[key] });
  }
  // An amount and its currency always represent a single decision.
  if (
    base.price !== draft.fields.price ||
    base.currency !== draft.fields.currency
  ) {
    fields.price = draft.fields.price;
    fields.currency = draft.fields.currency;
  }
  return { ...draft, fields };
}
export function matchesSave(
  input: EditCommand,
  base: WishReviewData,
  latest: WishReviewData,
) {
  if (!latest.fields || input.photoAction === "replace") return false;
  const expected = normalizeWish(input);
  const actual = normalizeWish(latest.fields);
  return (
    (input.photoAction === "remove"
      ? !latest.image
      : base.image?.id === latest.image?.id) &&
    Object.keys(expected).every(
      (key) =>
        expected[key as keyof typeof expected] ===
        actual[key as keyof typeof actual],
    )
  );
}
