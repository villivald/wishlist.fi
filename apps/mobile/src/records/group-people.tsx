import { useEffect, useRef, useState } from "react";
import { ActionSheet } from "./action-sheet";
import { MemberRow } from "./rows";
import { View } from "react-native";
import { emailSchema } from "@/features/auth/service/schemas";
import type {
  GroupAction,
  GroupDetails,
  GroupPerson,
} from "@/mobile-api/v1/group-contracts";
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
import { RequestError } from "../auth/api";

export type ReviewAction = (
  title: string,
  message: string,
  action: GroupAction,
  danger?: boolean,
) => void;
export const personName = ({
  name,
  username,
}: Pick<GroupPerson, "name" | "username">) =>
  name?.trim() && name.toLowerCase() !== username.toLowerCase()
    ? `${name} · @${username}`
    : `@${username}`;
type MemberView = Exclude<GroupDetails, { role: "invited" }>;
type Props = {
  group: MemberView;
  controller: Controller;
  review: ReviewAction;
};

function FindPeople({ controller, group, review }: Props) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [mode, choose] = useState("person");
  const [input, type] = useState("");
  const [selected, select] = useState<GroupPerson>();
  const [results, set] =
    useState<Awaited<ReturnType<Controller["groupPeople"]>>>();
  const [error, warn] = useState("");
  const [busy, working] = useState(false);
  const current = useRef<AbortController | null>(null);
  const email = mode === "email";
  const query = input.trim();
  const address = emailSchema.safeParse(query);
  function reset() {
    current.current?.abort();
    current.current = null;
    working(false);
    warn("");
    set(undefined);
    select(undefined);
  }
  useEffect(
    () => () => {
      current.current?.abort();
      current.current = null;
    },
    [],
  );
  async function search() {
    reset();
    const task = new AbortController();
    current.current = task;
    working(true);
    const timeout = setTimeout(() => task.abort(), 16000);
    try {
      const matches = await controller.groupPeople(
        group.id,
        query,
        task.signal,
      );
      if (current.current === task) set(matches);
    } catch (e) {
      if (current.current === task)
        warn(
          e instanceof RequestError && e.code === "rate_limited"
            ? tr(
                "Too many searches. Try again later.",
                "Liian monta hakua. Yritä myöhemmin uudelleen.",
              )
            : tr(
                "Couldn’t search. Check your connection and group access.",
                "Haku epäonnistui. Tarkista verkkoyhteys ja ryhmän käyttöoikeudet.",
              ),
        );
    } finally {
      clearTimeout(timeout);
      if (current.current === task) {
        current.current = null;
        working(false);
      }
    }
  }
  const favorites =
    group.management?.favorites.map((person) => ({ ...person, image: null })) ??
    [];
  const invite = tr("Send invitation", "Lähetä kutsu");
  const explain = tr(
    "Eligible recipients get an email. The invitation expires in seven days and gives no extra list access.",
    "Vastaanottaja saa sähköpostin, jos hän voi liittyä ryhmään. Kutsu on voimassa seitsemän päivää. Se ei anna pääsyä listalle.",
  );
  return (
    <>
      <Label kind="note">{explain}</Label>
      <Choices
        items={[
          ["person", tr("People", "Henkilöt")],
          ["email", tr("Email", "Sähköposti")],
        ]}
        selected={mode}
        choose={(value) => {
          reset();
          choose(value);
          type("");
        }}
      />
      {email ? (
        <>
          <Field
            testID="group-email"
            label={tr("Email address", "Sähköpostiosoite")}
            value={input}
            autoCorrect={false}
            autoCapitalize="none"
            keyboardType="email-address"
            maxLength={254}
            onChangeText={type}
          />
          <Label kind="note">
            {tr(
              "Only eligible accounts receive an invitation. The address stays pending even if the person declines.",
              "Vain kutsuun oikeutettu käyttäjä saa viestin. Osoite näkyy odottavana, vaikka kutsu hylättäisiin.",
            )}
          </Label>
          <Button
            kind="primary"
            testID="group-invite-email"
            label={invite}
            disabled={!address.success}
            onPress={() => {
              if (address.success)
                review(invite, `${address.data}\n${explain}`, {
                  action: "email",
                  email: address.data,
                  confirmed: true,
                });
            }}
          />
        </>
      ) : selected ? (
        <>
          <Label kind="bold">{personName(selected)}</Label>
          <Button
            kind="primary"
            testID="group-send"
            label={invite}
            onPress={() =>
              review(invite, `${personName(selected)}\n${explain}`, {
                action: "invite",
                personId: selected.id,
                confirmed: true,
              })
            }
          />
          <Button
            label={t("Clear selection")}
            onPress={() => select(undefined)}
          />
        </>
      ) : (
        <>
          <Field
            label={t("Name or username")}
            value={input}
            testID="group-query"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={80}
            onChangeText={(v) => {
              reset();
              type(v);
            }}
          />
          <Label kind="note">
            {t(
              "Type at least two characters, then select a person and send an invitation.",
            )}
          </Label>
          <Button
            testID="group-find"
            label={tr("Search", "Hae")}
            disabled={query.length < 2}
            busy={busy}
            onPress={() => void search()}
          />
          {!!error && <Label kind="error">{error}</Label>}
          {results?.length === 0 && (
            <Label>
              {t(
                "No eligible people found. Previously invited people cannot be invited again to this reservation.",
              )}
            </Label>
          )}
          {!query && favorites.length > 0 && (
            <Label kind="bold">{tr("Favorites", "Suosikit")}</Label>
          )}
          {(query ? (results ?? []) : favorites).map((p) => (
            <Button
              key={p.id}
              testID={`group-person-${p.id}`}
              kind="row"
              label={personName(p)}
              leading={
                p.image ? (
                  <Picture
                    controller={controller}
                    source={p.image}
                    size="avatar"
                    avatarSize={36}
                  />
                ) : undefined
              }
              onPress={() => select(p)}
            />
          ))}
        </>
      )}
    </>
  );
}
export function Members({
  group,
  controller,
  review,
  busy,
}: Props & { busy: boolean }) {
  const [inviting, setInviting] = useState(false);
  const { t, c } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const manager = group.management;
  return (
    <>
      <Label kind="title">{t("Group members")}</Label>
      <Label kind="note">
        {t(
          "Only people who join this group can see its members. Invitations never grant access to a private list.",
        )}
      </Label>
      <View>
        {group.people.map((p) => (
          <MemberRow
            key={p.id}
            name={p.name}
            username={p.username}
            role={
              p.organizer ? t("Organizer") : tr("Participant", "Osallistuja")
            }
          >
            {manager && !p.organizer && (
              <>
                {p.canTransfer && (
                  <Button
                    testID={`transfer-${p.id}`}
                    label={t("Transfer coordination")}
                    spokenLabel={`${t("Transfer coordination")}, ${personName(p)}`}
                    onPress={() =>
                      review(
                        t("Transfer coordination"),
                        t(
                          "Make {name} the organizer. I will remain a participant. Pending invitations will be canceled.",
                          { name: personName(p) },
                        ),
                        {
                          action: "transfer",
                          personId: p.id,
                          confirmed: true,
                        },
                      )
                    }
                  />
                )}
                <Button
                  kind="danger"
                  testID={`remove-${p.id}`}
                  label={t("Remove from group")}
                  spokenLabel={`${t("Remove from group")}, ${personName(p)}`}
                  onPress={() =>
                    review(
                      t("Remove from group"),
                      personName(p),
                      { action: "remove", personId: p.id, confirmed: true },
                      true,
                    )
                  }
                />
              </>
            )}
          </MemberRow>
        ))}
      </View>
      {manager ? (
        <>
          <View
            style={{
              height: 7,
              backgroundColor: c.border,
              borderRadius: 4,
              overflow: "hidden",
            }}
            accessible={false}
          >
            <View
              style={{
                height: 7,
                width: `${(manager.occupied / manager.limit) * 100}%`,
                backgroundColor: c.ink,
                borderRadius: 4,
              }}
            />
          </View>
          <Label kind="note">
            {t("{count} of 10 places used, including pending invitations.", {
              count: manager.occupied,
            })}
          </Label>
          {!group.enabled ? (
            <Label>
              {t(
                "New group invitations and acceptance are disabled for this list.",
              )}
            </Label>
          ) : manager.occupied >= manager.limit ? (
            <Label>
              {t(
                "A group can include up to ten people, including pending invitations.",
              )}
            </Label>
          ) : (
            <>
              <Button
                icon="person.badge.plus"
                testID="invite-group-member"
                label={t("Invite people")}
                onPress={() => setInviting(true)}
              />
              {inviting && !busy && (
                <ActionSheet
                  title={t("Invite people")}
                  close={() => setInviting(false)}
                >
                  <FindPeople {...{ controller, group, review }} />
                </ActionSheet>
              )}
            </>
          )}
          {manager.invitations.length > 0 && (
            <Label kind="title">
              {tr("Pending invitations", "Odottavat kutsut")}
            </Label>
          )}
          {manager.invitations.map((inv) => {
            const label = inv.person ? personName(inv.person) : inv.email;
            const withdraw = tr("Withdraw invitation", "Peru kutsu");
            return (
              <Panel key={inv.id}>
                <Label kind="bold">{label}</Label>
                <Label kind="note">
                  {tr("Expires", "Vanhenee")}{" "}
                  {new Date(inv.expiresAt).toLocaleString(t.locale)}
                </Label>
                <Button
                  kind="danger"
                  label={withdraw}
                  testID={`withdraw-${inv.id}`}
                  spokenLabel={`${withdraw}, ${label}`}
                  onPress={() =>
                    review(
                      withdraw,
                      label ?? "",
                      {
                        action: "withdraw",
                        invitationId: inv.id,
                        confirmed: true,
                      },
                      true,
                    )
                  }
                />
              </Panel>
            );
          })}
          <Label kind="note">
            {t(
              "Transfer coordination to an accepted participant before leaving, or cancel this reservation for everyone.",
            )}
          </Label>
          <Button
            testID="cancel-group"
            kind="danger"
            label={t("Cancel group reservation")}
            onPress={() =>
              review(
                t("Cancel group reservation"),
                t(
                  "End this reservation for everyone and cancel all pending invitations.",
                ),
                { action: "cancel", confirmed: true },
                true,
              )
            }
          />
        </>
      ) : (
        <Button
          testID="leave-group"
          kind="danger"
          label={t("Leave group")}
          onPress={() =>
            review(
              t("Leave group"),
              t("The reservation will continue for the other participants."),
              { action: "leave", confirmed: true },
              true,
            )
          }
        />
      )}
    </>
  );
}
export function Invitation({
  group,
  review,
}: {
  group: Extract<GroupDetails, { role: "invited" }>;
  review: ReviewAction;
}) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [accepted, agree] = useState(false);
  const join = tr("Join group", "Liity ryhmään");
  return (
    <Panel>
      {group.inviter && (
        <Label kind="bold">
          {t("Invited by {name}", { name: personName(group.inviter) })}
        </Label>
      )}
      <Label>
        {tr("Expires", "Vanhenee")}{" "}
        {new Date(group.expiresAt).toLocaleString(t.locale)}
      </Label>
      <Label>
        {t(
          "Joining shares your name and username with the organizer and accepted participants. You can leave later. List admins see reservation status only unless they join too.",
        )}
      </Label>
      {group.enabled ? (
        <>
          <Label kind="note">
            {tr(
              "We’ll email the organizer when you join.",
              "Järjestäjä saa sähköpostin, kun liityt ryhmään.",
            )}
          </Label>
          <Toggle
            testID="join-consent"
            value={accepted}
            onChange={agree}
            label={t(
              "Share my name and username with the people who join this group.",
            )}
          />
          <Button
            testID="join-group"
            kind="primary"
            label={join}
            disabled={!accepted}
            onPress={() =>
              review(join, group.wish.title, {
                action: "accept",
                invitationId: group.invitationId,
                consent: true,
              })
            }
          />
        </>
      ) : (
        <Label>
          {t(
            "New group invitations and acceptance are disabled for this list.",
          )}
        </Label>
      )}
      <Button
        label={t("Decline invitation")}
        testID="decline-group"
        onPress={() =>
          review(
            t("Decline invitation"),
            group.wish.title,
            {
              action: "decline",
              invitationId: group.invitationId,
              confirmed: true,
            },
            true,
          )
        }
      />
    </Panel>
  );
}
