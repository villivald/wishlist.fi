"use client";

import { Ellipsis, Flag } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import shell from "@/components/shell.module.css";
import { MediaImage } from "@/features/media/components/media-image";
import type { MediaImage as ImageDetails } from "@/features/media/types";
import { useRouter } from "@/i18n/navigation";
import { useText } from "@/i18n/use-text";
import { sendReport } from "../actions/report";
import { personToBlock } from "../block-copy";
import type { ReportInput, ReportResult, ReportTarget } from "../report";
import { type ReportContext, reportCopy } from "../report-copy";
import { BlockButton } from "./block-button";
import styles from "./report-menu.module.css";

export function ReportMenu({
  image,
  ...context
}: ReportContext & { image?: ImageDetails | null }) {
  const router = useRouter();
  const copy = reportCopy(useText(), context);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  const [target, select] = useState<ReportTarget>();
  const [reason, choose] = useState<ReportInput["reason"]>();
  const [result, show] = useState<ReportResult>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  useEffect(() => {
    if (target) heading.current?.focus();
  }, [target]);
  const close = () => dialog.current?.close();
  const person = personToBlock(context);
  const finished = result === "sent" || result === "unavailable";
  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        title={copy.menu}
        aria-label={copy.menu}
        aria-haspopup="dialog"
        onClick={() => {
          if (copy.reportOnly && copy.targets.length === 1)
            select(copy.targets[0]);
          setOpen(true);
        }}
      >
        {copy.reportOnly ? (
          <Flag aria-hidden="true" size={20} />
        ) : (
          <Ellipsis aria-hidden="true" size={22} />
        )}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className={styles.dialog}
          aria-labelledby={id}
          onCancel={(event) => {
            if (busy) event.preventDefault();
          }}
          onClose={() => {
            setOpen(false);
            if (result === "unavailable") router.refresh();
            select(undefined);
            choose(undefined);
            show(undefined);
          }}
        >
          <div className={styles.content}>
            <h2 id={id} ref={heading} tabIndex={-1}>
              {target ? copy.labels[target.kind] : context.title}
            </h2>
            {target && <p>{context.title}</p>}
            {result && (
              <p role={result === "sent" ? "status" : "alert"}>
                {copy.status[result]}
              </p>
            )}
            {person && result === "sent" && (
              <BlockButton target={person} onDone={close} />
            )}
            {finished ? (
              <button
                ref={(el) => {
                  el?.focus();
                }}
                type="button"
                className={shell.button}
                onClick={close}
              >
                {copy.close}
              </button>
            ) : target ? (
              <form
                className={styles.content}
                aria-busy={busy}
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!reason || busy) return;
                  const fields = new FormData(event.currentTarget);
                  fields.set("kind", target.kind);
                  fields.set("targetId", target.targetId);
                  setBusy(true);
                  show(undefined);
                  try {
                    show(await sendReport(fields));
                  } catch {
                    show("retry");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <p>{copy.privacy}</p>
                <fieldset disabled={busy} className={styles.choices}>
                  <legend>{copy.why}</legend>
                  {copy.reasons.map(({ label, value }) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name="reason"
                        value={value}
                        checked={value === reason}
                        required
                        onChange={() => choose(value)}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
                <div className={shell.field}>
                  <label htmlFor={id + "-note"}>{copy.details}</label>
                  <textarea
                    name="note"
                    id={id + "-note"}
                    maxLength={500}
                    disabled={busy}
                    rows={3}
                  />
                </div>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={shell["secondary-button"]}
                    disabled={busy}
                    onClick={close}
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="submit"
                    className={shell.button}
                    disabled={!reason || busy}
                  >
                    {copy.send}
                  </button>
                </div>
              </form>
            ) : (
              <>
                {copy.targets.map((item) => (
                  <button
                    type="button"
                    className={shell["secondary-button"]}
                    key={item.kind}
                    onClick={() => select(item)}
                  >
                    {item.kind === "image" && image?.id === item.targetId && (
                      <span className={styles.thumbnail} aria-hidden="true">
                        <MediaImage image={image} compact sizes="40px" />
                      </span>
                    )}
                    {copy.labels[item.kind]}
                  </button>
                ))}
                {person && <BlockButton target={person} onDone={close} />}
                <button
                  type="button"
                  className={shell["secondary-button"]}
                  onClick={close}
                >
                  {copy.cancel}
                </button>
              </>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
