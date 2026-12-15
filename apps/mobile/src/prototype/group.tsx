import { useState } from "react";
import { useCatalog } from "./discover";
import { Button, Label, Panel, Screen, Toggle, useDemo } from "./ui";

export function Group({
  id,
  title,
  owner,
}: {
  id: string;
  title: string;
  owner: string;
}) {
  const { s, tr, t, go, set } = useDemo();
  const { people } = useCatalog();
  const [respond, asGuest] = useState("");
  const [consent, agree] = useState(false);
  const group = s.groups[id];
  if (!group) return null;
  const { pending, joined } = group;
  const update = (pending: string[], joined: string[]) =>
    set((old) => ({
      ...old,
      groups: { ...old.groups, [id]: { pending, joined } },
    }));
  const person = people.find((p) => p.id === respond);
  const organizer = `${s.profile.name} · @${s.profile.username}`;
  if (person && pending.includes(respond))
    return (
      <Screen
        title={tr("Sample invitation", "Esimerkkikutsu")}
        form
        back={() => asGuest("")}
      >
        <Label kind="title">{person.name}</Label>
        <Label>
          {tr(
            `${organizer} invited you to reserve “${title}” together. No payment is collected.`,
            `${organizer} kutsui sinut mukaan varaamaan toivetta ”${title}”. Sinulta ei veloiteta mitään.`,
          )}
        </Label>
        <Toggle
          value={consent}
          onChange={agree}
          label={t(
            "Share my name and username with the people who join this group.",
          )}
        />
        <Button
          kind="primary"
          label={tr("Join group", "Liity ryhmään")}
          disabled={!consent}
          onPress={() => {
            update(
              pending.filter((p) => p !== respond),
              [...joined, respond],
            );
            asGuest("");
          }}
        />
        <Button
          label={tr("Decline", "Hylkää")}
          onPress={() => {
            update(
              pending.filter((p) => p !== respond),
              joined,
            );
            asGuest("");
          }}
        />
      </Screen>
    );
  return (
    <Screen title={t("Manage group reservation")}>
      <Label kind="title">{title}</Label>
      <Label>
        {tr(
          "You’re organizing this gift. Only this sample session changes. No invitations are sent.",
          "Järjestät tämän lahjan. Muutokset koskevat vain demoa. Kutsuja ei lähetetä.",
        )}
      </Label>
      <Panel tone={2}>
        <Label kind="bold">{organizer}</Label>
        {people
          .filter((p) => joined.includes(p.id))
          .map((p) => (
            <Label key={p.id}>
              {p.name} · @{p.id}
            </Label>
          ))}
      </Panel>
      <Label kind="title">{tr("Invite people", "Kutsu ihmisiä")}</Label>
      {people
        .filter((p) => p.id !== owner && !joined.includes(p.id))
        .map((p) =>
          pending.includes(p.id) ? (
            <Panel key={p.id}>
              <Label kind="bold">{p.name}</Label>
              <Label kind="note">
                {tr("Invitation pending", "Kutsu odottaa vastausta")}
              </Label>
              <Button
                label={tr(
                  `Respond as ${p.name}`,
                  `Vastaa käyttäjänä ${p.name}`,
                )}
                onPress={() => {
                  agree(false);
                  asGuest(p.id);
                }}
              />
              <Button
                kind="plain"
                label={tr("Withdraw invitation", "Peru kutsu")}
                spokenLabel={tr(
                  `Withdraw invitation for ${p.name}`,
                  `Peru kutsu käyttäjälle ${p.name}`,
                )}
                onPress={() =>
                  update(
                    pending.filter((value) => value !== p.id),
                    joined,
                  )
                }
              />
            </Panel>
          ) : (
            <Button
              key={p.id}
              icon="person.badge.plus"
              label={tr(`Invite ${p.name}`, `Kutsu ${p.name}`)}
              onPress={() => update([...pending, p.id], joined)}
            />
          ),
        )}
      <Button
        kind="danger"
        label={tr("Cancel group reservation", "Peru ryhmävaraus")}
        onPress={() => go("cancel", {}, true)}
      />
    </Screen>
  );
}
