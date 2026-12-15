import { Image } from "expo-image";
import { useState } from "react";
import { Alert } from "react-native";
import { usePickImage } from "./editor";
import { Button, Label, styles, useDemo } from "./ui";

export function useCancel(dirty: boolean) {
  const { tr, go } = useDemo();
  if (!dirty) return undefined;
  return () =>
    Alert.alert(
      tr("Discard changes?", "Hylätäänkö muutokset?"),
      tr(
        "Your unsaved edits will be lost.",
        "Tallentamattomat muutokset katoavat.",
      ),
      [
        { text: tr("Keep editing", "Jatka muokkausta"), style: "cancel" },
        {
          text: tr("Discard", "Hylkää"),
          style: "destructive",
          onPress: () => go("back"),
        },
      ],
    );
}
export function PhotoChoice({
  uri,
  change,
  label,
  alt,
}: {
  uri?: string;
  change: (uri: string) => void;
  label: string;
  alt?: string;
}) {
  const { t } = useDemo();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const pick = usePickImage(picking, setPicking, setError, (value) => {
    setError("");
    change(value);
  });
  return (
    <>
      {uri && (
        <Image
          accessible
          accessibilityLabel={alt || label}
          source={{ uri }}
          style={[styles.hero, { maxHeight: 190 }]}
          contentFit="contain"
        />
      )}
      <Button
        icon="photo"
        label={uri ? t("Replace image") : label}
        busy={picking}
        onPress={pick}
      />
      {uri && (
        <Button
          kind="plain"
          label={t("Remove image")}
          onPress={() => {
            setError("");
            change("");
          }}
        />
      )}
      {!!error && <Label kind="error">{error}</Label>}
    </>
  );
}
