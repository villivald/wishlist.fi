import type { ListSettings, SettingsSave } from "@/mobile-api/v1/records";
import type { Selection } from "./photo";

export type Draft = Pick<
  SettingsSave,
  "title" | "description" | "theme" | "access" | "reservationsEnabled"
> & { base: ListSettings; cover?: Selection | null };
export function draftFor(base: ListSettings): Draft {
  const { title, description, access, theme, reservationsEnabled } = base;
  return {
    base,
    title,
    description: description ?? "",
    access,
    theme,
    reservationsEnabled,
  };
}
const fields = [
  "title",
  "description",
  "access",
  "theme",
  "reservationsEnabled",
] as const;
export function changed(draft: Draft) {
  const original = draftFor(draft.base);
  return (
    fields.some((field) => draft[field] !== original[field]) ||
    !!draft.cover ||
    (draft.cover === null && !!draft.base.image)
  );
}
export function needsReview(draft: Draft) {
  return (
    draft.access !== draft.base.access ||
    (!draft.reservationsEnabled && draft.base.reservationsEnabled)
  );
}
export function requiresPremium(draft: Draft) {
  return (
    (draft.access === "PRIVATE" && draft.base.visibility !== "PRIVATE") ||
    (draft.theme !== "classic" && draft.theme !== draft.base.theme)
  );
}
export function saveFields(
  { base, cover, ...fields }: Draft,
  confirmation?: string,
): SettingsSave {
  return {
    ...fields,
    version: base.version,
    action: "save",
    confirmation,
    photoAction: cover ? "replace" : cover === null ? "remove" : "keep",
  };
}

// A replacement photo cannot be identified by its description. After a
// lost response require visual review before overwriting a different image.
export function compareList(
  input: SettingsSave,
  base: ListSettings,
  latest: ListSettings,
) {
  if (
    input.photoAction !== "replace" &&
    latest.access === input.access &&
    latest.theme === input.theme &&
    latest.title === input.title &&
    latest.description === (input.description || null) &&
    latest.reservationsEnabled === input.reservationsEnabled &&
    (input.photoAction === "remove"
      ? !latest.image
      : latest.image?.id === base.image?.id)
  )
    return "saved";
  return input.version === latest.version ? "original" : "conflict";
}
export function keepEdits(input: Draft, latest: ListSettings): Draft {
  const original = draftFor(input.base);
  const next = draftFor(latest);
  for (const key of fields)
    if (input[key] !== original[key])
      Object.assign(next, { [key]: input[key] });
  return { ...next, cover: input.cover };
}
