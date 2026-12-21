"use client";
import { useState, useTransition } from "react";
import shell from "@/components/shell.module.css";
import { useRouter } from "@/i18n/navigation";
import { useText } from "@/i18n/use-text";
import { agreeToRules } from "../actions/posting";
import { postingCopy, postingVersion } from "../posting-rules";

export function PostingNotice() {
  const copy = postingCopy(useText());
  const router = useRouter();
  const [failed, fail] = useState(false);
  const [pending, start] = useTransition();
  function agree() {
    start(async () => {
      fail(false);
      try {
        if (await agreeToRules({ version: postingVersion, accept: true }))
          router.refresh();
        else fail(true);
      } catch {
        fail(true);
      }
    });
  }
  return (
    <section className={shell["list-settings"]} aria-label={copy.title}>
      <h2>{copy.title}</h2>
      {copy.rules.map((rule) => (
        <p key={rule}>{rule}</p>
      ))}
      <p>{copy.help}</p>
      {failed && <p role="alert">{copy.failure}</p>}
      <button
        type="button"
        className={shell.button}
        onClick={agree}
        disabled={pending}
      >
        {copy.accept}
      </button>
    </section>
  );
}
