import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { Alert, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { guestLinkSchema } from "@/features/guest/service/schemas";
import type { LinkChange } from "@/mobile-api/v1/guest-contracts";
import {
  Button,
  Choices,
  Field,
  Label,
  Panel,
  Toggle,
  styles,
  useControls,
} from "../prototype/ui";
import { RequestError } from "../auth/api";
import type { Controller } from "./artwork";
import { Pagination } from "./pagination";
import { useSharingRead } from "./sharing-read";
import { useOpenGuest, useGuestVisible } from "./guest-view";
import { guestLink, liveWebsite } from "./links";
import { LinkActions } from "./share";

type Props = {
  origin: string;
  controller: Controller;
  listId: string;
  active: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
  cancelRef: Ref<() => void>;
};
export function GuestLinks({
  origin,
  controller,
  listId,
  active,
  busy,
  setBusy,
  close,
  cancelRef,
}: Props) {
  const { t, c } = useControls();
  const locale = t.locale === "fi" ? "fi" : "en";
  const tr = (en: string, fi: string) => (locale === "fi" ? fi : en);
  const [page, go] = useState(1);
  const [label, type] = useState("");
  const [days, choose] = useState("7");
  const [approvedHidden, approve] = useState<boolean>();
  const live = origin === liveWebsite;
  const previewing = useGuestVisible();
  const [created, store] =
    useState<Awaited<ReturnType<Controller["manageLinks"]>>>();
  const [error, warn] = useState("");
  const open = useOpenGuest();
  const task = useRef<AbortController | null>(null);
  const { result, refresh } = useSharingRead(
    active,
    String(page),
    (signal) => controller.links(listId, page, signal),
    busy || previewing,
    10000,
  );
  const confirmed =
    typeof result === "object" && approvedHidden === result.hidden;
  if (typeof result === "object" && approvedHidden !== undefined && !confirmed)
    approve(undefined);
  const current =
    created &&
    typeof result === "object" &&
    result.items.find(
      (item) => item.id === created.id && !item.revoked && !item.expired,
    );
  const ready = !!current;
  const dirty = label.trim() || confirmed || days !== "7";
  function discard(done: () => void) {
    if (busy) return;
    if (!created && !dirty) {
      done();
      return;
    }
    Alert.alert(
      created
        ? tr("Finished copying?", "Kopioitko linkin?")
        : tr("Discard guest link draft?", "Hylätäänkö vieraslinkin luonnos?"),
      created
        ? tr(
            "You can’t retrieve this address later. The link stays valid until it expires or you revoke it.",
            "Osoitetta ei voi hakea myöhemmin. Linkki toimii, kunnes se vanhenee tai poistat sen.",
          )
        : tr(
            "Your unsaved changes will be lost.",
            "Tallentamattomat muutokset katoavat.",
          ),
      [
        { text: t("Cancel"), style: "cancel" },
        { text: tr("Continue", "Jatka"), onPress: done },
      ],
    );
  }
  const back = () => discard(close);
  useImperativeHandle(cancelRef, () => back);
  useEffect(() => () => task.current?.abort(), []);
  async function save(change: LinkChange) {
    if (!active || busy || task.current) return;
    const job = new AbortController();
    task.current = job;
    const timer = setTimeout(() => job.abort(), 24000);
    setBusy(true);
    warn("");
    try {
      const next = await controller.manageLinks(listId, change, job.signal);
      if (next) {
        type("");
        choose("7");
        approve(undefined);
        go(1);
        refresh();
        store(next);
      }
    } catch (reason) {
      const code = reason instanceof RequestError ? reason.code : "connection";
      warn(
        code === "rate_limited"
          ? tr(
              "Too many changes. Try again later.",
              "Liian monta muutosta. Yritä myöhemmin uudelleen.",
            )
          : code === "unavailable" || code === "premium_required"
            ? tr(
                "Access changed. Review the current settings.",
                "Käyttöoikeudet muuttuivat. Tarkista asetukset.",
              )
            : tr(
                "Couldn’t confirm the change. Check Your links before trying again. Revoke a lost link before replacing it.",
                "Muutosta ei voitu vahvistaa. Tarkista omat linkit ennen uutta yritystä. Poista kadonnut linkki ennen uuden luomista.",
              ),
      );
      approve(undefined);
    } finally {
      clearTimeout(timer);
      task.current = null;
      setBusy(false);
    }
  }
  const revoke = tr("Revoke guest link", "Poista vieraslinkki");
  const title = tr("Guest links", "Vieraslinkit");
  const valid = guestLinkSchema.safeParse({ label, days }).success;
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.paper }}
      onAccessibilityEscape={back}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={styles.header}>
          <Button
            kind="plain"
            icon="chevron.left"
            navigation
            compact
            label={tr("Back", "Takaisin")}
            disabled={busy}
            onPress={back}
          />
          {busy && <Label kind="note">{tr("Saving…", "Tallennetaan…")}</Label>}
        </View>
        <ScrollView
          key={created?.id ?? page}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          pointerEvents={busy ? "none" : "auto"}
          accessibilityElementsHidden={busy}
          contentContainerStyle={styles.content}
        >
          <Label kind="heading">{title}</Label>
          {!!error && <Label kind="error">{error}</Label>}
          {!result ? (
            <Label kind="note">{tr("Loading…", "Ladataan…")}</Label>
          ) : typeof result === "string" ? (
            <>
              <Label kind="error">
                {result === "missing"
                  ? tr(
                      "You can no longer manage this list.",
                      "Et voi enää hallita tätä listaa.",
                    )
                  : tr("Check your connection.", "Tarkista verkkoyhteys.")}
              </Label>
              <Button label={t("Try again")} onPress={refresh} />
            </>
          ) : (
            <>
              {result.hidden && (
                <Label kind="bold">
                  {tr(
                    "This list is hidden. Links pause until the list is visible again. Expiry dates stay the same.",
                    "Lista on piilotettu. Linkit toimivat vasta, kun lista on taas näkyvissä. Voimassaoloajat eivät muutu.",
                  )}
                </Label>
              )}
              {created ? (
                <Panel tone={0}>
                  {ready ? (
                    <>
                      <Label kind="title">{current.label}</Label>
                      <Label>
                        {tr(
                          "Copy this link now. The address is shown only once.",
                          "Kopioi linkki nyt. Osoite näytetään vain kerran.",
                        )}
                      </Label>
                      <Label kind="note">
                        {live
                          ? tr(
                              "Anyone with this link can see available wishes without signing in. Share it only with people you trust.",
                              "Linkin saanut näkee vapaat toiveet kirjautumatta. Jaa linkki vain luotettaville henkilöille.",
                            )
                          : tr(
                              "Anyone with this link can see available wishes without signing in. Test it here or paste it into Open test link.",
                              "Linkin saanut näkee vapaat toiveet kirjautumatta. Kokeile linkkiä tässä tai liitä se kohtaan Avaa testilinkki.",
                            )}
                      </Label>
                      <LinkActions
                        primary
                        url={guestLink(origin, locale, created.token)}
                        locale={locale}
                      />
                      {!live && !result.hidden && (
                        <Button
                          testID="preview-guest"
                          label={tr("Open guest view", "Avaa vierasnäkymä")}
                          onPress={() => open(created.token, locale)}
                        />
                      )}
                    </>
                  ) : (
                    <Label>
                      {tr(
                        "Check the link status before sharing.",
                        "Tarkista linkin tila ennen jakamista.",
                      )}
                    </Label>
                  )}
                  <Button
                    testID="finish-guest"
                    label={tr("Done", "Valmis")}
                    onPress={() => discard(() => store(undefined))}
                  />
                </Panel>
              ) : (
                <>
                  {result.premium ? (
                    <Panel>
                      <Label kind="title">
                        {tr("Create a guest link", "Luo vieraslinkki")}
                      </Label>
                      <Field
                        label={tr("Link label", "Linkin nimi")}
                        value={label}
                        testID="guest-label"
                        maxLength={80}
                        onChangeText={(value) => {
                          type(value);
                          approve(undefined);
                        }}
                      />
                      <Label kind="bold">{tr("Valid for", "Voimassa")}</Label>
                      <Choices
                        items={[
                          ["1", tr("1 day", "1 päivä")],
                          ["7", tr("7 days", "7 päivää")],
                          ["30", tr("30 days", "30 päivää")],
                        ]}
                        selected={days}
                        choose={(value) => {
                          choose(value);
                          approve(undefined);
                        }}
                      />
                      <Label kind="note">
                        {tr(
                          "Guests only see available wishes. They can’t reserve, edit or join.",
                          "Vieraat näkevät vain vapaat toiveet. He eivät voi varata, muokata tai liittyä listalle.",
                        )}
                      </Label>
                      <Toggle
                        testID="confirm-guest"
                        label={tr(
                          "Anyone with this link can view the list without signing in when it’s visible.",
                          "Linkin saanut voi katsella näkyvää listaa kirjautumatta.",
                        )}
                        value={confirmed}
                        onChange={(value) =>
                          approve(value ? result.hidden : undefined)
                        }
                      />
                      <Button
                        testID="create-guest"
                        kind="primary"
                        label={tr("Create guest link", "Luo vieraslinkki")}
                        disabled={!confirmed || !valid}
                        onPress={() =>
                          void save({
                            action: "create",
                            label,
                            days: Number(days),
                            confirmed: true,
                            hidden: result.hidden,
                          })
                        }
                      />
                    </Panel>
                  ) : (
                    <Label>
                      {tr(
                        "New links require the list owner’s Premium. Existing links keep their expiry dates.",
                        "Uudet linkit edellyttävät listan omistajan Premium-tilausta. Nykyisten linkkien voimassaoloajat eivät muutu.",
                      )}
                    </Label>
                  )}
                  <Label kind="title">{tr("Your links", "Omat linkit")}</Label>
                  {!result.items.length && (
                    <Label kind="note">
                      {tr(
                        "No guest links on this page.",
                        "Tällä sivulla ei ole vieraslinkkejä.",
                      )}
                    </Label>
                  )}
                  {result.items.map((item) => {
                    const expired = item.expired;
                    return (
                      <Panel key={item.id}>
                        <Label kind="bold">{item.label}</Label>
                        <Label>
                          {item.revoked
                            ? tr("Revoked", "Poistettu")
                            : expired
                              ? tr("Expired", "Vanhentunut")
                              : result.hidden
                                ? tr("Paused", "Keskeytetty")
                                : tr("Active", "Voimassa")}
                        </Label>
                        <Label kind="note">
                          {tr("Expires", "Vanhenee")} ·{" "}
                          {new Date(item.expiresAt).toLocaleString(locale)}
                        </Label>
                        {!expired && !item.revoked && (
                          <Button
                            kind="danger"
                            label={revoke}
                            testID={`disable-guest-${item.id}`}
                            onPress={() =>
                              Alert.alert(
                                revoke,
                                item.label +
                                  "\n" +
                                  tr(
                                    "Anyone using this link will lose guest access.",
                                    "Tätä linkkiä käyttävät menettävät vieraspääsyn.",
                                  ),
                                [
                                  { text: t("Cancel"), style: "cancel" },
                                  {
                                    text: revoke,
                                    style: "destructive",
                                    onPress: () =>
                                      void save({
                                        action: "revoke",
                                        confirmed: true,
                                        id: item.id,
                                      }),
                                  },
                                ],
                              )
                            }
                          />
                        )}
                      </Panel>
                    );
                  })}
                  <Pagination
                    page={page}
                    totalPages={result.totalPages}
                    go={go}
                  />
                </>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
