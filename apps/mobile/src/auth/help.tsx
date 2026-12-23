import { useState } from "react";
import { Linking, AccessibilityInfo } from "react-native";
import { setStringAsync } from "expo-clipboard";
import { communityLinks } from "@/lib/community-links";
import { Button, Label, Panel, useControls } from "../prototype/ui";
import { liveWebsite } from "../records/links";

const support = "support@wishlist.fi";
export function Help() {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [failure, set] = useState<string>();
  const [copied, mark] = useState(false);
  const pages = [
    ["about", t("About and credits")],
    ["accessibility", t("Accessibility")],
    ["privacy", t("Privacy")],
    ["terms", t("Terms")],
    ["refunds", t("Refunds and cancellations")],
    ["premium", t("Free and Premium")],
    ["site-map", t("Site map")],
  ] as const;
  async function copy() {
    try {
      if (!(await setStringAsync(support))) throw new Error();
      mark(true);
      AccessibilityInfo.announceForAccessibility(
        tr("Email address copied", "Sähköpostiosoite kopioitu"),
      );
    } catch {
      set(
        tr(
          "Couldn’t copy. Use the address above.",
          "Kopiointi epäonnistui. Käytä yllä olevaa osoitetta.",
        ),
      );
    }
  }
  function link(label: string, url: string, id: string) {
    return (
      <Button
        key={id}
        kind="row"
        icon="arrow.up.right"
        testID={id}
        label={label}
        spokenLabel={`${label}${tr(", opens outside Wishlist", ", avautuu sovelluksen ulkopuolella")}`}
        onPress={() => {
          set(undefined);
          void Linking.openURL(url).catch(() =>
            set(
              tr(
                "Couldn’t open this link. Try again or contact support.",
                "Linkki ei avautunut. Yritä uudelleen tai ota yhteyttä tukeen.",
              ),
            ),
          );
        }}
      />
    );
  }
  return (
    <>
      <Panel tone={0}>
        <Label kind="title">{t("Get in touch")}</Label>
        <Label>{support}</Label>
        <Label kind="note">
          {tr(
            "Leave passwords, codes and private links out of your message.",
            "Älä lähetä salasanoja, koodeja tai yksityisiä linkkejä.",
          )}
        </Label>
        {link(
          tr("Email support", "Ota yhteyttä tukeen"),
          `mailto:${support}`,
          "email-support",
        )}
        <Button
          testID="copy-support"
          label={
            copied
              ? tr("Address copied", "Osoite kopioitu")
              : tr("Copy email address", "Kopioi sähköpostiosoite")
          }
          onPress={() => void copy()}
        />
      </Panel>
      {!!failure && <Label kind="error">{failure}</Label>}
      <Label kind="title">
        {tr("Privacy in this app", "Tietosuoja sovelluksessa")}
      </Label>
      <Label>
        {tr(
          "Wishlist Sessions uses no optional analytics or advertising. Website cookie choices are separate. You can change them in the website footer.",
          "Wishlist Sessions ei käytä valinnaista analytiikkaa eikä mainontaa. Verkkosivuston evästeasetukset ovat erilliset. Voit muuttaa niitä sivun alalaidasta.",
        )}
      </Label>
      <Label kind="title">
        {tr("On wishlist.fi", "Wishlist.fi-sivustolla")}
      </Label>
      <Label kind="note">
        {tr(
          "These links open the public website. Return to the app to continue with test data.",
          "Linkit avaavat julkisen verkkosivuston. Palaa sovellukseen jatkaaksesi testitiedoilla.",
        )}
      </Label>
      {pages.map(([path, label]) =>
        link(label, `${liveWebsite}/${t.locale}/${path}`, "info-" + path),
      )}
      <Label kind="title">
        {tr("Creator and community", "Tekijä ja yhteisö")}
      </Label>
      {link("villivald", "https://www.villivald.com/", "creator")}
      {link("Instagram", communityLinks.instagram, "instagram")}
      {link("Facebook", communityLinks.facebook, "facebook")}
    </>
  );
}
