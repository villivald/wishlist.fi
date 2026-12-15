import { Alert } from "react-native";
import {
  Avatar,
  Button,
  Email,
  Label,
  Notice,
  Panel,
  Screen,
  useDelay,
  useDemo,
} from "./ui";
import { changePlan, start, type PlanEvent } from "./model";

export function PlanFlow() {
  const { s, t, tr, page, go, set } = useDemo();
  const { waiting, run } = useDelay();
  const plan = s.plan;
  const apple = plan === "apple" || plan === "ending";
  const web = plan === "paddle";
  const active = apple || web || plan === "promo";
  const date = tr("14 Jan 2027", "14.1.2027");
  const price = tr("€2.99 per month", "2,99 € kuukaudessa");
  const current = plan === "other" ? "elli@example.com" : "liisa@example.com";
  const restore = tr("Restore purchases", "Palauta ostokset");
  const manage = tr("Manage subscription", "Hallitse tilausta");
  const account = tr("Account deletion", "Tilin poisto");
  const change = (event: PlanEvent) =>
    run(() => {
      const next = changePlan(plan, event);
      if (event === "switch") {
        set({ ...start("apple"), plan: next });
        return;
      }
      go("back", {
        plan: next,
        notice:
          event === "cancel"
            ? "declined"
            : event === "restore"
              ? "restored"
              : "refreshed",
      });
    }, 1300);
  const provider = web
    ? "Paddle"
    : apple
      ? "Apple"
      : plan === "promo"
        ? tr("Promotion", "Etukoodi")
        : undefined;
  const status =
    plan === "apple"
      ? tr(
          `Next payment on ${date} · ${price}`,
          `Seuraava maksu ${date} · ${price}`,
        )
      : tr(
          `Access ends on ${date}. No renewal.`,
          `Käyttö päättyy ${date}. Ei uusimista.`,
        );
  if (page === "account")
    return (
      <Screen title={t("Account")}>
        <Panel tone={1}>
          <Avatar
            size={68}
            name={plan === "other" ? "Elli Mäkelä" : s.profile.name}
            uri={plan === "other" ? undefined : s.profile.avatar}
          />
          <Label kind="title">
            {plan === "other" ? "Elli Mäkelä" : s.profile.name}
          </Label>
          <Label kind="note">
            @{plan === "other" ? "elli" : s.profile.username}
          </Label>
          {!!s.profile.bio && <Label>{s.profile.bio}</Label>}
          <Email address={current} />
        </Panel>
        <Button
          kind="row"
          label={t("Profile and settings")}
          icon="person.crop.circle"
          onPress={() => go("profile")}
        />
        <Button
          kind="row"
          icon="sparkles"
          label={t("Your plan")}
          onPress={() => go("plan")}
        />
        <Button
          kind="row"
          icon="globe"
          label={tr("Language and appearance", "Kieli ja ulkoasu")}
          onPress={() => go("preferences")}
        />
        <Button
          kind="row"
          icon="person.crop.circle.badge.minus"
          label={account}
          onPress={() => go("deletion")}
        />
        <Button
          kind="plain"
          icon="rectangle.portrait.and.arrow.right"
          label={t("Sign out")}
          onPress={() =>
            Alert.alert(
              t("Sign out"),
              tr(
                "Return to the welcome screen? Signing back in restores this sample session.",
                "Palataanko aloitusnäyttöön? Saat esimerkkitiedot takaisin kirjautumalla sisään.",
              ),
              [
                { text: t("Cancel"), style: "cancel" },
                {
                  text: t("Sign out"),
                  onPress: () =>
                    set({
                      ...s,
                      signed: false,
                      tab: "browse",
                      stacks: start("welcome").stacks,
                      notice: null,
                    }),
                },
              ],
            )
          }
        />
      </Screen>
    );
  if (page === "deletion")
    return (
      <Screen title={account}>
        <Label>
          {tr(
            "Deleting your account removes access to Wishlist. This demo cannot delete an account.",
            "Tilin poisto lopettaa pääsyn Wishlistiin. Tässä demossa tiliä ei voi poistaa.",
          )}
        </Label>
        <Panel tone={0}>
          <Label>
            {apple || plan === "pending" || plan === "other"
              ? tr(
                  "Check Apple subscriptions separately. Deleting your Wishlist account doesn’t stop Apple billing.",
                  "Tarkista Applen tilaukset erikseen. Wishlist-tilin poisto ei lopeta Applen laskutusta.",
                )
              : web
                ? tr(
                    "Paddle renewal is already off. No further payment is expected.",
                    "Paddle-tilauksen uusiminen on jo poistettu käytöstä. Uusia maksuja ei ole tulossa.",
                  )
                : tr(
                    "This account has no recurring payments.",
                    "Tällä tilillä ei ole toistuvia maksuja.",
                  )}
          </Label>
        </Panel>
      </Screen>
    );
  if (page === "store")
    return (
      <Screen
        title={tr("Review subscription", "Tarkista tilaus")}
        form
        busy={waiting}
        back={() => go("back", { notice: "declined" })}
        action={
          <Button
            kind="primary"
            busy={waiting}
            label={tr("Confirm sample purchase", "Vahvista esimerkkiostos")}
            onPress={() => change("purchase")}
          />
        }
      >
        <Panel tone={0}>
          <Label kind="title">Premium · Apple</Label>
          <Label>{price}</Label>
          <Email address={current} />
        </Panel>
        <Label>
          {tr(
            "Monthly renewal until canceled. The price is fictional and no payment will be taken.",
            "Tilaus uusiutuu kuukausittain, kunnes se perutaan. Hinta on kuvitteellinen eikä maksua veloiteta.",
          )}
        </Label>
        <Button
          disabled={waiting}
          label={tr(
            "Try delayed confirmation",
            "Kokeile viivästynyttä vahvistusta",
          )}
          onPress={() => change("delay")}
        />
      </Screen>
    );
  if (page === "restore")
    return (
      <Screen title={restore} form busy={waiting}>
        <Email address={current} />
        <Label>
          {tr(
            "Check which Wishlist account owns the sample Apple purchase.",
            "Tarkista, mille Wishlist-tilille Applen esimerkkiostos kuuluu.",
          )}
        </Label>
        <Button
          kind="primary"
          busy={waiting}
          label={tr("Restore for this account", "Palauta tälle tilille")}
          onPress={() => change("restore")}
        />
        <Button
          disabled={waiting}
          label={tr("Try a different account", "Kokeile toista tiliä")}
          onPress={() => {
            set({ ...start("other"), plan: changePlan(plan, "wrongAccount") });
          }}
        />
      </Screen>
    );
  if (page === "manage")
    return (
      <Screen
        title={manage}
        form
        busy={waiting}
        back={() => change("confirmed")}
        action={
          <Button
            busy={waiting}
            label={tr("Return and refresh", "Palaa ja päivitä")}
            onPress={() => change("confirmed")}
          />
        }
      >
        <Panel>
          <Label kind="title">{provider}</Label>
          <Label>{status}</Label>
        </Panel>
        <Label>
          {tr(
            "Sample provider view. Payment history, receipts and refund requests are handled separately from renewal.",
            "Palveluntarjoajan esimerkkinäkymä. Maksuhistoria, kuitit ja hyvityspyynnöt käsitellään erillään uusimisesta.",
          )}
        </Label>
        {plan === "apple" && (
          <Button
            kind="danger"
            label={tr("Turn off renewal", "Poista uusiminen käytöstä")}
            busy={waiting}
            onPress={() => change("stop")}
          />
        )}
      </Screen>
    );
  return (
    <Screen title={t("Your plan")}>
      <Label kind="note">
        {`${current} · ${tr("Sample data", "Esimerkkitiedot")}`}
      </Label>
      {s.notice === "declined" && (
        <Notice>
          {tr(
            "Purchase canceled. You haven’t been charged.",
            "Ostos peruttu. Maksua ei veloitettu.",
          )}
        </Notice>
      )}
      {s.notice === "restored" && (
        <Notice>{tr("Purchase restored.", "Ostos palautettu.")}</Notice>
      )}
      {s.notice === "refreshed" && plan !== "pending" && (
        <Notice>{tr("Plan updated.", "Tila päivitetty.")}</Notice>
      )}
      <Panel tone={active ? 0 : 1}>
        <Label kind="title">{active ? "Premium" : t("Free")}</Label>
        <Label>
          {active
            ? tr(
                "Private lists, invitations, guest links and list themes.",
                "Yksityiset listat, kutsut, vieraslinkit ja listateemat.",
              )
            : tr(
                "Create public lists, add wishes and reserve gifts alone or together.",
                "Luo julkisia listoja, lisää toiveita ja varaa lahjoja yksin tai yhdessä.",
              )}
        </Label>
        {provider && (
          <>
            <Label kind="bold">{provider}</Label>
            <Label>{status}</Label>
          </>
        )}
      </Panel>
      {plan === "free" && (
        <>
          <Label kind="title">Premium</Label>
          <Label>
            {tr(
              "Share privately, invite people, create guest links and choose list themes.",
              "Jaa yksityisesti, kutsu ihmisiä, luo vieraslinkkejä ja valitse listateemoja.",
            )}
          </Label>
          <Button
            label={tr(
              "Review sample Apple plan",
              "Tutustu Applen esimerkkitilaukseen",
            )}
            kind="primary"
            onPress={() => go("store")}
          />
          <Button label={restore} onPress={() => go("restore")} />
        </>
      )}
      {plan === "promo" && (
        <Label>
          {tr(
            "Your access is prepaid. You have no subscription to manage.",
            "Etujakso on jo maksettu. Sinulla ei ole hallittavaa tilausta.",
          )}
        </Label>
      )}
      {plan === "pending" && (
        <>
          <Notice>
            {tr(
              "Waiting for Apple confirmation. Free access continues. Don’t purchase again.",
              "Odotetaan Applen vahvistusta. Ilmainen käyttö jatkuu. Älä osta uudelleen.",
            )}
          </Notice>
          <Button
            busy={waiting}
            label={tr("Check purchase status", "Tarkista ostoksen tila")}
            onPress={() =>
              run(
                () =>
                  set((old) => ({
                    ...old,
                    plan: changePlan(old.plan, "confirmed"),
                    notice: "refreshed",
                  })),
                2200,
              )
            }
          />
        </>
      )}
      {plan === "other" && (
        <>
          <Notice error>
            {tr(
              "This purchase belongs to a different Wishlist account. Switch accounts to restore it.",
              "Ostos kuuluu toiselle Wishlist-tilille. Vaihda tiliä palauttaaksesi sen.",
            )}
          </Notice>
          <Button
            busy={waiting}
            label={tr(
              "Switch to original account",
              "Vaihda alkuperäiselle tilille",
            )}
            onPress={() => change("switch")}
          />
        </>
      )}
      {(web || apple) && (
        <Button
          label={`${manage} · ${provider}`}
          icon="arrow.up.right.square"
          onPress={() => go("manage")}
        />
      )}
      <Button kind="plain" label={account} onPress={() => go("deletion")} />
    </Screen>
  );
}
