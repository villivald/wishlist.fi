"use client";
import { useId, useRef, useState } from "react";
import shell from "@/components/shell.module.css";
import { useRouter } from "@/i18n/navigation";
import { useText } from "@/i18n/use-text";
import { setBlock } from "../actions/blocks";
import { blockCopy } from "../block-copy";
import type { BlockResult, BlockTarget } from "../blocks";
import styles from "./report-menu.module.css";
import { notifyVisibilityChange } from "./visibility-refresh";

type Props = (
  { target: BlockTarget } | { account: { id: string; username: string } }
) & { onDone?: () => void };

export function BlockButton(props: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const release = "account" in props;
  const username = release ? props.account.username : props.target.username;
  const copy = blockCopy(useText(), username, release);
  const [busy, working] = useState(false);
  const [result, show] = useState<BlockResult>();
  const finished = result === "saved" || result === "unavailable";
  const close = () => dialog.current?.close();
  async function confirm() {
    if (busy) return;
    working(true);
    show(undefined);
    try {
      const data = release
        ? { action: "unblock", id: props.account.id }
        : { action: "block", ...props.target };
      const fields = new FormData();
      for (const [key, value] of Object.entries(data)) fields.set(key, value);
      const result = await setBlock(fields);
      show(result);
      if (result === "saved") notifyVisibilityChange();
    } catch {
      show("retry");
    } finally {
      working(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={shell["secondary-button"]}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        {copy.title}
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby={id}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          if (finished) {
            props.onDone?.();
            router.refresh();
          }
          show(undefined);
        }}
      >
        <div className={styles.content} aria-busy={busy}>
          <h2 id={id}>{copy.title}</h2>
          {!finished && (
            <>
              <p>{copy.explanation}</p>
              {!release && <p>{copy.retained}</p>}
            </>
          )}
          {result && (
            <p role={result === "saved" ? "status" : "alert"}>
              {copy.status[result]}
            </p>
          )}
          <div className={styles.actions}>
            {finished ? (
              <button
                type="button"
                ref={(el) => {
                  el?.focus();
                }}
                className={shell.button}
                onClick={close}
              >
                {copy.close}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={shell["secondary-button"]}
                  disabled={busy}
                  onClick={close}
                >
                  {copy.cancel}
                </button>
                <button
                  type="button"
                  className={shell.button}
                  disabled={busy}
                  onClick={confirm}
                >
                  {copy.action}
                </button>
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
