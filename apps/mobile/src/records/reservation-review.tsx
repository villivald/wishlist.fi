import { resolveLocale } from "@/i18n/config";
import { useState } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Choices,
  Label,
  Panel,
  styles,
  useControls,
} from "../prototype/ui";
import type { Reader } from "./artwork";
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
  disabled,
}: {
  target: Review;
  controller: Reader;
  back: () => void;
  submit: (change: Change) => void;
  disabled: boolean;
}) {
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [perspective, choose] = useState<"owner" | "visitor">("owner");
  const { listId, wishId, action } = target;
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
  const confirm = matches && action !== "privacy" && (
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
  );
  return (
    <SafeAreaView
      edges={action === "privacy" ? ["top", "left", "right"] : undefined}
      style={{ flex: 1, backgroundColor: c.paper }}
      onAccessibilityEscape={back}
    >
      <View style={styles.header}>
        <Button
          compact
          navigation
          kind="plain"
          icon={action === "privacy" ? "chevron.left" : undefined}
          label={action === "privacy" ? tr("Back", "Takaisin") : t("Cancel")}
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
            <Label>
              {tr(
                "You’ll be the one getting this gift. The owner sees that it’s reserved, but won’t see your name.",
                "Sinä hankit tämän lahjan. Omistaja näkee varauksen, mutta ei nimeäsi.",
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
