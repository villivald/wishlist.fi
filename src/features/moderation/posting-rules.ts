import { z } from "zod";
import type { createTranslator } from "@/i18n/translator";

export const postingVersion = 1;
export const acceptance = z.strictObject({
  version: z.literal(postingVersion),
  accept: z.literal(true),
});
export const postingStatus = z.strictObject({
  version: z.literal(postingVersion),
  accepted: z.boolean(),
});
export const postingMessages = {
  rules_required:
    "Accept the posting rules before saving. Reopen the editor to review them.",
  text_rejected:
    "Check the wording and remove threats, harassment, private details or spam.",
  link_rejected:
    "Use a direct public link to the product without login details or suspicious redirects.",
  image_rejected:
    "Choose another photo or save without one. This image was previously removed.",
} as const;
export type PostingCode = keyof typeof postingMessages;

export function postingErrorMessage(
  t: ReturnType<typeof createTranslator>,
  code: string,
) {
  return Object.hasOwn(postingMessages, code)
    ? t(postingMessages[code as PostingCode])
    : undefined;
}
export class PostingError extends Error {
  constructor(readonly code: PostingCode) {
    super(postingMessages[code]);
  }
}
export function postingCopy(t: ReturnType<typeof createTranslator>) {
  return {
    title: t("Before you post"),
    headings: [
      t("Respect others"),
      t("Photos and privacy"),
      t("Product links"),
    ],
    rules: [
      t(
        "Treat people with respect. No harassment, threats, hate speech or sexual exploitation.",
      ),
      t(
        "Only share photos and details you have permission to use. Keep other people’s private information out of your posts.",
      ),
      t("Use genuine product links. No scams, misleading links or spam."),
    ],
    help: t(
      "We check posts and may remove content. Report problems from the item menu or contact support@wishlist.fi.",
    ),
    accept: t("I agree to the posting rules"),
    failure: t("We couldn’t confirm your acceptance. Try again."),
  };
}
