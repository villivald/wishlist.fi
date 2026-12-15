import { listThemeIds, listThemes } from "@/features/premium/themes";
import { covers } from "./themes";
import { SharingCard } from "./sharing-card";
import { Image } from "expo-image";
import { useState } from "react";
import { Alert, Pressable, Share, View } from "react-native";
import { PhotoChoice, useCancel } from "./forms";
import {
  audience,
  listTitle,
  newList,
  upsertList,
  withoutList,
  type OwnedList,
  type Member,
} from "./library";
import {
  Button,
  Choices,
  Field,
  Icon,
  Label,
  Panel,
  Row,
  Screen,
  Toggle,
  useDemo,
  useFormFields,
} from "./ui";

function ListEditor({ list }: { list?: OwnedList }) {
  const { t, tr, s, go, set, c } = useDemo();
  const [initial] = useState<OwnedList>(() =>
    list
      ? { ...list, title: listTitle(list, tr) }
      : newList(`new-${s.nextList}`),
  );
  const [draft, edit] = useState(initial);
  const [error, setError] = useState<string>();
  const { bind, report, scrollRef } = useFormFields();
  const cancel = useCancel(draft !== initial);
  const change = (patch: Partial<OwnedList>) =>
    edit((old) => ({ ...old, ...patch }));
  function save() {
    const title = draft.title.trim();
    if (
      !title ||
      s.owned.some(
        (item) =>
          item.id !== draft.id &&
          listTitle(item, tr).toLocaleLowerCase(t.locale) ===
            title.toLocaleLowerCase(t.locale),
      )
    ) {
      const message = tr("Choose a new list name.", "Anna listalle uusi nimi.");
      setError(message);
      report("title", message);
      return;
    }
    const commit = () =>
      go(
        list ? "back" : "list",
        {
          ...upsertList(s, { ...draft, title }),
          notice: list ? null : "created",
        },
        !list,
      );
    if (
      list &&
      (list.visibility !== draft.visibility || (list.enabled && !draft.enabled))
    ) {
      const summary =
        draft.visibility === "hidden"
          ? tr(
              "Members and guests lose access. Active reservations end.",
              "Jäsenet ja vieraat menettävät pääsyn. Voimassa olevat varaukset päättyvät.",
            )
          : draft.visibility === "public" && list.visibility !== "public"
            ? tr("Anyone can view this list.", "Kuka tahansa voi nähdä listan.")
            : tr(
                "Only invited people and guests with active links can view this list.",
                "Vain kutsutut ja aktiivisen vieraslinkin saaneet näkevät listan.",
              );
      Alert.alert(
        t("Save changes"),
        [
          list.visibility !== draft.visibility ? summary : "",
          list.enabled && !draft.enabled && draft.visibility !== "hidden"
            ? tr(
                "Turning off reservations ends existing reservations.",
                "Varausten poistaminen käytöstä päättää nykyiset varaukset.",
              )
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        [
          { text: t("Cancel"), style: "cancel" },
          { text: t("Save changes"), onPress: commit },
        ],
      );
    } else commit();
  }
  return (
    <Screen
      title={list ? t("List settings") : t("Create list")}
      form
      back={cancel}
      scrollRef={scrollRef}
      action={
        <Button
          kind="primary"
          label={list ? t("Save changes") : t("Create list")}
          onPress={save}
        />
      }
    >
      <Field
        {...bind("title")}
        label={t("Title")}
        maxLength={200}
        defaultValue={initial.title}
        error={error}
        onChangeText={(title) => {
          change({ title });
          setError(undefined);
        }}
      />
      <Field
        label={t("Description (optional)")}
        multiline
        maxLength={2000}
        defaultValue={initial.description}
        onChangeText={(description) => change({ description })}
      />
      <Label kind="bold">{t("List visibility")}</Label>
      <Choices
        items={[
          ["public", t("Public")],
          ["private", t("Invited people")],
          ["hidden", t("Hidden")],
        ]}
        selected={draft.visibility}
        choose={(visibility) => change({ visibility })}
      />
      <Label kind="note">
        {draft.visibility === "public"
          ? tr(
              "Anyone can find this list in Browse.",
              "Kuka tahansa löytää listan Selaa-näkymästä.",
            )
          : draft.visibility === "private"
            ? tr(
                "Only invited people and guests with a guest link can view it.",
                "Vain kutsutut ja vieraslinkin saaneet näkevät listan.",
              )
            : tr(
                "Only you and list admins can see it.",
                "Vain sinä ja listan ylläpitäjät näette listan.",
              )}
      </Label>
      {draft.visibility !== "hidden" && (
        <Toggle
          label={t("Reservations enabled")}
          value={draft.enabled}
          onChange={(enabled) => change({ enabled })}
        />
      )}
      <Label kind="bold">{t("Choose a theme for your list")}</Label>
      <Label kind="note">
        {tr(
          "Preview all Premium themes in this session.",
          "Voit kokeilla kaikkia Premium-teemoja tässä istunnossa.",
        )}
      </Label>
      <Row>
        {listThemeIds.map((id) => {
          const label = t(listThemes[id].name);
          const selected = draft.theme === id;
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={label}
              onPress={() => change({ theme: id })}
              style={{
                width: "47%",
                gap: 5,
                padding: 5,
                borderRadius: 14,
                borderWidth: 2,
                borderColor: selected ? c.ink : "transparent",
              }}
            >
              <Image
                source={covers[id]}
                style={{ width: "100%", aspectRatio: 1.75, borderRadius: 10 }}
              />
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                {selected && <Icon name="checkmark.circle.fill" />}
                <Label kind={selected ? "bold" : "note"}>{label}</Label>
              </View>
            </Pressable>
          );
        })}
      </Row>
      <PhotoChoice
        label={tr("Choose a cover photo", "Valitse kansikuva")}
        uri={draft.cover}
        alt={draft.alt}
        change={(cover) => change({ cover, alt: "" })}
      />
      {!!draft.cover && (
        <>
          <Label kind="note">
            {tr(
              "Your cover photo takes priority over the theme.",
              "Kansikuva näkyy teeman kuvan sijaan.",
            )}
          </Label>
          <Field
            label={t("Image description (optional)")}
            maxLength={300}
            key={draft.cover}
            defaultValue={initial.cover === draft.cover ? initial.alt : ""}
            onChangeText={(alt) => change({ alt })}
          />
        </>
      )}
      {list && (
        <Button
          kind="danger"
          label={t("Delete list")}
          onPress={() =>
            Alert.alert(
              t("Delete list?"),
              tr(
                `Remove “${listTitle(list, tr)}” and its wishes from this session?`,
                `Poistetaanko ”${listTitle(list, tr)}” ja sen toiveet tästä istunnosta?`,
              ),
              [
                { text: t("Cancel"), style: "cancel" },
                {
                  text: t("Delete list"),
                  style: "destructive",
                  onPress: () => set((old) => withoutList(old, list.id)),
                },
              ],
            )
          }
        />
      )}
    </Screen>
  );
}
function Access({ list }: { list: OwnedList }) {
  const { s, t, tr, go, set } = useDemo();
  const update = (patch: Partial<OwnedList>) =>
    set((old) => ({ ...old, ...upsertList(old, { ...list, ...patch }) }));
  const [role, choose] = useState<Member["role"]>("member");
  const [name, edit] = useState("");
  const [inviteVersion, resetInvite] = useState(0);
  const [error, setError] = useState("");
  const invite = () => {
    const person = name.trim();
    if (
      !person ||
      list.members.some(
        (item) => item.name.toLowerCase() === person.toLowerCase(),
      ) ||
      [s.profile.username, "@" + s.profile.username, s.profile.name].includes(
        person,
      )
    ) {
      setError(
        tr("Enter a different sample name.", "Anna toinen esimerkkinimi."),
      );
      return;
    }
    update({
      members: [...list.members, { name: person, role, pending: true }],
    });
    edit("");
    resetInvite((n) => n + 1);
    setError("");
  };
  const hidden = list.visibility === "hidden";
  return (
    <Screen title={t("List access")}>
      <Label kind="title">{listTitle(list, tr)}</Label>
      <Button
        kind="row"
        label={`${t("List visibility")} · ${audience(list.visibility, tr)}`}
        onPress={() => go("settings")}
      />
      <Panel>
        <Label kind="bold">{t("Invite someone")}</Label>
        <Label kind="note">
          {tr(
            "Use a sample name. No email will be sent.",
            "Käytä esimerkkinimeä. Sähköpostia ei lähetetä.",
          )}
        </Label>
        <Field
          label={t("Username")}
          maxLength={60}
          key={inviteVersion}
          defaultValue=""
          onChangeText={(v) => {
            edit(v);
            setError("");
          }}
          error={error}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Choices
          items={[
            ["member", t("Member")],
            ["admin", t("Admin")],
          ]}
          selected={role}
          choose={choose}
        />
        <Label kind="note">
          {role === "admin"
            ? tr(
                "Admins can edit hidden lists and manage access.",
                "Ylläpitäjä voi muokata piilotettuja listoja ja hallita pääsyä.",
              )
            : hidden
              ? tr(
                  "Members cannot view a hidden list.",
                  "Jäsenet eivät näe piilotettua listaa.",
                )
              : tr("Members can view the list.", "Jäsenet näkevät listan.")}
        </Label>
        <Button kind="primary" label={tr("Invite", "Kutsu")} onPress={invite} />
      </Panel>
      {[true, false].map((pending) => (
        <View key={String(pending)} style={{ gap: 10 }}>
          <Label kind="title">
            {pending ? t("Pending invitations") : t("People with access")}
          </Label>
          {!pending && (
            <Label>
              {s.profile.name} · {tr("Owner", "Omistaja")}
            </Label>
          )}
          {pending && !list.members.some((m) => m.pending) && (
            <Label kind="note">
              {tr("No pending invitations.", "Ei avoimia kutsuja.")}
            </Label>
          )}
          {list.members
            .filter((m) => m.pending === pending)
            .map((m) => {
              const change = (patch: Partial<Member>) =>
                update({
                  members: list.members.map((item) =>
                    item === m ? { ...item, ...patch } : item,
                  ),
                });
              const remove = pending
                ? tr("Cancel invitation", "Peru kutsu")
                : tr("Remove access", "Poista käyttöoikeus");
              return (
                <Panel key={m.name}>
                  <Label kind="bold">{m.name}</Label>
                  <Choices
                    items={[
                      ["member", t("Member")],
                      ["admin", t("Admin")],
                    ]}
                    selected={m.role}
                    choose={(next) => {
                      if (next !== m.role)
                        Alert.alert(
                          m.name,
                          next === "admin"
                            ? tr(
                                "Allow editing and managing access?",
                                "Sallitaanko muokkaus ja pääsyn hallinta?",
                              )
                            : tr(
                                "Remove admin privileges?",
                                "Poistetaanko ylläpito-oikeudet?",
                              ),
                          [
                            { text: t("Cancel"), style: "cancel" },
                            {
                              text: t("Save changes"),
                              onPress: () => change({ role: next }),
                            },
                          ],
                        );
                    }}
                  />
                  {hidden && m.role === "member" && (
                    <Label kind="note">
                      {tr(
                        "Hidden from this member.",
                        "Piilotettu tältä jäseneltä.",
                      )}
                    </Label>
                  )}
                  {pending && (
                    <Button
                      label={tr("Simulate acceptance", "Simuloi hyväksyntää")}
                      onPress={() => change({ pending: false })}
                    />
                  )}
                  <Button
                    kind="danger"
                    label={remove}
                    onPress={() =>
                      Alert.alert(remove, m.name, [
                        { text: t("Cancel"), style: "cancel" },
                        {
                          text: remove,
                          style: "destructive",
                          onPress: () =>
                            update({
                              members: list.members.filter(
                                (item) => item !== m,
                              ),
                            }),
                        },
                      ])
                    }
                  />
                </Panel>
              );
            })}
        </View>
      ))}
      <Label kind="title">{t("Guest links")}</Label>
      <Label kind="note">
        {hidden
          ? tr(
              "Guest access is paused while hidden.",
              "Vierailu on estetty listan ollessa piilotettu.",
            )
          : tr(
              "Guests can view the list without signing in. They cannot reserve.",
              "Vieraat voivat katsella listaa ilman kirjautumista. He eivät voi varata.",
            )}
      </Label>
      {list.guest ? (
        <>
          <Button
            disabled={hidden}
            label={tr("Share guest link", "Jaa vieraslinkki")}
            onPress={() => go("guestShare")}
          />
          <Button
            kind="danger"
            label={tr("Revoke guest link", "Poista vieraslinkki")}
            onPress={() => update({ guest: undefined })}
          />
        </>
      ) : (
        !hidden && (
          <Button
            label={tr("Create guest link", "Luo vieraslinkki")}
            onPress={() =>
              set((old) => ({
                ...old,
                ...upsertList(old, { ...list, guest: old.nextGuest }),
                nextGuest: old.nextGuest + 1,
              }))
            }
          />
        )
      )}
    </Screen>
  );
}
function Sharing({ list }: { list: OwnedList }) {
  const { tr, t, go, page, s } = useDemo();
  const [guest, setGuest] = useState(page === "guestShare");
  const hidden = list.visibility === "hidden";
  const url = `https://wishlist.invalid/list/${list.id || "day"}${page === "shareWish" ? `/wish/${s.selected}` : ""}${guest && list.guest ? `#guest-${list.guest}` : ""}`;
  const [error, setError] = useState(false);
  return (
    <Screen title={tr("Share", "Jaa")}>
      <Label kind="title">{listTitle(list, tr)}</Label>
      <Label>{audience(list.visibility, tr)}</Label>
      <Button
        kind="row"
        icon="person.2"
        label={t("List access")}
        onPress={() => go(page === "guestShare" ? "back" : "access")}
      />
      {hidden ? (
        <>
          <Label>
            {tr(
              "Change visibility before sharing this list.",
              "Muuta näkyvyyttä ennen listan jakamista.",
            )}
          </Label>
          <Button
            kind="row"
            label={t("List settings")}
            onPress={() => go("settings")}
          />
        </>
      ) : (
        <>
          {!!list.guest && (
            <Toggle
              label={tr(
                "Use read-only guest link",
                "Käytä vain luku -vieraslinkkiä",
              )}
              value={guest}
              onChange={setGuest}
            />
          )}
          <Panel tone={0}>
            <Label>
              {guest && list.guest
                ? tr(
                    "Anyone with the guest link can view without signing in.",
                    "Vieraslinkin saanut näkee listan kirjautumatta.",
                  )
                : tr(
                    "An ordinary link keeps current access unchanged.",
                    "Tavallinen linkki ei muuta käyttöoikeuksia.",
                  )}
            </Label>
            <Label kind="note">
              {tr(
                "Sample link only. The iPhone share sheet is real. Choose Copy to test without sending.",
                "Esimerkkilinkki. iPhonen jakovalikko on oikea. Valitse Kopioi kokeillaksesi lähettämättä.",
              )}
            </Label>
            <Label>{url}</Label>
            <SharingCard url={url} />
            <Button
              icon="square.and.arrow.up"
              kind="primary"
              label={tr("Share or copy link", "Jaa tai kopioi linkki")}
              onPress={() => {
                void Share.share({ url }).catch(() => setError(true));
              }}
            />
            {error && (
              <Label kind="error">
                {tr("Could not open sharing.", "Jakaminen ei onnistunut.")}
              </Label>
            )}
          </Panel>
        </>
      )}
    </Screen>
  );
}
export function ListTools() {
  const { s, page } = useDemo();
  const list = s.owned.find((item) => item.id === s.listName);
  if (page === "create") return <ListEditor />;
  if (!list) return null;
  if (page === "settings") return <ListEditor list={list} />;
  if (page === "access") return <Access list={list} />;
  return <Sharing list={list} />;
}
