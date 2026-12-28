"use client";
import { Link2, Share } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import shell from "@/components/shell.module.css";
import { localizedPath } from "@/i18n/config";
import { useText } from "@/i18n/use-text";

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
  const Icon = share ? Share : Link2;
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
    <div className={shell.field}>
      <div className={shell.actions}>
        <button
          type="button"
          className={shell["secondary-button"]}
          onClick={send}
        >
          <Icon size={18} aria-hidden="true" />
          {share ? t("Share wish") : t("Copy link")}
        </button>
        <span role="status" className={shell.muted}>
          {copied ? t("Link copied") : t("The link doesn’t change access.")}
        </span>
      </div>
      {manual && (
        <label>
          {t("Select the link and copy it manually.")}
          <input
            readOnly
            value={manual}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </div>
  );
}
