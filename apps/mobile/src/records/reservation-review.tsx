import { resolveLocale } from "@/i18n/config";
import { useEffect, useRef, useState } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Toggle,
  Choices,
  Label,
  Panel,
  styles,
  useControls,
} from "../prototype/ui";
import { RequestError } from "../auth/api";
import type { Controller } from "./artwork";
import type { Change } from "./changes";
import type { Review } from "./history";
import { useRecords } from "./use-records";
import { LoadingRecords } from "./screen";

// Only IDs survive navigation. Recheck the wish and the exact reservation
// before enabling release, including a return from the background.
export function ReservationReview({
  target,
  controller,
  back,
  submit,
  started,
  reservations,
  setBusy,
  disabled,
  saving,
}: {
  target: Review;
  controller: Controller;
  started: (id: string) => void;
  reservations: () => void;
  setBusy: (value: boolean) => void;
  back: () => void;
  submit: (change: Change) => void;
  disabled: boolean;
  saving: boolean;
}) {
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [perspective, choose] = useState<"owner" | "visitor">("owner");
  const { listId, wishId, action } = target;
  const [mode, chooseMode] = useState(
    target.action === "convert" ||
      (target.action === "reserve" && target.together)
      ? "together"
      : "alone",
  );
  const together = mode === "together";
  const [consent, agree] = useState(false);
  const [failure, warn] = useState("");
  const job = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      if (job.current) setBusy(false);
      job.current?.abort();
      job.current = null;
    },
    [setBusy],
  );
  async function start() {
    if (
      !consent ||
      disabled ||
      job.current ||
      !(target.action === "reserve" || target.action === "convert")
    )
      return;
    const task = new AbortController();
    job.current = task;
    setBusy(true);
    const timeout = setTimeout(() => task.abort(), 24000);
    try {
      let id: string;
      if (target.action === "convert") {
        id = target.reservationId;
        await controller.changeGroup(
          id,
          { action: "convert", consent: true },
          task.signal,
        );
      } else
        id = await controller.startGroup(
          { listId, wishId, consent: true },
          task.signal,
        );
      if (job.current === task) started(id);
    } catch (error) {
      if (job.current !== task) return;
      agree(false);
      warn(
        error instanceof RequestError && error.code === "unavailable"
          ? tr(
              "This wish is unavailable or reservations are disabled.",
              "Toive ei ole saatavilla tai varaukset on poistettu käytöstä.",
            )
          : tr(
              "Couldn’t confirm the reservation. Check My reservations before trying again.",
              "Varausta ei voitu vahvistaa. Tarkista Omat varaukset ennen uutta yritystä.",
            ),
      );
    } finally {
      clearTimeout(timeout);
      if (job.current === task) {
        job.current = null;
        setBusy(false);
      }
    }
  }
  const [request] = useState(() => ({ kind: "wish" as const, listId, wishId }));
  const { result, refresh } = useRecords(
    controller,
    request,
    resolveLocale(t.locale),
  );
  const wish =
    typeof result === "object" && result.kind === "wish" ? result.wish : null;
  const matches =
    wish &&
    (target.action === "reserve"
      ? wish.reservation.state === "available"
      : target.action === "revoke"
        ? !!wish.management &&
          wish.reservation.state === "reserved" &&
          wish.reservation.reservationId === target.reservationId
        : wish.reservation.state === "mine" &&
          wish.reservation.reservationId === target.reservationId);
  const { fontScale, height } = useWindowDimensions();
  const inline = fontScale > 1.55 || height < 600;
  const confirm =
    matches &&
    action !== "privacy" &&
    (failure ? (
      <>
        <Label kind="error">{failure}</Label>
        <Button label={t("View my reservations")} onPress={reservations} />
      </>
    ) : together ? (
      <Button
        kind="primary"
        label={t("Start group reservation")}
        testID="start-group"
        disabled={disabled || !consent}
        onPress={() => void start()}
      />
    ) : (
      <Button
        kind={action === "reserve" ? "primary" : "danger"}
        disabled={disabled}
        testID={
          action === "reserve"
            ? "confirm-reservation"
            : action === "revoke"
              ? "confirm-revoke"
              : "confirm-release"
        }
        label={
          action === "reserve"
            ? tr("Confirm reservation", "Vahvista varaus")
            : action === "revoke"
              ? t("Revoke reservation")
              : tr("Release this wish", "Vapauta toive")
        }
        onPress={() =>
          submit(
            target.action === "reserve"
              ? { kind: "reserve", listId, wishId }
              : {
                  kind: target.action === "revoke" ? "revoke" : "cancel",
                  listId,
                  wishId,
                  reservationId: target.reservationId,
                },
          )
        }
      />
    ));
  return (
    <SafeAreaView
      edges={action === "privacy" ? ["top", "left", "right"] : undefined}
      style={{ flex: 1, backgroundColor: c.paper }}
      onAccessibilityEscape={saving ? undefined : back}
    >
      <View style={styles.header}>
        <Button
          compact
          navigation
          kind="plain"
          icon={action === "privacy" ? "chevron.left" : undefined}
          label={action === "privacy" ? tr("Back", "Takaisin") : t("Cancel")}
          disabled={saving}
          onPress={back}
        />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Label kind="heading">
          {action === "privacy"
            ? tr("Who sees what?", "Mitä muut näkevät?")
            : action === "cancel"
              ? t("Cancel reservation")
              : action === "revoke"
                ? t("Revoke reservation")
                : together
                  ? t("Start group reservation")
                  : t("Reserve wish")}
        </Label>
        {!result ? (
          <LoadingRecords />
        ) : !wish || !matches ? (
          <>
            <Label kind="error">
              {result === "offline"
                ? tr(
                    "Couldn’t load your data. Check your connection.",
                    "Tietojen lataus ei onnistunut. Tarkista verkkoyhteys.",
                  )
                : tr(
                    "This wish or your access has changed. Check the latest details.",
                    "Toive tai käyttöoikeutesi on muuttunut. Tarkista tilanne.",
                  )}
            </Label>
            <Button label={t("Try again")} onPress={refresh} />
          </>
        ) : action === "privacy" ? (
          <>
            <Choices
              selected={perspective}
              choose={choose}
              items={[
                ["owner", tr("Owner", "Omistaja")],
                ["visitor", tr("Visitor", "Vierailija")],
              ]}
            />
            {perspective === "owner" ? (
              <Panel>
                <Label kind="title">{wish.wishlist.title}</Label>
                <Label>
                  {tr(
                    "The list owner sees that the wish is reserved. Your name stays private.",
                    "Listan omistaja näkee, että toive on varattu. Nimesi pysyy salassa.",
                  )}
                </Label>
                <Label kind="bold">{wish.title}</Label>
              </Panel>
            ) : (
              <Label>
                {tr(
                  "This wish is no longer available.",
                  "Tämä toive ei ole enää saatavilla.",
                )}
              </Label>
            )}
          </>
        ) : action === "revoke" ? (
          <>
            <Label kind="title">{wish.title}</Label>
            <Label kind="note">{wish.wishlist.title}</Label>
            <Label>
              {tr(
                "This ends the reservation for everyone involved. The wish can be reserved again if it’s available. You can’t undo this action.",
                "Varaus päättyy kaikilta osallistujilta. Toiveen voi varata uudelleen, jos se on saatavilla. Tätä toimintoa ei voi kumota.",
              )}
            </Label>
          </>
        ) : action === "cancel" ? (
          <>
            <Label kind="title">{wish.title}</Label>
            <Label kind="note">{wish.wishlist.title}</Label>
            <Label>
              {tr(
                "Others can reserve this wish again. Your favorites stay the same.",
                "Muut voivat varata toiveen uudelleen. Suosikkisi eivät muutu.",
              )}
            </Label>
          </>
        ) : (
          <>
            <Panel tone={2}>
              <Label kind="title">{wish.title}</Label>
              <Label>{wish.wishlist.title}</Label>
            </Panel>
            {action === "reserve" && !failure && (
              <Choices
                items={[
                  ["alone", tr("Just me", "Yksin")],
                  ["together", tr("Together", "Yhdessä")],
                ]}
                selected={mode}
                choose={(value) => {
                  if (!disabled) {
                    agree(false);
                    chooseMode(value);
                  }
                }}
              />
            )}
            {action === "reserve" && (
              <Label kind="note">
                {tr(
                  "The list owner may get a reservation email. It won’t include your name.",
                  "Listan omistaja voi saada varauksesta sähköpostin. Viestissä ei näy nimeäsi.",
                )}
              </Label>
            )}
            {together ? (
              <>
                <Label>
                  {tr(
                    "You organize the gift. Invite people after reserving. They choose whether to join. No payment is collected.",
                    "Sinä järjestät lahjan. Kutsu muut mukaan varauksen jälkeen. He päättävät itse liittymisestä. Maksua ei peritä.",
                  )}
                </Label>
                {action === "convert" && (
                  <Label kind="note">
                    {tr(
                      "Your existing reservation becomes a group reservation.",
                      "Nykyinen varauksesi muuttuu ryhmävaraukseksi.",
                    )}
                  </Label>
                )}
                {!failure && (
                  <Toggle
                    testID="group-consent"
                    value={consent}
                    onChange={(value) => {
                      if (!disabled) agree(value);
                    }}
                    label={t(
                      "Share my name and username with invitees and people who join this group.",
                    )}
                  />
                )}
              </>
            ) : (
              <>
                <Label>
                  {tr(
                    "You’ll be the one getting this gift.",
                    "Sinä hankit tämän lahjan.",
                  )}
                </Label>
                <Label kind="note">
                  {tr(
                    "Reserving doesn’t buy the item.",
                    "Varaus ei osta tuotetta.",
                  )}
                </Label>
              </>
            )}
          </>
        )}
        {inline && confirm}
      </ScrollView>
      {!inline && confirm && (
        <View style={[styles.action, { borderColor: c.border }]}>
          {confirm}
        </View>
      )}
    </SafeAreaView>
  );
}
