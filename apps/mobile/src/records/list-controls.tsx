import { Image } from "expo-image";
import { useState } from "react";
import type { ListAccess } from "@/features/wishlist/list-access";
import type { ListReview, ListSettings } from "@/mobile-api/v1/records";
import {
  Button,
  Choices,
  Field,
  Label,
  Panel,
  Toggle,
  useControls,
} from "../prototype/ui";
import { Picture, type Controller } from "./artwork";
import { choosePhoto, type Selection } from "./photo";
import type { Draft } from "./list-settings";

export function Visibility({
  access,
  choose,
  enabled,
  enable,
  saved,
}: {
  access: ListAccess;
  choose: (value: ListAccess) => void;
  enabled: boolean;
  enable: (value: boolean) => void;
  saved?: ListSettings["visibility"];
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  return (
    <>
      <Label kind="bold">{t("List visibility")}</Label>
      <Choices
        items={[
          ["PUBLIC", t("Public")],
          ["PRIVATE", t("Invited people")],
          ["HIDDEN", t("Hidden")],
        ]}
        selected={access}
        choose={choose}
      />
      <Label kind="note">
        {access === "PUBLIC"
          ? fi
            ? "Kuka tahansa löytää listan Selaa-näkymästä."
            : "Anyone can find this list in Browse."
          : access === "PRIVATE"
            ? fi
              ? "Vain kutsutut ja vieraslinkin saaneet näkevät listan."
              : "Only invited people and guests with a guest link can view it."
            : fi
              ? "Vain sinä ja listan ylläpitäjät näette listan."
              : "Only you and list admins can see it."}
      </Label>
      {access === "HIDDEN" && saved && (
        <Label kind="note">
          {fi ? "Tallennettu näkyvyys" : "Saved audience"} ·{" "}
          {saved === "PRIVATE" ? t("Invited people") : t("Public")}
        </Label>
      )}
      {access === "PRIVATE" && !saved && (
        <Label kind="note">
          {fi
            ? "Yksityisen listan luominen edellyttää Premiumia."
            : "Creating a private list requires Premium."}
        </Label>
      )}
      {access !== "HIDDEN" && (
        <Toggle
          label={t("Reservations enabled")}
          value={enabled}
          onChange={enable}
        />
      )}
    </>
  );
}

export function CoverField({
  controller,
  current,
  selection,
  change,
}: {
  controller: Controller;
  current?: ListSettings["image"];
  selection?: Selection | null;
  change: (value?: Selection | null) => void;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const [picking, setPicking] = useState(false);
  const [failed, fail] = useState(false);
  const existing = selection === undefined ? current : null;
  async function pick() {
    if (picking) return;
    setPicking(true);
    fail(false);
    try {
      const photo = await choosePhoto();
      if (photo) change(photo);
    } catch {
      fail(true);
    } finally {
      setPicking(false);
    }
  }
  return (
    <>
      <Button
        testID="choose-cover"
        icon="photo"
        label={fi ? "Valitse kansikuva" : "Choose a cover photo"}
        onPress={() => void pick()}
        busy={picking}
      />
      {failed && (
        <Label kind="error">
          {fi
            ? "Valitse enintään 3 Mt:n JPEG-, PNG- tai WebP-kuva."
            : "Choose a JPEG, PNG or WebP up to 3 MB."}
        </Label>
      )}
      {(existing || selection) && (
        <Panel>
          {existing && (
            <Picture
              key={existing.id}
              source={existing}
              controller={controller}
              size="listTile"
            />
          )}
          {selection && (
            <Image
              accessible
              accessibilityLabel={
                selection.alt || (fi ? "Kansikuva" : "Cover photo")
              }
              source={{ uri: selection.uri }}
              style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 14 }}
              cachePolicy="none"
              contentFit="contain"
            />
          )}
          <Label kind="note">
            {fi
              ? "Kansikuva näkyy teeman kuvan sijaan."
              : "Your cover photo takes priority over the theme."}
          </Label>
          {selection ? (
            <Field
              testID="cover-description"
              key={selection.uri}
              label={
                fi
                  ? "Kuvan kuvaus (valinnainen)"
                  : "Image description (optional)"
              }
              value={selection.alt}
              maxLength={300}
              onChangeText={(alt) => change({ ...selection, alt })}
            />
          ) : (
            <Label>{existing?.alt}</Label>
          )}
          <Button
            testID="remove-cover"
            label={fi ? "Poista kansikuva" : "Remove cover photo"}
            onPress={() => change(current ? null : undefined)}
          />
        </Panel>
      )}
      {current && selection !== undefined && (
        <Button
          kind="plain"
          label={fi ? "Palauta nykyinen kansikuva" : "Restore current cover"}
          onPress={() => change(undefined)}
        />
      )}
    </>
  );
}

export function ReviewChanges({
  draft,
  review,
}: {
  draft: Draft;
  review: ListReview;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const { base, access, reservationsEnabled } = draft;
  return (
    <>
      <Label kind="heading">
        {fi ? "Tarkista muutokset" : "Review changes"}
      </Label>
      <Label kind="bold">{draft.title}</Label>
      {base.access !== access && (
        <Label>
          {access === "HIDDEN"
            ? fi
              ? "Vain ylläpitäjät näkevät listan. Vieraslinkit eivät toimi listan ollessa piilotettu. Kaikki voimassa olevat varaukset päättyvät."
              : "Only admins will see this list. Guest links will stop working while it’s hidden. All active reservations will end."
            : access === "PRIVATE"
              ? fi
                ? "Vain ylläpitäjät, hyväksytyt jäsenet ja voimassa olevan vieraslinkin saaneet näkevät listan. Käyttöoikeuden menettävien varaukset päättyvät."
                : "Only admins, accepted members and guests with active links will see this list. People who lose access will lose their reservations."
              : fi
                ? "Kuka tahansa voi nähdä listan kirjautumatta ja löytää sen Selaa-näkymästä."
                : "Anyone can view this list without signing in and find it in Browse."}
        </Label>
      )}
      {review.guestLinks > 0 && (
        <Label>
          {fi
            ? `Jälleen toimivia vieraslinkkejä on ${review.guestLinks}.`
            : `Guest links that will work again · ${review.guestLinks}`}
        </Label>
      )}
      {base.reservationsEnabled &&
        !reservationsEnabled &&
        access !== "HIDDEN" && (
          <Label>
            {fi
              ? "Nykyiset varaukset ja ryhmien jäsenyydet säilyvät. Uusia varauksia ei voi tehdä eikä ryhmiin voi kutsua tai liittyä."
              : "Existing reservations and group members stay in place. New reservations, group invitations and joining groups will pause."}
          </Label>
        )}
      {review.titles.length > 0 && (
        <Panel>
          <Label kind="bold">
            {fi ? "Päättyvät varaukset" : "Reservations that will end"}
          </Label>
          {review.titles.map((title, index) => (
            <Label key={index}>{title}</Label>
          ))}
        </Panel>
      )}
    </>
  );
}
