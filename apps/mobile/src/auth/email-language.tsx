import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import type { Locale } from "@/i18n/config";
import { Button, Choices, Label, Panel, useControls } from "../prototype/ui";
import type { Controller } from "../records/artwork";
import { RequestError } from "./api";

type Result = Locale | "failed" | "limited";

export function EmailLanguage({
  controller,
  initial,
}: {
  controller: Controller;
  initial: Locale;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const label = fi ? "Sähköpostien kieli" : "Email language";
  const [result, setResult] = useState<Result>();
  const [saving, setSaving] = useState(false);
  const task = useRef<AbortController | null>(null);

  // The website can change this preference between visits. Never replay a
  // write after a lost response. Retry by reading the current session.
  function request(client: Controller, choice?: Locale, announcement?: string) {
    if (task.current) return;
    const pending = new AbortController();
    task.current = pending;
    const timeout = setTimeout(() => pending.abort(), 15000);
    void client
      .emailLanguage(pending.signal, choice)
      .then((value) => {
        if (task.current !== pending) return;
        setResult(value);
        if (announcement)
          AccessibilityInfo.announceForAccessibilityWithOptions(announcement, {
            queue: true,
          });
      })
      .catch((error: unknown) => {
        if (task.current === pending)
          setResult(
            error instanceof RequestError && error.code === "rate_limited"
              ? "limited"
              : "failed",
          );
      })
      .finally(() => {
        clearTimeout(timeout);
        if (task.current === pending) {
          task.current = null;
          setSaving(false);
        }
      });
  }
  useEffect(() => {
    request(controller);
    return () => {
      task.current?.abort();
      task.current = null;
    };
  }, [controller]);

  const failed = result === "failed" || result === "limited";
  return (
    <Panel>
      <Label kind="bold">{label}</Label>
      <Choices<Locale>
        items={[
          ["en", "English"],
          ["fi", "Suomi"],
        ]}
        spokenLabel={(_, name) => `${label}, ${name}`}
        selected={failed ? undefined : (result ?? initial)}
        disabled={!result || saving || failed}
        choose={(value) => {
          if (result === value || task.current) return;
          setSaving(true);
          request(
            controller,
            value,
            `${label}, ${value === "fi" ? "Suomi" : "English"}`,
          );
        }}
      />
      {failed ? (
        <>
          <Label kind="error">
            {result === "limited"
              ? t("Too many attempts. Please try again later.")
              : fi
                ? "Sähköpostien kieltä ei voitu vahvistaa."
                : "Couldn’t confirm the email language."}
          </Label>
          <Button
            label={t("Try again")}
            onPress={() => {
              setResult(undefined);
              request(controller);
            }}
          />
        </>
      ) : (
        <Label kind="note">
          {saving
            ? fi
              ? "Tallennetaan…"
              : "Saving…"
            : fi
              ? "Valinta koskee tämän tilin tulevia sähköposteja."
              : "This applies to future emails for this account."}
        </Label>
      )}
    </Panel>
  );
}
