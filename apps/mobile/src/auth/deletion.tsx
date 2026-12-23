import { useState } from "react";
import { Alert, Keyboard, View } from "react-native";
import { resolveLocale } from "@/i18n/config";
import type { DeletionReview } from "@/mobile-api/v1/deletion-contracts";
import { Button, Field, Label, Panel, useControls } from "../prototype/ui";
import type { Controller } from "../records/artwork";
import { useSharingRead } from "../records/sharing-read";
import type { State } from "./session";
import { GoogleAction } from "./google-action";

interface Props {
  controller: Controller;
  state: State;
  back: () => void;
}
const googleClient = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

function ImpactCount({ label, count }: { label: string; count: number }) {
  const { t } = useControls();
  return (
    <View
      accessible
      accessibilityLanguage={t.locale}
      accessibilityLabel={`${label}, ${count}`}
      style={{ flexDirection: "row", alignItems: "baseline", gap: 12 }}
    >
      <View style={{ flex: 1 }}>
        <Label>{label}</Label>
      </View>
      <View>
        <Label kind="bold">{count}</Label>
      </View>
    </View>
  );
}

export function AccountDeletion({ controller, state, back }: Props) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [revision, update] = useState(0);
  const { result } = useSharingRead(
    true,
    String(revision),
    (signal) => controller.deletionReview(signal),
    !!state.busy || state.notice === "stale_version",
    300000,
  );
  const refresh = () => {
    controller.resetNotice();
    update((n) => n + 1);
  };
  const keep = (
    <Button
      testID="keep-account"
      label={t("Keep my account")}
      disabled={state.busy}
      onPress={back}
    />
  );
  if (!result)
    return (
      <>
        {keep}
        <Label kind="note">
          {tr("Checking your account…", "Tarkistetaan tilisi tietoja…")}
        </Label>
      </>
    );
  if (typeof result === "string")
    return (
      <>
        {keep}
        <Label kind="error">
          {tr(
            "Couldn’t load the summary. Check your connection.",
            "Yhteenvedon lataus epäonnistui. Tarkista verkkoyhteys.",
          )}
        </Label>
        <Button label={t("Try again")} onPress={refresh} />
      </>
    );
  const d = result;
  return (
    <>
      <Label kind="bold">@{state.session?.user.username}</Label>
      <Label>
        {tr(
          "This permanently removes your profile, avatar, sign-in sessions and recovery codes. You lose any remaining Premium access and used promo codes. You can’t undo this.",
          "Profiilisi, profiilikuvasi, kirjautumisistuntosi ja palautuskoodisi poistetaan pysyvästi. Menetät jäljellä olevan Premium-ajan, eikä käytettyjä etukoodeja palauteta. Poistoa ei voi perua.",
        )}
      </Label>
      {keep}
      <Panel tone={0}>
        <Label kind="title">{t("What will be deleted")}</Label>
        <ImpactCount
          label={t("Lists deleted permanently")}
          count={d.deleteCount}
        />
        <ImpactCount
          label={t("Wishes deleted across all lists")}
          count={d.wishCount}
        />
        <ImpactCount
          label={t("List and wish images removed")}
          count={d.imageCount}
        />
        <Label kind="note">
          {t(
            "Your wishes are deleted from every list, along with their images and reservations. We also remove your identifiable uploads and text edits from other people’s content.",
          )}
        </Label>
        <Label kind="note">
          {t(
            "Removed images and your avatar become inaccessible immediately. Files are deleted in the background. Some older contributions cannot be linked to an account and may remain.",
          )}
        </Label>
      </Panel>
      <Panel>
        <Label kind="title">{t("Your owned lists")}</Label>
        <ImpactCount
          label={t("Lists transferred to another admin")}
          count={d.transferCount}
        />
        <ImpactCount
          label={t("Lists archived and inaccessible to everyone")}
          count={d.archiveCount}
        />
        <ImpactCount
          label={t("Your list memberships removed")}
          count={d.membershipCount}
        />
        <Label kind="note">
          {t(
            "The longest-serving eligible admin takes over a shared list. Without one, we delete personal lists and archive remaining shared content. Archiving ends all reservations on the list.",
          )}
        </Label>
        {d.lists.map((l) => (
          <Label kind="bold" key={l.id}>
            {l.title} ·{" "}
            {l.successor
              ? t("Transfer to {value0}", { value0: `@${l.successor}` })
              : l.action === "delete"
                ? t("Deleted permanently")
                : tr("Archive", "Arkistoidaan")}
          </Label>
        ))}
        {d.listCount > d.lists.length && (
          <Label kind="note">
            {t(
              "{shown} of {total} owned lists. The totals above include all lists.",
              { shown: d.lists.length, total: d.listCount },
            )}
          </Label>
        )}
      </Panel>
      <Panel>
        <Label kind="title">{t("Reservations")}</Label>
        <ImpactCount
          label={t("Your active reservations")}
          count={d.reservationCount}
        />
        <ImpactCount
          label={tr("Groups you organize", "Järjestämäsi ryhmävaraukset")}
          count={d.organizedCount}
        />
        <ImpactCount
          label={tr(
            "Other groups you joined",
            "Muut ryhmävaraukset, joihin olet liittynyt",
          )}
          count={d.groupCount}
        />
        <Label kind="note">
          {t(
            "Group reservations pass to the earliest eligible participant who has joined. If nobody remains, the reservation ends. Your group memberships and pending invitations are removed.",
          )}
        </Label>
      </Panel>
      <Panel>
        <Label kind="title">{t("Subscriptions and payments")}</Label>
        <ImpactCount
          label={t("Subscriptions to cancel")}
          count={d.subscriptionCount}
        />
        <ImpactCount
          label={t("Pending checkouts to close")}
          count={d.checkoutCount}
        />
        {!!(d.subscriptionCount || d.checkoutCount) && (
          <>
            <Label>
              {t(
                "Deleting your account requests immediate subscription cancellation and closes unpaid checkouts. If Paddle is unavailable, we retry automatically.",
              )}
            </Label>
            <Label>
              {tr(
                "A payment in progress may still complete. Request refunds through Paddle. For help, contact support@wishlist.fi.",
                "Keskeneräinen maksu voi vielä toteutua. Pyydä hyvitystä Paddlelta. Saat apua osoitteesta support@wishlist.fi.",
              )}
            </Label>
          </>
        )}
      </Panel>
      <Button
        testID="reload-impact"
        label={t("Refresh deletion summary")}
        disabled={state.busy}
        onPress={refresh}
      />
      <Confirmation key={d.impactToken} {...{ d, controller, state }} />
    </>
  );
}

function Confirmation({
  d,
  controller,
  state,
}: Omit<Props, "back"> & { d: DeletionReview }) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [password, secret] = useState("");
  const [confirmation, type] = useState("");
  const locale = resolveLocale(t.locale);
  const busy = !!state.busy;
  const { method, impactToken } = d;
  const identityUnavailable =
    method === "setup" ||
    (method === "apple" && process.env.EXPO_PUBLIC_APPLE_SIGN_IN !== "1") ||
    (method === "google" && !d.googleConfirmed && !googleClient);
  if (identityUnavailable)
    return (
      <Label>
        {tr(
          "Set up a password in Profile and settings, then sign in again to continue.",
          "Luo salasana kohdassa Profiili ja asetukset ja kirjaudu sitten uudelleen sisään.",
        )}
      </Label>
    );
  if (method === "google" && !d.googleConfirmed && googleClient)
    return (
      <>
        {!!state.notice && (
          <Label kind="error">
            {tr(
              "Confirm with the Google account linked to Wishlist.",
              "Vahvista Wishlist-tiliisi yhdistetyllä Google-tilillä.",
            )}
          </Label>
        )}
        <GoogleAction
          label={tr("Confirm with Google", "Vahvista Google-tilillä")}
          disabled={busy}
          submit={() =>
            void controller.google(googleClient, { intent: "delete", locale })
          }
        />
      </>
    );
  function updateReview() {
    type("");
    secret("");
  }
  const label = t("Permanently delete account");
  const error =
    state.notice === "incorrect_password"
      ? t("Incorrect current password")
      : state.notice === "rate_limited"
        ? t("Too many attempts. Please try again later.")
        : state.notice === "stale_version"
          ? tr(
              "Your account changed. Refresh and review the summary again.",
              "Tilisi tiedot muuttuivat. Päivitä yhteenveto ja tarkista se uudelleen.",
            )
          : state.notice === "apple_canceled"
            ? tr("Confirmation canceled.", "Vahvistus peruttiin.")
            : state.notice
              ? tr(
                  "Couldn’t verify your identity. Check your connection and try again.",
                  "Henkilöllisyytesi vahvistaminen epäonnistui. Tarkista yhteys ja yritä uudelleen.",
                )
              : "";
  function confirm() {
    if (busy || confirmation !== "DELETE" || method === "setup") return;
    Keyboard.dismiss();
    Alert.alert(
      label,
      tr(
        "Your account will be deleted permanently. This cannot be undone.",
        "Tilisi poistetaan pysyvästi. Poistoa ei voi perua.",
      ),
      [
        { text: t("Cancel"), style: "cancel" },
        {
          text: label,
          style: "destructive",
          onPress: () => {
            updateReview();
            const fields = { impactToken, confirmation: "DELETE" as const };
            void controller.deleteAccount(
              method === "password"
                ? { ...fields, method, password }
                : method === "apple"
                  ? { ...fields, method, locale }
                  : { ...fields, method },
            );
          },
        },
      ],
    );
  }
  if (state.notice === "stale_version")
    return <Label kind="error">{error}</Label>;
  return (
    <Panel>
      <Label kind="title">{t("Confirm account deletion")}</Label>
      {method === "password" && (
        <Field
          testID="delete-password"
          label={t("Current password")}
          secureTextEntry
          textContentType="password"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={128}
          value={password}
          onChangeText={secret}
          editable={!busy}
        />
      )}
      {method === "apple" && (
        <Label>
          {tr(
            "After confirming, use the Apple Account linked to Wishlist.",
            "Vahvista lopuksi Wishlist-tiliisi yhdistetyllä Apple-tilillä.",
          )}
        </Label>
      )}
      <Field
        testID="delete-text"
        label={t("Type DELETE to confirm")}
        autoCorrect={false}
        autoCapitalize="characters"
        spellCheck={false}
        textContentType="none"
        value={confirmation}
        onChangeText={type}
        editable={!busy}
      />
      {!!error && <Label kind="error">{error}</Label>}
      <Button
        testID="delete-permanently"
        kind="danger"
        label={label}
        disabled={
          confirmation !== "DELETE" || (method === "password" && !password)
        }
        busy={busy}
        onPress={confirm}
      />
    </Panel>
  );
}
