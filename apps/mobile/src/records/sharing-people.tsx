import { useState } from "react";
import { ActionSheet, ActionRow, MemberRow } from "./rows";
import { Alert, View } from "react-native";
import { blockCopy } from "@/features/moderation/block-copy";
import { BlockConfirmation, type SendBlock } from "../auth/blocked-accounts";
import { emailSchema } from "@/features/auth/service/schemas";
import { listAccessLabels } from "@/features/wishlist/list-access";
import type {
  AccessDetails,
  SharingChange,
} from "@/mobile-api/v1/sharing-contracts";
import {
  Button,
  Choices,
  Field,
  Label,
  Panel,
  useControls,
} from "../prototype/ui";
import { Pagination } from "./pagination";
import { SwipePages } from "../use-horizontal";

export type InviteDraft = {
  role: "ADMIN" | "MEMBER";
  email: string;
  recipientId?: string;
  username?: string;
};
type Tab = "members" | "pending";
type Props = {
  data: AccessDetails;
  draft?: InviteDraft;
  edit: (draft: InviteDraft | undefined) => void;
  visibility: () => void;
  guests: () => void;
  block: SendBlock;
  refresh: () => void;
  tab: Tab;
  select: (tab: Tab) => void;
  memberPage: (page: number) => void;
  invitePage: (page: number) => void;
  submit: (change: SharingChange) => void;
};
function useSharingControls(submit: Props["submit"]) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  function confirm(label: string, message: string, change: SharingChange) {
    Alert.alert(label, message, [
      { text: t("Cancel"), style: "cancel" },
      {
        text: label,
        style: change.action === "invite" ? "default" : "destructive",
        onPress: () => submit(change),
      },
    ]);
  }
  return { t, tr, confirm };
}
function Invite({
  data,
  draft,
  edit,
  submit,
}: Pick<Props, "data" | "draft" | "edit" | "submit">) {
  const { t, tr, confirm } = useSharingControls(submit);
  const hasPeople = !!(data.favorites.length || data.previous.length);
  const [method, chooseMethod] = useState<"people" | "email">(
    hasPeople && (!draft?.email || draft.username) ? "people" : "email",
  );
  const { email = "", role = "MEMBER", username, recipientId } = draft ?? {};
  const hidden = data.access === "HIDDEN" && role === "MEMBER";
  const valid = username
    ? recipientId
      ? data.favorites.some(
          (f) => f.id === recipientId && f.username === username,
        )
      : data.previous.some((p) => p.username === username && p.email === email)
    : emailSchema.safeParse(email).success;
  const clear = () => edit(role === "MEMBER" ? undefined : { role, email: "" });
  function send(publish: boolean) {
    const label = publish
      ? tr("Share privately and invite", "Jaa yksityisesti ja kutsu")
      : hidden
        ? tr("Invite and keep hidden", "Kutsu ja pidä piilotettuna")
        : tr("Invite", "Kutsu");
    const note = publish
      ? tr(
          "Existing members and active guest links will regain access.",
          "Nykyiset jäsenet ja aktiivisten vieraslinkkien käyttäjät saavat pääsyn takaisin.",
        )
      : hidden
        ? tr(
            "Members cannot open this hidden list.",
            "Jäsenet eivät voi avata piilotettua listaa.",
          )
        : "";
    return (
      <Button
        testID={publish ? "share-invite" : "send-invite"}
        kind={hidden && !publish ? "plain" : "primary"}
        label={label}
        disabled={!valid}
        onPress={() =>
          confirm(
            label,
            `${username ? "@" + username : email} · ${role === "ADMIN" ? t("Admin") : t("Member")}
${data.title}
${tr("The invitation email includes the list title and your username.", "Sähköpostikutsussa näkyvät listan nimi ja käyttäjätunnuksesi.")}
${note}`,
            {
              action: "invite",
              expectedAccess: data.access,
              role,
              confirmed: true,
              locale: t.locale === "fi" ? "fi" : "en",
              shareAccess: publish ? "PRIVATE" : "KEEP",
              ...(recipientId
                ? { recipientId, username }
                : { email, ...(username && { username }) }),
            },
          )
        }
      />
    );
  }
  return (
    <>
      {hasPeople && (
        <Choices
          items={[
            ["people", tr("People", "Henkilöt")],
            ["email", tr("Email", "Sähköposti")],
          ]}
          selected={method}
          choose={(next) => {
            if (next !== method) {
              clear();
              chooseMethod(next);
            }
          }}
        />
      )}
      {username ? (
        <>
          <Label kind="bold">@{username}</Label>
          {!valid && (
            <Label kind="error">
              {tr(
                "Choose a recipient again.",
                "Valitse vastaanottaja uudelleen.",
              )}
            </Label>
          )}
          <Button
            label={tr("Change recipient", "Vaihda vastaanottajaa")}
            onPress={clear}
          />
        </>
      ) : (
        <>
          {hasPeople && method === "people" ? (
            <>
              {!!data.favorites.length && (
                <Label kind="bold">{t("Favorites")}</Label>
              )}
              {data.favorites.map((f) => (
                <Button
                  kind="row"
                  key={f.id}
                  label={`@${f.username}`}
                  onPress={() => {
                    edit({
                      role,
                      email: "",
                      username: f.username,
                      recipientId: f.id,
                    });
                  }}
                />
              ))}
              {!!data.previous.length && (
                <Label kind="bold">
                  {tr("Previous recipients", "Aiemmat vastaanottajat")}
                </Label>
              )}
              {data.previous.map((p) => (
                <Button
                  kind="row"
                  key={p.email}
                  label={`@${p.username} · ${p.email}`}
                  onPress={() => {
                    edit({ role, ...p });
                  }}
                />
              ))}
            </>
          ) : (
            <Field
              label={tr("Email", "Sähköposti")}
              testID="invite-email"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              value={email}
              onChangeText={(value) =>
                value ? edit({ role, email: value }) : clear()
              }
              error={
                email && !valid
                  ? tr(
                      "Enter a valid email address.",
                      "Anna kelvollinen sähköpostiosoite.",
                    )
                  : undefined
              }
            />
          )}
        </>
      )}
      <Label kind="bold">{tr("Role", "Rooli")}</Label>
      <Choices
        items={[
          ["MEMBER", t("Member")],
          ["ADMIN", t("Admin")],
        ]}
        selected={role}
        choose={(next) => edit({ ...draft, email, role: next })}
      />
      <Label kind="note">
        {role === "ADMIN"
          ? tr(
              "Admins can edit hidden lists and manage access.",
              "Ylläpitäjä voi muokata piilotettuja listoja ja hallita pääsyä.",
            )
          : hidden
            ? tr(
                "Members cannot see a hidden list. Sharing privately restores access for existing members and active guest links.",
                "Jäsenet eivät näe piilotettua listaa. Yksityinen jako palauttaa pääsyn nykyisille jäsenille ja aktiivisten vieraslinkkien käyttäjille.",
              )
            : tr("Members can view the list.", "Jäsenet näkevät listan.")}{" "}
        {tr(
          "The invitation is valid for seven days.",
          "Kutsu on voimassa seitsemän päivää.",
        )}
      </Label>
      {hidden && send(true)}
      {send(false)}
    </>
  );
}
function BlockMember({
  member,
  send,
  refresh,
}: {
  member: AccessDetails["members"][number];
  send: SendBlock;
  refresh: () => void;
}) {
  const { t } = useControls();
  const [open, show] = useState(false);
  if (member.self) return null;
  const { username, id } = member;
  return open ? (
    <BlockConfirmation
      change={{ action: "block", kind: "membership", targetId: id, username }}
      username={username}
      send={send}
      close={() => {
        show(false);
        refresh();
      }}
      cancel={() => show(false)}
    />
  ) : (
    <Button
      kind="plain"
      testID={`block-member-${username}`}
      label={blockCopy(t, username).title}
      onPress={() => show(true)}
    />
  );
}
export function People(props: Props) {
  const { data, visibility, tab, select, memberPage, invitePage, submit } =
    props;
  const { t, tr, confirm } = useSharingControls(submit);
  const [inviting, setInviting] = useState(false);
  const hidden = data.access === "HIDDEN";
  const cancel = tr("Cancel invitation", "Peru kutsu");
  const remove = tr("Remove access", "Poista käyttöoikeus");
  const transfer = tr("Transfer ownership", "Siirrä omistajuus");
  const statuses = {
    failed: tr("Delivery failed", "Lähetys epäonnistui"),
    sent: tr("Sent", "Lähetetty"),
    queued: tr("Queued", "Jonossa"),
    expired: tr("Expired", "Vanhentunut"),
  };
  return (
    <>
      <View>
        <ActionRow
          icon={hidden ? "eye.slash" : "eye"}
          testID="manage-access"
          label={t("List visibility")}
          detail={t(listAccessLabels[data.access])}
          onPress={visibility}
        />
        <ActionRow
          divider
          icon="link"
          testID="guest-links"
          label={tr("Guest links", "Vieraslinkit")}
          detail={[
            tr("Active guest links", "Aktiivisia vieraslinkkejä"),
            data.guestCount,
            hidden &&
              tr(
                "(paused while hidden)",
                "(pois käytöstä, kun lista on piilotettu)",
              ),
          ]
            .filter((x) => x !== false)
            .join(" ")}
          onPress={props.guests}
        />
      </View>
      <Label kind="note">
        {tr("Your role", "Oma roolisi")} ·{" "}
        {data.owner ? tr("Owner", "Omistaja") : t("Admin")}
      </Label>
      {!data.premium ? (
        <Label kind="note">
          {tr(
            "The list owner needs Premium to invite people or promote members.",
            "Listan omistajalla on oltava Premium, jotta voit kutsua ihmisiä tai tehdä jäsenistä ylläpitäjiä.",
          )}
        </Label>
      ) : (
        <>
          <Button
            kind="primary"
            icon="person.badge.plus"
            label={
              props.draft
                ? tr("Continue invitation", "Jatka kutsua")
                : t("Invite someone")
            }
            testID="invite-member"
            onPress={() => setInviting(true)}
          />
          {inviting && (
            <ActionSheet
              title={t("Invite someone")}
              close={() => setInviting(false)}
            >
              <Invite
                {...props}
                submit={(change) => {
                  setInviting(false);
                  submit(change);
                }}
              />
            </ActionSheet>
          )}
        </>
      )}
      <Choices
        swipe
        items={[
          ["members", `${tr("People", "Henkilöt")} (${data.memberCount})`],
          ["pending", `${tr("Invitations", "Kutsut")} (${data.inviteCount})`],
        ]}
        selected={tab}
        choose={select}
      />
      <SwipePages
        items={["members", "pending"] as const}
        selected={tab}
        choose={select}
      >
        {tab === "pending" ? (
          <>
            <Label kind="title">{t("Pending invitations")}</Label>
            {!data.inviteCount && (
              <Label kind="note">
                {tr("No pending invitations.", "Ei avoimia kutsuja.")}
              </Label>
            )}
            {data.invitations.map((i) => (
              <Panel key={i.id}>
                <Label kind="bold">{i.recipient}</Label>
                <Label>
                  {i.role === "ADMIN" ? t("Admin") : t("Member")} ·{" "}
                  {statuses[i.status]}
                </Label>
                <Label kind="note">
                  {tr("Expires", "Vanhenee")} ·{" "}
                  {new Date(i.expiresAt).toLocaleDateString(t.locale)}
                </Label>
                <Button
                  kind="danger"
                  label={cancel}
                  testID={`revoke-${i.id}`}
                  onPress={() =>
                    confirm(cancel, i.recipient, {
                      action: "revoke",
                      invitationId: i.id,
                      confirmed: true,
                    })
                  }
                />
              </Panel>
            ))}
            <Pagination
              key="pending"
              page={data.invitationsPage}
              totalPages={data.invitationPages}
              go={invitePage}
            />
          </>
        ) : (
          <>
            <Label kind="title">{t("People with access")}</Label>
            {data.members.map((m) => {
              const reviewed = {
                membershipId: m.id,
                username: m.username,
                role: m.role,
                confirmed: true,
              } as const;
              const name = `@${m.username}`;
              const demote = tr(
                "Editing rights and invitations they sent that are still pending will be revoked.",
                "Muokkausoikeus poistuu ja käyttäjän lähettämät avoimet kutsut perutaan.",
              );
              return (
                <MemberRow
                  key={m.id}
                  username={m.username}
                  self={m.self}
                  role={
                    m.owner
                      ? tr("Owner", "Omistaja")
                      : m.role === "ADMIN"
                        ? t("Admin")
                        : hidden
                          ? tr(
                              "Member · List hidden",
                              "Jäsen · Lista piilotettu",
                            )
                          : t("Member")
                  }
                >
                  {(!m.self || !m.owner) && (
                    <>
                      {!m.owner && (
                        <>
                          {m.role === "MEMBER" && !data.premium ? (
                            <Label>{t("Member")}</Label>
                          ) : (
                            <Choices
                              items={[
                                ["MEMBER", t("Member")],
                                ["ADMIN", t("Admin")],
                              ]}
                              selected={m.role}
                              choose={(next) => {
                                if (next !== m.role)
                                  confirm(
                                    t("Save changes"),
                                    `${name}
${next === "ADMIN" ? tr("Allow editing and managing access, even while hidden?", "Sallitaanko muokkaus ja pääsyn hallinta myös listan ollessa piilotettu?") : m.self ? tr("You will lose management access and your pending invitations will be revoked.", "Menetät ylläpito-oikeudet ja avoimet kutsusi perutaan.") : demote}`,
                                    { action: "role", ...reviewed },
                                  );
                              }}
                            />
                          )}
                          {hidden && m.role === "MEMBER" && (
                            <Label kind="note">
                              {tr(
                                "Hidden from this member.",
                                "Piilotettu tältä jäseneltä.",
                              )}
                            </Label>
                          )}
                          {m.canTransfer && (
                            <Button
                              label={transfer}
                              onPress={() =>
                                confirm(
                                  transfer,
                                  `${name}
${tr("This admin becomes the owner. You stay an admin. Premium features will depend on the new owner’s plan.", "Tästä ylläpitäjästä tulee omistaja. Pysyt ylläpitäjänä. Premium-ominaisuudet riippuvat uuden omistajan tilauksesta.")}`,
                                  {
                                    action: "transfer",
                                    ...reviewed,
                                    role: "ADMIN",
                                  },
                                )
                              }
                            />
                          )}
                          {!m.self && (
                            <Button
                              kind="danger"
                              label={remove}
                              onPress={() =>
                                confirm(
                                  remove,
                                  `${name}
${tr("Pending invitations they sent and reservations that depend on this membership will end. Public access and guest links are separate.", "Käyttäjän lähettämät avoimet kutsut ja jäsenyydestä riippuvat varaukset perutaan. Julkinen pääsy ja vieraslinkit säilyvät erikseen.")}`,
                                  {
                                    action: "remove",
                                    ...reviewed,
                                    expectedAccess: data.access,
                                  },
                                )
                              }
                            />
                          )}
                        </>
                      )}
                      <BlockMember
                        key={m.username}
                        member={m}
                        send={props.block}
                        refresh={props.refresh}
                      />
                    </>
                  )}
                </MemberRow>
              );
            })}
            <Pagination
              key="members"
              page={data.membersPage}
              totalPages={data.memberPages}
              go={memberPage}
            />
          </>
        )}
      </SwipePages>
    </>
  );
}
