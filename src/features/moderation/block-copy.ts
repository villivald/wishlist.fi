import type { createTranslator } from "@/i18n/translator";
import type { BlockTarget } from "./blocks";
import type { ReportContext } from "./report-copy";

export function personToBlock({
  kind,
  targetId,
  username,
}: ReportContext): BlockTarget | undefined {
  if (
    !username ||
    !(kind === "profile" || kind === "invitation" || kind === "groupInvitation")
  )
    return;
  return { kind, targetId, username };
}

export function blockCopy(
  t: ReturnType<typeof createTranslator>,
  username: string,
  release = false,
) {
  return {
    title: release
      ? t("Unblock @{username}", { username })
      : t("Block @{username}", { username }),
    action: release ? t("Unblock") : t("Block account"),
    explanation: release
      ? t(
          "Invitations may be possible again. Canceled invitations stay canceled.",
        )
      : t(
          "Pending invitations between you will stop working. Neither of you can invite the other or transfer a list or group to the other.",
        ),
    retained: t(
      "Your public profiles, lists and wishes are hidden from each other while signed in. You keep shared lists, roles and reservations. Public pages still work when signed out, and valid guest links still work.",
    ),
    cancel: t("Cancel"),
    close: t("Close"),
    status: {
      saved: release
        ? t("Block removed.")
        : t("Account blocked. You can unblock it in Account."),
      unavailable: t("This item is unavailable or you no longer have access."),
      limited: t("Too many changes. Try again later."),
      retry: t("We couldn’t confirm the change. You can try again."),
    },
  };
}
