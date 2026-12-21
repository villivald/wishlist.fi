import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { blockCopy } from "@/features/moderation/block-copy";
import type {
  BlockedPage,
  BlockChange,
  BlockResult,
} from "@/features/moderation/blocks";
import { Button, Label, Panel, Row, useControls } from "../prototype/ui";
import type { Controller } from "../records/artwork";
import { RequestError } from "./api";

export type SendBlock = Controller["changeBlock"];
export function BlockConfirmation({
  change,
  username,
  send,
  close,
  cancel,
  busyChanged,
}: {
  change: BlockChange;
  username: string;
  send: SendBlock;
  close: () => void;
  cancel: () => void;
  busyChanged?: (value: boolean) => void;
}) {
  const { t } = useControls();
  const release = change.action === "unblock";
  const copy = blockCopy(t, username, release);
  const [result, show] = useState<BlockResult>();
  const [busy, working] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  async function confirm() {
    if (active.current) return;
    const task = new AbortController();
    active.current = task;
    working(true);
    busyChanged?.(true);
    const timeout = setTimeout(() => task.abort(), 15000);
    let status: BlockResult = "saved";
    try {
      await send(change, task.signal);
    } catch (error) {
      const code = error instanceof RequestError ? error.code : undefined;
      status =
        code === "rate_limited"
          ? "limited"
          : code === "not_found"
            ? "unavailable"
            : "retry";
    } finally {
      clearTimeout(timeout);
    }
    if (active.current !== task) return;
    active.current = null;
    working(false);
    busyChanged?.(false);
    show(status);
    AccessibilityInfo.announceForAccessibility(copy.status[status]);
  }
  const finished = result === "saved" || result === "unavailable";
  return (
    <>
      <Label kind="heading">{copy.title}</Label>
      {!finished && (
        <>
          <Label>{copy.explanation}</Label>
          {!release && <Label kind="note">{copy.retained}</Label>}
        </>
      )}
      {result && (
        <Label kind={result === "saved" ? "body" : "error"}>
          {copy.status[result]}
        </Label>
      )}
      {finished ? (
        <Button
          label={copy.close}
          kind="primary"
          testID="close-block"
          onPress={close}
        />
      ) : (
        <Row>
          <Button label={copy.cancel} disabled={busy} onPress={cancel} />
          <Button
            label={copy.action}
            testID="confirm-block"
            kind="primary"
            busy={busy}
            onPress={() => void confirm()}
          />
        </Row>
      )}
    </>
  );
}

export function BlockedAccounts({ controller }: { controller: Controller }) {
  const { t } = useControls();
  const [page, setPage] = useState<BlockedPage>();
  const [failed, fail] = useState(false);
  const [request, load] = useState<{ after?: string }>({});
  const [selected, select] = useState<string>();
  useEffect(() => {
    const task = new AbortController();
    const timeout = setTimeout(() => task.abort(), 15000);
    let live = true;
    void controller
      .blocks(request.after, task.signal)
      .then((result) => {
        if (live) setPage(result);
      })
      .catch(() => {
        if (live) fail(true);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      live = false;
      clearTimeout(timeout);
      task.abort();
    };
  }, [controller, request]);
  function reload(after?: string) {
    select(undefined);
    setPage(undefined);
    fail(false);
    load({ after });
  }
  return (
    <>
      <Label kind="note">
        {t(
          "Only you can see this list. Blocking and unblocking do not send a notification.",
        )}
      </Label>
      {failed ? (
        <>
          <Label kind="error">
            {t("Something went wrong. Please try again.")}
          </Label>
          <Button
            label={t("Try again")}
            onPress={() => reload(request.after)}
          />
        </>
      ) : !page ? (
        <Label>{t("Loading")}</Label>
      ) : (
        <>
          {!page.accounts.length && !request.after && (
            <Label>{t("You haven’t blocked anyone.")}</Label>
          )}
          {page.accounts
            .filter((account) => !selected || account.id === selected)
            .map(({ id, username }) => (
              <Panel key={id}>
                {selected === id ? (
                  <BlockConfirmation
                    change={{ action: "unblock", id }}
                    username={username}
                    send={controller.changeBlock}
                    cancel={() => select(undefined)}
                    close={() => reload()}
                  />
                ) : (
                  <Button
                    testID={"unblock-" + username}
                    label={blockCopy(t, username, true).title}
                    onPress={() => select(id)}
                  />
                )}
              </Panel>
            ))}
          {!selected && request.after && (
            <Button label={t("Blocked accounts")} onPress={() => reload()} />
          )}
          {!selected && page.more && (
            <Button
              label={t("Next page")}
              onPress={() => reload(page.accounts.at(-1)?.id)}
            />
          )}
        </>
      )}
    </>
  );
}
