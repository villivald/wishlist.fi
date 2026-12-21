import { Label, Panel, useControls } from "./prototype/ui";

export function HowItWorks() {
  const { t } = useControls();
  return (
    <>
      <Label kind="title">{t("How Wishlist works")}</Label>
      <Panel tone={0}>
        <Label kind="bold">{t("Save a wish.")}</Label>
        <Label>
          {t(
            "Start with a title. Add a photo, a link or a few words about what you have in mind.",
          )}
        </Label>
      </Panel>
      <Panel tone={1}>
        <Label kind="bold">{t("Share your list.")}</Label>
        <Label>
          {t(
            "Choose who can see your wishes. Share the link when you send out an invitation.",
          )}
        </Label>
      </Panel>
      <Panel tone={2}>
        <Label kind="bold">{t("Allow reservations.")}</Label>
        <Label>
          {t(
            "Turn on reservations so friends can see which wishes are still available.",
          )}
        </Label>
      </Panel>
    </>
  );
}
