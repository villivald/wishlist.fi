import { profileSchema } from "@/features/account/service/schemas";
import { useState } from "react";
import { PhotoChoice, useCancel } from "./forms";
import {
  Button,
  Choices,
  Field,
  Label,
  Panel,
  Screen,
  useDemo,
  useFormFields,
} from "./ui";

export function Profile() {
  const { s, t, tr, page, go, appearance, setAppearance, setLanguage } =
    useDemo();
  const [draft, edit] = useState(s.profile);
  const cancel = useCancel(draft !== s.profile);
  const { bind, report, scrollRef } = useFormFields();
  const [error, setError] = useState<{ field: string; message: string }>();
  if (page === "preferences")
    return (
      <Screen title={tr("Language and appearance", "Kieli ja ulkoasu")}>
        <Label kind="bold">{tr("Language", "Kieli")}</Label>
        <Choices
          selected={t.locale === "fi" ? "fi" : "en"}
          items={[
            ["en", "English"],
            ["fi", "Suomi"],
          ]}
          choose={setLanguage}
        />
        <Label kind="bold">{tr("Appearance", "Ulkoasu")}</Label>
        <Choices
          items={[
            ["system", tr("System", "Laite")],
            ["light", tr("Light", "Vaalea")],
            ["dark", tr("Dark", "Tumma")],
          ]}
          selected={appearance}
          choose={setAppearance}
        />
        <Panel>
          <Label kind="title">{s.profile.name}</Label>
          <Label kind="note">
            {tr(
              "These choices apply to this practice session.",
              "Valinnat ovat voimassa tämän kokeilun ajan.",
            )}
          </Label>
        </Panel>
      </Screen>
    );
  function save() {
    const name = draft.name.trim(),
      username = draft.username.trim().replace(/^@/, "");
    const result = profileSchema.safeParse({
      name,
      username,
      description: draft.bio,
    });
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = String(issue.path[0]);
      const message = t.message(issue.message);
      setError({ field, message });
      report(field, message);
      return;
    }
    go("back", { profile: { ...draft, name, username } });
  }
  return (
    <Screen
      title={t("Profile and settings")}
      form
      back={cancel}
      scrollRef={scrollRef}
      action={
        <Button kind="primary" label={t("Save profile")} onPress={save} />
      }
    >
      <Label kind="note">
        {tr(
          "Use sample details. Your name, photo and bio appear on your public profile.",
          "Käytä esimerkkitietoja. Nimi, kuva ja esittely näkyvät julkisessa profiilissa.",
        )}
      </Label>
      <PhotoChoice
        label={tr("Choose profile photo", "Valitse profiilikuva")}
        uri={draft.avatar}
        change={(avatar) => edit({ ...draft, avatar })}
      />
      <Field
        {...bind("name")}
        label={tr("Name", "Nimi")}
        defaultValue={s.profile.name}
        maxLength={80}
        error={error?.field === "name" ? error.message : undefined}
        onChangeText={(name) => {
          edit((old) => ({ ...old, name }));
          setError(undefined);
        }}
      />
      <Field
        {...bind("username")}
        label={t("Username")}
        autoCapitalize="none"
        autoCorrect={false}
        defaultValue={s.profile.username}
        error={error?.field === "username" ? error.message : undefined}
        onChangeText={(username) => {
          edit((old) => ({ ...old, username }));
          setError(undefined);
        }}
      />
      <Field
        label={t("About you")}
        defaultValue={s.profile.bio}
        multiline
        maxLength={1000}
        onChangeText={(bio) => edit((old) => ({ ...old, bio }))}
      />
    </Screen>
  );
}
