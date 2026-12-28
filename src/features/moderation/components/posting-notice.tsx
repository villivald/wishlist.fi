"use client";
import { Heart, Image as Photo, Link as Chain } from "lucide-react";
import { useState, useTransition } from "react";
import shell from "@/components/shell.module.css";
import { useRouter } from "@/i18n/navigation";
import { useText } from "@/i18n/use-text";
import { agreeToRules } from "../actions/posting";
import { postingCopy, postingVersion } from "../posting-rules";
import styles from "./report-menu.module.css";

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
      {copy.rules.map((rule, index) => {
        const Icon = [Heart, Photo, Chain][index];
        return (
          <div key={rule} className={styles.rule}>
            <Icon size={42} aria-hidden="true" />
            <div>
              <h3>{copy.headings[index]}</h3>
              <p>{rule}</p>
            </div>
          </div>
        );
      })}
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
