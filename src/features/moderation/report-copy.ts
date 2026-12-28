import type { createTranslator } from "@/i18n/translator";
import { reportReasons, type ReportTarget } from "./report";
export type ReportContext = ReportTarget & {
  title: string;
  imageId?: string;
  username?: string;
};

export function reasonLabels(t: ReturnType<typeof createTranslator>) {
  return {
    harassment: t("Harassment or threats"),
    unsafe: t("Harmful or inappropriate content"),
    privacy: t("Personal information"),
    spam: t("Spam or scam"),
    other: t("Something else"),
  };
}

export function reportCopy(
  t: ReturnType<typeof createTranslator>,
  { title, kind, targetId, imageId }: ReportContext,
) {
  const labels = {
    profile: t("Report profile"),
    list: t("Report list"),
    wish: t("Report wish"),
    image:
      kind === "list"
        ? t("Report list cover")
        : kind === "wish"
          ? t("Report wish photo")
          : kind === "profile"
            ? t("Report profile photo")
            : t("Report image"),
    invitation: t("Report invitation"),
    groupInvitation: t("Report invitation"),
  };
  const reasons = reasonLabels(t);
  const targets: ReportTarget[] = [{ kind, targetId }];
  if (imageId) targets.push({ kind: "image", targetId: imageId });
  return {
    reportOnly: kind === "list" || kind === "wish",
    menu:
      kind === "list" || kind === "wish"
        ? [labels[kind], title].join(", ")
        : t("More options for {title}", { title }),
    targets,
    labels,
    reasons: reportReasons.map((value) => ({ value, label: reasons[value] })),
    why: t("Why are you reporting this?"),
    details: t("Details (optional, up to 500 characters)"),
    privacy: t(
      "Only Wishlist support receives your report. Leave out contact details and private links.",
    ),
    send: t("Send report"),
    cancel: t("Cancel"),
    close: t("Close"),
    status: {
      sent: t("Report received. Wishlist support will review it."),
      unavailable: t("This item is unavailable or you no longer have access."),
      limited: t("Too many reports. Try again later."),
      retry: t("We couldn’t confirm receipt. You can safely try again."),
    },
  };
}
