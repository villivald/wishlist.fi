import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Alert } from "react-native";
import type { Locale } from "@/i18n/config";
import type { LeaveRequest } from "@/mobile-api/v1/records";
import { RequestError } from "../auth/api";
import { Button, useControls } from "../prototype/ui";
import type { Controller } from "./artwork";

export type LeaveAction = {
  submit: (review: LeaveRequest) => void;
  pending?: string;
};

// Keep an in-flight departure alive across a background check or a list refresh.
// Re-read My lists even if the server reply was lost. Never retry a destructive tap.
export function useLeaveList(
  controller: Controller,
  locale: Locale,
  reload: () => void,
) {
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<string>();
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  async function submit(review: LeaveRequest) {
    if (active.current) return;
    const task = new AbortController();
    active.current = task;
    setPending(review.membershipId);
    const timeout = setTimeout(() => task.abort(), 15000);
    try {
      await controller.leaveList(review, task.signal);
      if (active.current === task)
        AccessibilityInfo.announceForAccessibilityWithOptions(
          tr("You left the list.", "Poistuit listalta."),
          { queue: true },
        );
    } catch (error) {
      if (active.current !== task) return;
      const code = error instanceof RequestError ? error.code : undefined;
      if (code === "session_required" || code === "verification_required")
        return;
      Alert.alert(
        tr("Check My lists", "Tarkista Omat listat"),
        code === "not_found" || code === "stale_version"
          ? tr(
              "The list or your membership has changed. Check your access before trying again.",
              "Lista tai jäsenyytesi on muuttunut. Tarkista käyttöoikeutesi ennen kuin yrität uudelleen.",
            )
          : code === "rate_limited"
            ? tr(
                "Too many attempts. Try again later.",
                "Liian monta yritystä. Yritä myöhemmin uudelleen.",
              )
            : tr(
                "We couldn’t confirm whether you left. Check your shared lists when you’re back online.",
                "Emme voineet vahvistaa poistumistasi. Tarkista jaetut listasi, kun verkkoyhteys toimii taas.",
              ),
      );
    } finally {
      clearTimeout(timeout);
      if (active.current === task) {
        active.current = null;
        setPending(undefined);
        reload();
      }
    }
  }
  return { leave: { submit, pending }, leaving: !!pending };
}

export function LeaveList({
  leave,
  title,
  membershipId,
  access,
  canManage,
}: Omit<LeaveRequest, "confirmed"> & { leave: LeaveAction; title: string }) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const busy = leave.pending === membershipId;
  const consequence = t(
    "Remove my membership. I will lose private access and any reservations that require it.",
  );
  const admin = fi
    ? "Lähettämäsi avoimet kutsut perutaan."
    : "Your pending invitations will be revoked.";
  // An alert can outlive the screen that opened it.
  const current = useRef(false);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  return (
    <Button
      kind="danger"
      label={busy ? t("Leaving…") : t("Leave list")}
      disabled={!!leave.pending}
      busy={busy}
      onPress={() =>
        Alert.alert(
          t("Leave this list?"),
          [title, consequence, canManage && admin].filter(Boolean).join("\n\n"),
          [
            { text: t("Cancel"), style: "cancel" },
            {
              text: fi ? "Poistu" : "Leave",
              style: "destructive",
              onPress: () => {
                if (current.current)
                  leave.submit({
                    membershipId,
                    access,
                    canManage,
                    confirmed: true,
                  });
              },
            },
          ],
        )
      }
    />
  );
}
