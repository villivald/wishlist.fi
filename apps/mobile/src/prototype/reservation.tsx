import { Group } from "./group";
import { Image } from "expo-image";
import { useState } from "react";

import { Card, WishPhoto } from "./collections";
import { Picks, SaveToggle, useCatalog } from "./discover";
import { selectItem, spokenWishInfo, wishSummary } from "./library";
import { reserveSample, releaseSample, start } from "./model";
import {
  art,
  Button,
  Email,
  Choices,
  Toggle,
  Label,
  Notice,
  Panel,
  Screen,
  styles,
  useDelay,
  useDemo,
} from "./ui";

export function Identity() {
  const { s, t, tr, page, go, set } = useDemo();
  const { waiting, run } = useDelay();
  const invitation =
    s.stacks[s.tab].includes("mail") && s.invite.status === "sent";
  const verify = page === "verify";
  const finish = () => {
    if (invitation) {
      set({
        ...start("start"),
        scenario: s.scenario,
        invite: s.invite,
        stacks: { ...start("start").stacks, mine: ["mine", "invitation"] },
      });
      return;
    }
    const stack = s.stacks.browse.slice(0, -2);
    const origin = stack.at(-1);
    if (origin === "welcome") {
      set({ ...s, signed: true, tab: "mine", stacks: start("start").stacks });
      return;
    }
    set({
      ...s,
      signed: true,
      stacks: {
        ...s.stacks,
        browse: [
          "browse",
          ...stack.filter((page) => page !== "welcome" && page !== "browse"),
        ],
      },
    });
  };
  return (
    <Screen
      title={verify ? tr("Verify email", "Vahvista sähköposti") : t("Sign in")}
      form
      busy={waiting}
      action={
        <Button
          kind="primary"
          label={
            verify
              ? tr("Verify and continue", "Vahvista ja jatka")
              : tr("Continue as Liisa", "Jatka käyttäjänä Liisa")
          }
          busy={waiting}
          onPress={() => run(verify ? finish : () => go("verify"))}
        />
      }
    >
      <Panel tone={1}>
        <Label kind="title">Liisa Koski</Label>
        <Email address="liisa@example.com" />
        <Label kind="note">{tr("Sample account", "Esimerkkitili")}</Label>
      </Panel>
      <Label>
        {verify
          ? tr(
              "Use the sample verification code. No email will be sent.",
              "Käytä esimerkkikoodia. Sähköpostia ei lähetetä.",
            )
          : invitation
            ? tr(
                "Sign in with the address that received the invitation.",
                "Kirjaudu osoitteella, johon kutsu lähetettiin.",
              )
            : tr(
                "Your place will be saved while you sign in.",
                "Pääset kirjautumisen jälkeen takaisin samaan näkymään.",
              )}
      </Label>
      {verify && (
        <Label kind="title" center>
          W I S H L I S T
        </Label>
      )}
    </Screen>
  );
}

export function Reservation() {
  const { s, t, tr, go, page, tab, set } = useDemo();
  const { waiting, run } = useDelay();
  const [perspective, view] = useState<"owner" | "visitor">("owner");
  const data = useCatalog();
  const wish =
    data.wishes.find((item) => item.id === s.selection[s.tab].wishes) ??
    data.wishes[0];
  const list =
    data.lists.find((item) => item.id === wish.list) ?? data.lists[0];
  const bouquet = wish.name,
    publicName = list.name;
  const mine = s.signed && s.reserved.includes(wish.id);
  const group = s.groups[wish.id];
  const pick = list.owner === "wishlist";
  const [mode, chooseMode] = useState<"alone" | "together">(
    s.groupMode ? "together" : "alone",
  );
  const together = mode === "together" || mine;
  const [consent, agree] = useState(false);
  const guest = s.scenario === "guest";
  const reserved = data.wishes.filter((item) => s.reserved.includes(item.id));
  const openWish = (id: string) => go("public", selectItem(s, "wishes", id));
  if (page === "welcome")
    return (
      <Screen
        title={tr("A little space for your wishes.", "Oma paikka toiveillesi.")}
      >
        <Image source={art.citrus} style={[styles.hero, { aspectRatio: 2 }]} />
        <Label>
          {t(
            "Keep your wishes in one place and share them with your people. There’s room for things you love and plans to make together.",
          )}
        </Label>
        {!s.signed && (
          <Button
            label={tr("Try a sample account", "Kokeile esimerkkitiliä")}
            kind="primary"
            onPress={() => go("login")}
          />
        )}
        <Button
          label={t("Browse wishlists")}
          onPress={() => (s.signed ? tab("browse", true) : go("browse"))}
        />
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
        <Picks />
        <Label kind="title">
          {tr("An idea for today", "Idea tälle päivälle")}
        </Label>
        <Card
          name={data.wishes[0].name}
          info={wishSummary(data.wishes[0])}
          source={art.tulips}
          onPress={() => openWish("flowers")}
        />
      </Screen>
    );
  if (page === "reservations")
    return (
      <Screen title={t("My reservations")}>
        {s.notice === "canceled" && (
          <Notice>{t("Reservation canceled.")}</Notice>
        )}
        {reserved.length ? (
          reserved.map((item) => (
            <Panel key={item.id}>
              {s.groups[item.id] && (
                <Label kind="bold">
                  {tr("Group reservation", "Ryhmävaraus")}
                </Label>
              )}
              <Card
                name={item.name}
                info={`${data.lists.find((l) => l.id === item.list)?.name} · @${data.lists.find((l) => l.id === item.list)?.owner}\n${wishSummary(item)}`}
                source={art[item.art]}
                onPress={() => openWish(item.id)}
              />
              {s.groups[item.id] ? (
                <Button
                  icon="person.2"
                  label={t("Manage group reservation")}
                  onPress={() => go("group", selectItem(s, "wishes", item.id))}
                />
              ) : (
                <Button
                  kind="danger"
                  label={t("Cancel reservation")}
                  spokenLabel={
                    reserved.length > 1
                      ? `${t("Cancel reservation")}, ${item.name}`
                      : t("Cancel reservation")
                  }
                  onPress={() => go("cancel", selectItem(s, "wishes", item.id))}
                />
              )}
            </Panel>
          ))
        ) : (
          <Panel>
            <Label kind="title">
              {tr("No reservations yet", "Ei vielä varauksia")}
            </Label>
            <Button
              label={t("Browse wishlists")}
              onPress={() => tab("browse", true)}
            />
          </Panel>
        )}
      </Screen>
    );
  if (s.unavailable.includes(wish.id))
    return (
      <Screen title={tr("Wish unavailable", "Toive ei ole saatavilla")}>
        <Notice error>
          {tr(
            "Someone else reserved this wish first. You have no reservation.",
            "Joku muu ehti varata toiveen. Sinulla ei ole varausta.",
          )}
        </Notice>
        <Button
          label={t("View my reservations")}
          onPress={() => tab("reservations", true)}
        />
      </Screen>
    );
  if (page === "group" && mine && group)
    return <Group title={bouquet} id={wish.id} owner={list.owner} />;
  if (page === "privacy" && mine)
    return (
      <Screen title={tr("Who sees what?", "Mitä muut näkevät?")}>
        <Choices
          selected={perspective}
          choose={view}
          items={[
            ["owner", tr("Owner", "Omistaja")],
            ["visitor", tr("Visitor", "Vierailija")],
          ]}
        />
        {perspective === "owner" ? (
          <Panel>
            <Label kind="note">
              {tr("Sample owner email", "Esimerkkiviesti omistajalle")}
            </Label>
            <Label kind="title">{publicName}</Label>
            <Label>
              {tr("This wish has been reserved.", "Tämä toive on varattu.")}
            </Label>
            <Label kind="bold">{bouquet}</Label>
          </Panel>
        ) : (
          <Label>
            {tr(
              "This wish is no longer available.",
              "Tämä toive ei ole enää saatavilla.",
            )}
          </Label>
        )}
      </Screen>
    );
  if (page === "cancel" && mine)
    return (
      <Screen
        title={
          group
            ? tr("Cancel group reservation", "Peru ryhmävaraus")
            : t("Cancel reservation")
        }
        form
        busy={waiting}
        action={
          <Button
            busy={waiting}
            kind="danger"
            label={tr("Release this wish", "Vapauta toive")}
            onPress={() => run(() => go("back", releaseSample(s, wish.id)))}
          />
        }
      >
        <Label kind="title">{bouquet}</Label>
        {group && (
          <Label kind="bold">
            {tr(
              "This ends the reservation for everyone and cancels all invitations.",
              "Tämä päättää kaikkien varauksen ja peruu kaikki kutsut.",
            )}
          </Label>
        )}
        <Label>
          {tr(
            "Others can reserve this wish again. Your favorites stay the same.",
            "Muut voivat varata toiveen uudelleen. Suosikkisi eivät muutu.",
          )}
        </Label>
      </Screen>
    );
  if (page === "reserve" && !pick && s.signed && !group)
    return (
      <Screen
        title={t("Reserve wish")}
        form
        busy={waiting}
        action={
          <Button
            busy={waiting}
            kind="primary"
            disabled={together && !consent}
            label={
              together
                ? t("Start group reservation")
                : tr("Confirm reservation", "Vahvista varaus")
            }
            onPress={() =>
              run(() => {
                const patch = reserveSample(s, wish.id, together, consent);
                if (together && patch.groups?.[wish.id])
                  go("group", patch, true);
                else go("back", patch);
              }, 1600)
            }
          />
        }
      >
        <Panel tone={2}>
          <Label kind="title">{bouquet}</Label>
          <Label>{`${publicName} · @${list.owner}`}</Label>
        </Panel>
        {!mine && (
          <Choices
            items={[
              ["alone", tr("Just me", "Yksin")],
              ["together", tr("Together", "Yhdessä")],
            ]}
            selected={mode}
            choose={chooseMode}
          />
        )}
        {together ? (
          <>
            <Label>
              {tr(
                "You organize the gift. Invite people after reserving. They choose whether to join. No payment is collected.",
                "Sinä järjestät lahjan. Kutsu muut mukaan varauksen jälkeen. He päättävät itse liittymisestä. Maksua ei peritä.",
              )}
            </Label>
            <Toggle
              value={consent}
              onChange={agree}
              label={t(
                "Share my name and username with invitees and people who join this group.",
              )}
            />
          </>
        ) : (
          <>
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
      </Screen>
    );
  return (
    <Screen
      title={bouquet}
      trailing={s.signed ? <SaveToggle category="wishes" /> : undefined}
      action={
        guest ? (
          <Button
            label={tr("Close guest view", "Sulje vierasnäkymä")}
            onPress={() => set(start("welcome"))}
          />
        ) : pick ? (
          <Button
            kind="primary"
            icon="doc.on.doc"
            label={
              s.signed
                ? tr("Copy wish", "Kopioi toive")
                : tr("Sign in to copy", "Kirjaudu kopioidaksesi")
            }
            onPress={() => go(s.signed ? "copy" : "login")}
          />
        ) : mine ? (
          <Button
            kind="primary"
            label={t("View my reservations")}
            onPress={() => tab("reservations", true)}
          />
        ) : (
          <Button
            kind="primary"
            label={s.signed ? t("Reserve wish") : t("Sign in to reserve")}
            onPress={() =>
              go(s.signed ? "reserve" : "login", { groupMode: false })
            }
          />
        )
      }
    >
      {s.notice === "copied" && (
        <Notice>{tr("Wish copied.", "Toive kopioitu.")}</Notice>
      )}
      {mine && (
        <Notice>
          {group
            ? tr("Group reservation", "Ryhmävaraus")
            : t("Reserved by you")}
        </Notice>
      )}
      {s.notice === "canceled" && <Notice>{t("Reservation canceled.")}</Notice>}
      {guest && <Label kind="bold">{t("Guest view · Read only")}</Label>}
      <WishPhoto source={art[wish.art]} label={bouquet} />
      <Label kind="bold" spokenLabel={spokenWishInfo(wishSummary(wish), tr)}>
        {wishSummary(wish)}
      </Label>
      <Label>{wish.note}</Label>
      <Label kind="note">{`${publicName} · @${list.owner}`}</Label>
      {pick && (
        <Label>
          {tr(
            "This collection is for inspiration. You can copy wishes to your own lists.",
            "Tältä listalta voit poimia ideoita omille listoillesi.",
          )}
        </Label>
      )}
      {s.signed && !pick && (
        <Button
          icon="person.2"
          label={
            group ? t("Manage group reservation") : t("Reserve with others")
          }
          onPress={() => {
            if (group) go("group");
            else go("reserve", { groupMode: true });
          }}
        />
      )}
      {s.signed && !pick && (
        <Button
          icon="doc.on.doc"
          label={tr("Copy wish", "Kopioi toive")}
          onPress={() => go("copy")}
        />
      )}
      {mine && (
        <>
          <Button
            label={tr("Who sees what?", "Mitä muut näkevät?")}
            onPress={() => go("privacy")}
          />
          {!group && (
            <Button
              kind="danger"
              label={t("Cancel reservation")}
              onPress={() => go("cancel")}
            />
          )}
        </>
      )}
    </Screen>
  );
}
