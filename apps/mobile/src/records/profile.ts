import { RequestError } from "../auth/api";
import type { Controller } from "./artwork";

export type Profile = Awaited<ReturnType<Controller["profile"]>>;
export function fields(profile: Profile) {
  return {
    name: profile.name ?? "",
    username: profile.username,
    description: profile.description ?? "",
  };
}
export type Draft = ReturnType<typeof fields>;
export function same(a: Draft, b: Draft) {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.username === b.username
  );
}

// A lost response can mean a successful write. Only read on a status check,
// even if the previous write failed or the app was suspended.
export async function submitProfile(
  controller: Pick<Controller, "profile" | "saveProfile">,
  input: Parameters<Controller["saveProfile"]>[0],
  mode: "save" | "check",
  signal: AbortSignal,
) {
  if (mode === "save") {
    try {
      await controller.saveProfile(input, signal);
      return "saved";
    } catch (error) {
      if (
        signal.aborted ||
        !(error instanceof RequestError) ||
        error.code !== "stale_version"
      )
        throw error;
    }
  }
  const latest = await controller.profile(signal);
  const actual = fields(latest);
  const imageId = latest.image?.id ?? null;
  // A new server-generated ID alone cannot prove which device uploaded it.
  // Show the latest version for review instead of guessing or retrying.
  if (
    same(actual, input) &&
    latest.showPremiumBadge === input.showPremiumBadge &&
    input.photoAction !== "replace" &&
    imageId === (input.photoAction === "remove" ? null : input.previousImageId)
  )
    return "saved";
  if (
    latest.showPremiumBadge === input.previousShowPremiumBadge &&
    imageId === input.previousImageId &&
    same(actual, {
      username: input.previousUsername,
      name: input.previousName ?? "",
      description: input.previousDescription ?? "",
    })
  )
    return "original";
  return latest;
}
