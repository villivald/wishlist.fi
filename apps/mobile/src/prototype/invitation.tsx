import { Image } from "expo-image";
import { useState } from "react";
import { Alert } from "react-native";
import { accept, canRead, invitation, start } from "./model";
import { useSamples } from "./collections";
import {
  art,
  Button,
  Email,
  Choices,
  Label,
  Notice,
  Panel,
  Screen,
  styles,
  useDelay,
  useDemo,
} from "./ui";

export function InvitationFlow() {
  const { s, t, tr, page, go, set, tab } = useDemo();
  const { waiting, run } = useDelay();
  const { sharedName } = useSamples();
  const { invite } = s;
  const [role, chooseRole] = useState(invite.role);
  const [hidden, hide] = useState(invite.hidden);
  const member = role === "member";
  const roleTitle = member ? t("Member") : t("Admin");
  const recipient = "liisa@example.com";
  const send = () =>
    run(() => {
      const session = start(s.scenario);
      set({
        ...session,
        signed: false,
        invite: { role, hidden, status: "sent" },
        stacks: { ...session.stacks, mine: ["mail"] },
      });
    });
  if (page === "send")
    return (
      <Screen
        title={t("Invite people")}
        form
        busy={waiting}
        action={
          <Button
            kind="primary"
            icon="envelope"
            busy={waiting}
            label={
              hidden
                ? tr("Invite and keep hidden", "Kutsu ja pidä piilotettuna")
                : tr("Share privately and invite", "Jaa yksityisesti ja kutsu")
            }
            onPress={send}
          />
        }
      >
        <Label kind="note">
          {tr(
            "As Mika · List owner · Premium",
            "Mika · Listan omistaja · Premium",
          )}
        </Label>
        <Panel tone={1}>
          <Label kind="title">{sharedName}</Label>
          <Label>{t("Hidden")}</Label>
        </Panel>
        <Label kind="bold">
          {tr("Invite Liisa Koski", "Kutsu Liisa Koski")}
        </Label>
        <Email address={recipient} />
        <Choices
          items={[
            ["member", t("Member")],
            ["admin", t("Admin")],
          ]}
          selected={role}
          choose={(value) => {
            chooseRole(value);
            hide(true);
          }}
        />
        {member && (
          <Choices
            items={[
              ["hidden", t("Hidden")],
              ["private", t("Invited people")],
            ]}
            selected={hidden ? "hidden" : "private"}
            choose={(value) => hide(value === "hidden")}
          />
        )}
        <Label>
          {!member
            ? tr(
                "Admins can edit hidden lists and manage who has access.",
                "Ylläpitäjä voi muokata piilotettuja listoja ja hallita käyttöoikeuksia.",
              )
            : hidden
              ? tr(
                  "Liisa can join, but won’t see the title or wishes until you share the list.",
                  "Liisa voi liittyä, mutta näkee nimen ja toiveet vasta kun jaat listan.",
                )
              : tr(
                  "Existing members and active guest links regain access immediately. Liisa can view and reserve after accepting.",
                  "Nykyiset jäsenet ja aktiiviset vieraslinkit saavat pääsyn heti. Liisa voi katsella ja varata hyväksyttyään kutsun.",
                )}
        </Label>
        <Label kind="note">
          {tr(
            "This sample invitation expires in seven days. No email will be sent.",
            "Esimerkkikutsu vanhenee seitsemässä päivässä. Sähköpostia ei lähetetä.",
          )}
        </Label>
      </Screen>
    );
  if (invite.status === "revoked")
    return (
      <Screen title={t("List invitation")}>
        <Notice error>
          {tr(
            "This invitation is no longer valid. Ask for a new one.",
            "Kutsu ei ole enää voimassa. Pyydä uusi kutsu.",
          )}
        </Notice>
        <Button
          label={tr("Try a new invitation", "Kokeile uutta kutsua")}
          onPress={() => set(start("invite"))}
        />
      </Screen>
    );
  if (page === "mail")
    return (
      <Screen title={t("List invitation")}>
        <Label kind="note">
          {tr(
            "Sample email · Invitation pending",
            "Esimerkkiviesti · Kutsu odottaa hyväksyntää",
          )}
        </Label>
        <Panel tone={0}>
          <Label kind="title">
            {tr("Switch accounts to continue", "Vaihda tiliä jatkaaksesi")}
          </Label>
          <Label>
            {tr(
              "You’re signed in as Elli. Use the account that received this invitation.",
              "Olet kirjautunut Ellinä. Käytä tiliä, jolle kutsu lähetettiin.",
            )}
          </Label>
        </Panel>
        <Button
          kind="primary"
          label={tr("Switch account", "Vaihda tiliä")}
          onPress={() => go("login")}
        />
        <Button
          label={tr("Revoke as sender", "Peru kutsu lähettäjänä")}
          onPress={() =>
            set({ ...s, invite: { ...invite, status: "revoked" } })
          }
        />
      </Screen>
    );
  if (page === "invitation")
    return (
      <Screen
        title={t("List invitation")}
        form
        busy={waiting}
        action={
          <Button
            kind="primary"
            busy={waiting}
            label={t("Accept invitation")}
            onPress={() =>
              run(() => {
                const next = accept(invite, s.signed, s.scenario === "revoke");
                go(
                  "joined",
                  { invite: next, includeShared: next.status === "joined" },
                  true,
                );
              }, 1400)
            }
          />
        }
      >
        <Email note address={recipient} />
        <Panel tone={1}>
          <Label kind="title">
            {tr("Mika invited you", "Mika kutsui sinut")}
          </Label>
          <Label>
            {`${roleTitle} · ${invite.hidden ? t("Hidden") : t("Invited people")}`}
          </Label>
        </Panel>
        <Label>
          {invite.role === "admin"
            ? tr(
                "You can manage this list even while it’s hidden.",
                "Voit hallita listaa myös piilotettuna.",
              )
            : invite.hidden
              ? tr(
                  "You can join now. The name and wishes will be visible only when the owner shares the list.",
                  "Voit liittyä nyt. Nimi ja toiveet näkyvät vasta kun omistaja jakaa listan.",
                )
              : tr(
                  "You can view and reserve wishes after accepting.",
                  "Voit katsella ja varata toiveita hyväksyttyäsi kutsun.",
                )}
        </Label>
        <Label kind="note">
          {tr(
            "Mika will be notified when you accept.",
            "Mika saa ilmoituksen, kun hyväksyt kutsun.",
          )}
        </Label>
      </Screen>
    );
  if (page === "permissions" && canRead(invite) && invite.role === "admin")
    return (
      <Screen title={t("List access")}>
        <Label kind="title">Mika · {tr("Owner", "Omistaja")}</Label>
        <Label>Liisa · {t("Admin")}</Label>
        <Label>{invite.hidden ? t("Hidden") : t("Invited people")}</Label>
        <Button
          label={
            invite.hidden
              ? tr("Share privately", "Jaa yksityisesti")
              : tr("Hide list", "Piilota lista")
          }
          onPress={() =>
            Alert.alert(
              invite.hidden
                ? tr(
                    "Restore member and guest link access?",
                    "Palautetaanko jäsenten ja vieraslinkkien pääsy?",
                  )
                : tr(
                    "Hide from members and guests?",
                    "Piilotetaanko jäseniltä ja vierailta?",
                  ),
              undefined,
              [
                { text: t("Cancel"), style: "cancel" },
                {
                  text: t("Save changes"),
                  onPress: () =>
                    go("back", {
                      invite: { ...invite, hidden: !invite.hidden },
                    }),
                },
              ],
            )
          }
        />
      </Screen>
    );
  if (page === "shared" && canRead(invite))
    return (
      <Screen title={sharedName}>
        <Label>{`${roleTitle} · @mika`}</Label>
        {invite.role === "admin" && (
          <Button
            icon="person.2"
            label={t("List access")}
            onPress={() => go("permissions")}
          />
        )}
        <Image source={art.book} style={styles.hero} />
        <Label kind="title">{t("A book for a rainy day")}</Label>
        <Label>{t("Lend me a book you’ve loved.")}</Label>
      </Screen>
    );
  return (
    <Screen title={tr("Invitation accepted", "Kutsu hyväksytty")}>
      <Notice>
        {canRead(invite)
          ? sharedName
          : tr(
              "You’re a member. Mika has hidden this list from members. You don’t need another invitation. When Mika makes it visible, you can open it in My lists under “Show lists shared with me”.",
              "Olet nyt jäsen. Mika on piilottanut listan jäseniltä. Et tarvitse uutta kutsua. Kun Mika tuo listan näkyviin, löydät sen kohdasta Omat listat → Näytä minulle jaetut listat.",
            )}
      </Notice>
      {canRead(invite) && (
        <Button
          kind="primary"
          label={tr("Open list", "Avaa lista")}
          onPress={() => go("shared")}
        />
      )}
      <Button
        kind={canRead(invite) ? "outline" : "primary"}
        label={t("My lists")}
        onPress={() => tab("mine", true)}
      />
      <Button
        kind="danger"
        label={tr("Leave list", "Poistu listalta")}
        onPress={() =>
          Alert.alert(
            tr("Leave this list?", "Poistutaanko listalta?"),
            undefined,
            [
              { text: t("Cancel"), style: "cancel" },
              {
                text: tr("Leave", "Poistu"),
                style: "destructive",
                onPress: () =>
                  set({
                    ...s,
                    invite: invitation,
                    stacks: { ...s.stacks, mine: ["mine"] },
                  }),
              },
            ],
          )
        }
      />
    </Screen>
  );
}
