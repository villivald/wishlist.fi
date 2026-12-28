"use client";
import { Check, Link2, Share } from "lucide-react";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import shell from "@/components/shell.module.css";
import { localizedPath } from "@/i18n/config";
import { useText } from "@/i18n/use-text";
import styles from "./cards.module.css";

const subscribe = () => () => {};

export function ShareWish({ path }: { path: string }) {
  const t = useText();
  const native = useSyncExternalStore(
    subscribe,
    () => typeof navigator.share === "function",
    () => false,
  );
  const [manual, setManual] = useState("");
  const [copied, setCopied] = useState(false);
  const share = native && !manual;
  const label = share ? t("Share wish") : t("Copy link");
  const hintId = useId();
  const hint = t("The link doesn’t change access.");
  const Icon = copied ? Check : share ? Share : Link2;
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 3000);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  async function send() {
    const url = new URL(localizedPath(path, t.locale), window.location.origin)
      .href;
    setCopied(false);
    try {
      if (share) {
        await navigator.share({ url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setManual("");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setManual(url);
    }
  }
  return (
    <>
      <div className={styles["copy-control"]}>
        <button
          type="button"
          className={styles["icon-action"]}
          aria-label={label}
          aria-describedby={hintId}
          title={`${label} · ${hint}`}
          onClick={send}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
        <span className={shell["visually-hidden"]} id={hintId}>
          {hint}
        </span>
        <span role="status" className={styles["copy-status"]}>
          {copied ? t("Link copied") : ""}
        </span>
      </div>
      {manual && (
        <label className={shell.field}>
          {t("Select the link and copy it manually.")}
          <input
            readOnly
            value={manual}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </>
  );
}
