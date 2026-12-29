import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Alert } from "react-native";
import type { FavoriteChange } from "@/mobile-api/v1/records";
import { RequestError } from "../auth/api";
import { Button, useControls } from "../prototype/ui";
import { ActionRow } from "./rows";

export type SendFavorite = (
  input: FavoriteChange,
  signal: AbortSignal,
) => Promise<void>;

export function FavoriteButton({
  send,
  input,
  record,
  recheck,
  menu,
}: {
  send: SendFavorite;
  input: FavoriteChange;
  record: object;
  recheck: () => void;
  menu?: (busy: boolean) => void;
}) {
  const { t } = useControls();
  const tr = (en: string, fi: string) => (t.locale === "fi" ? fi : en);
  const [confirmed, confirm] = useState<{ record: object; saved: boolean }>();
  const saved = confirmed?.record === record ? confirmed.saved : input.saved;
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function toggle() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    menu?.(true);
    const task = new AbortController();
    const timer = setTimeout(() => task.abort(), 15000);
    try {
      await send({ ...input, saved: !saved }, task.signal);
      if (!mounted.current) return;
      confirm({ record, saved: !saved });
      AccessibilityInfo.announceForAccessibility(
        saved
          ? tr("Removed from favorites.", "Poistettu suosikeista.")
          : tr("Added to favorites.", "Lisätty suosikkeihin."),
      );
    } catch (error) {
      if (!mounted.current) return;
      const code = error instanceof RequestError ? error.code : "connection";
      Alert.alert(
        tr("Favorites", "Suosikit"),
        code === "not_found"
          ? tr(
              "This item is no longer available.",
              "Kohde ei ole enää saatavilla.",
            )
          : code === "rate_limited"
            ? tr(
                "Please wait before changing favorites again.",
                "Odota hetki ennen kuin muokkaat suosikkeja uudelleen.",
              )
            : tr(
                "Couldn’t confirm the change. Check Favorites before trying again.",
                "Muutosta ei voitu vahvistaa. Tarkista suosikit ennen uutta yritystä.",
              ),
      );
    } finally {
      clearTimeout(timer);
      pending.current = false;
      if (mounted.current) {
        setBusy(false);
        menu?.(false);
        recheck();
      }
    }
  }
  const label = saved
    ? tr("Remove from favorites", "Poista suosikeista")
    : tr("Add to favorites", "Lisää suosikkeihin");
  if (menu)
    return (
      <ActionRow
        disabled={busy}
        chevron={false}
        testID={`favorite-${input.kind}`}
        icon={saved ? "heart.fill" : "heart"}
        label={label}
        onPress={() => void toggle()}
      />
    );
  return (
    <Button
      testID={`favorite-${input.kind}`}
      compact
      iconOnly
      disabled={busy}
      selected={saved}
      kind={saved ? "primary" : "outline"}
      icon={saved ? "heart.fill" : "heart"}
      label={label}
      onPress={() => void toggle()}
    />
  );
}
