import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type ComponentRef,
} from "react";
import { Alert, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { GroupAction } from "@/mobile-api/v1/group-contracts";
import { formatWishPrice } from "@/features/wish/utils/money";
import { Button, Label, Panel, styles, useControls } from "../prototype/ui";
import { RequestError } from "../auth/api";
import type { Controller } from "./artwork";
import { useSharingRead } from "./sharing-read";
import {
  Invitation,
  Members,
  personName,
  type ReviewAction,
} from "./group-people";
import { Pagination } from "./pagination";
import type { GroupTarget } from "./links";

export function GroupInvitations({
  load,
  open,
}: {
  load: Controller["groupInbox"];
  open: (target: GroupTarget) => void;
}) {
  const { t } = useControls();
  const [page, go] = useState(1);
  const { result, refresh } = useSharingRead(
    true,
    String(page),
    (signal) => load(page, signal),
    false,
    15000,
  );
  if (
    !result ||
    (typeof result === "object" && !result.items.length && page === 1)
  )
    return null;
  return (
    <Panel tone={0}>
      <Label kind="title">{t("Group invitations")}</Label>
      {typeof result === "string" ? (
        <Button label={t("Try again")} onPress={refresh} />
      ) : (
        <>
          {result.items.map((item) => (
            <Button
              kind="row"
              testID={`group-invitation-${item.reservationId}`}
              key={item.invitationId}
              label={[
                item.title,
                item.inviter &&
                  t("Invited by {name}", { name: personName(item.inviter) }),
                new Date(item.expiresAt).toLocaleDateString(t.locale),
              ]
                .filter(Boolean)
                .join("\n")}
              onPress={() =>
                open({ kind: "group", reservationId: item.reservationId })
              }
            />
          ))}
          {page > result.totalPages ? (
            <Button
              label={t.locale === "fi" ? "Takaisin" : "Back"}
              onPress={() => go(1)}
            />
          ) : (
            result.totalPages > 1 && (
              <Pagination page={page} totalPages={result.totalPages} go={go} />
            )
          )}
        </>
      )}
    </Panel>
  );
}

type Props = {
  id: string;
  controller: Controller;
  active: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  cancelRef: Ref<() => void>;
  close: () => void;
  exit: () => void;
  switchAccount?: () => Promise<void>;
  openWish: (listId: string, wishId: string) => void;
};
export function GroupEditor({
  id,
  controller,
  active,
  busy,
  setBusy,
  cancelRef,
  close,
  exit,
  switchAccount,
  openWish,
}: Props) {
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [notice, announce] = useState("");
  const [error, warn] = useState("");
  const request = useRef<AbortController | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const { result, refresh } = useSharingRead(
    active,
    id,
    (signal) => controller.group(id, signal),
    busy,
    10000,
  );
  const group = typeof result === "object" ? result : null;
  const back = () => {
    if (!busy) close();
  };
  useImperativeHandle(cancelRef, () => back);
  useEffect(
    () => () => {
      if (request.current) setBusy(false);
      request.current?.abort();
      request.current = null;
    },
    [setBusy],
  );
  async function save(change: GroupAction) {
    if (!active || busy || request.current) return;
    const task = new AbortController();
    request.current = task;
    const timer = setTimeout(() => task.abort(), 24000);
    setBusy(true);
    warn("");
    announce("");
    try {
      await controller.changeGroup(id, change, task.signal);
      if (request.current !== task) return;
      if (["leave", "decline", "cancel"].includes(change.action)) {
        exit();
        return;
      }
      announce(
        change.action === "email"
          ? tr(
              "Invitation saved. Only an eligible account will receive an email.",
              "Kutsu tallennettu. Vain kutsuun oikeutettu käyttäjä saa sähköpostin.",
            )
          : t("Group reservation updated."),
      );
      refresh();
    } catch (reason) {
      if (request.current !== task) return;
      const code = reason instanceof RequestError ? reason.code : "connection";
      warn(
        code === "rate_limited"
          ? tr(
              "Too many changes. Try again later.",
              "Liian monta muutosta. Yritä myöhemmin uudelleen.",
            )
          : code === "unavailable" || code === "not_found"
            ? tr(
                "The group or invitation changed. Check the current details.",
                "Ryhmä tai kutsu muuttui. Tarkista tiedot.",
              )
            : tr(
                "Couldn’t confirm the change. Check the group and My reservations before trying again.",
                "Muutosta ei voitu vahvistaa. Tarkista ryhmä ja Omat varaukset ennen uutta yritystä.",
              ),
      );
      refresh();
    } finally {
      clearTimeout(timer);
      if (request.current === task) {
        request.current = null;
        setBusy(false);
        scroll.current?.scrollTo({ y: 0, animated: false });
      }
    }
  }
  const review: ReviewAction = (title, message, action, danger) =>
    Alert.alert(title, message, [
      { text: t("Cancel"), style: "cancel" },
      {
        text: title,
        style: danger ? "destructive" : "default",
        onPress: () => void save(action),
      },
    ]);
  return (
    <SafeAreaView
      onAccessibilityEscape={back}
      style={{ flex: 1, backgroundColor: c.paper }}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={styles.header}>
          <Button
            navigation
            compact
            disabled={busy}
            kind="plain"
            icon="chevron.left"
            label={tr("Back", "Takaisin")}
            onPress={back}
          />
          {busy && <Label kind="note">{tr("Saving…", "Tallennetaan…")}</Label>}
        </View>
        <ScrollView
          ref={scroll}
          pointerEvents={busy ? "none" : "auto"}
          accessibilityElementsHidden={busy}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={styles.content}
        >
          <Label kind="heading">
            {group?.role === "invited"
              ? t("Invitation to join")
              : t("Manage group reservation")}
          </Label>
          {!!notice && <Label kind="bold">{notice}</Label>}
          {!!error && <Label kind="error">{error}</Label>}
          {group ? (
            <>
              <Panel tone={0}>
                <Label kind="title">{group.wish.title}</Label>
                <Label>{group.wish.listTitle}</Label>
                {!!group.wish.description && (
                  <Label>{group.wish.description}</Label>
                )}
                {group.wish.priceMinor !== null && (
                  <Label>
                    {formatWishPrice(
                      group.wish.priceMinor,
                      group.wish.currency,
                      t,
                    )}
                  </Label>
                )}
                <Label kind="note">
                  {t("Coordinate a gift together. No payment is collected.")}
                </Label>
                {group.role !== "invited" && (
                  <Button
                    label={t("View wish")}
                    onPress={() =>
                      openWish(group.wish.wishlistId, group.wish.id)
                    }
                  />
                )}
              </Panel>
              {group.role === "invited" ? (
                <Invitation
                  key={group.invitationId}
                  group={group}
                  review={review}
                />
              ) : (
                <Members
                  busy={busy}
                  group={group}
                  controller={controller}
                  review={review}
                />
              )}
            </>
          ) : !result ? (
            <Label kind="note">{tr("Loading…", "Ladataan…")}</Label>
          ) : (
            <>
              <Label kind="error">
                {result === "missing"
                  ? t("This group is unavailable or you no longer have access.")
                  : tr("Check your connection.", "Tarkista verkkoyhteys.")}
              </Label>
              <Button label={t("Try again")} onPress={refresh} />
              <Button label={t("View my reservations")} onPress={exit} />
              {switchAccount && result === "missing" && (
                <Button
                  testID="switch-group-account"
                  label={tr("Switch account", "Vaihda tiliä")}
                  onPress={() =>
                    Alert.alert(
                      tr(
                        "Sign out and switch accounts?",
                        "Kirjaudutaanko ulos ja vaihdetaanko tiliä?",
                      ),
                      tr(
                        "Open this group after signing in again.",
                        "Avaa ryhmä uudelleen kirjautumisen jälkeen.",
                      ),
                      [
                        { text: t("Cancel"), style: "cancel" },
                        {
                          text: tr("Switch account", "Vaihda tiliä"),
                          onPress: () => void switchAccount(),
                        },
                      ],
                    )
                  }
                />
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
