import { ActionSheet } from "./action-sheet";
import { ActionRow } from "./rows";
import {
  type ReactNode,
  type ComponentRef,
  useEffect,
  useRef,
  useState,
} from "react";
import { AccessibilityInfo, Keyboard, Alert, ScrollView } from "react-native";
import {
  reportCopy,
  type ReportContext,
} from "@/features/moderation/report-copy";
import type {
  ReportInput,
  ReportTarget,
  ReportResult,
} from "@/features/moderation/report";
import { personToBlock, blockCopy } from "@/features/moderation/block-copy";
import { BlockConfirmation, type SendBlock } from "../auth/blocked-accounts";
import { RequestError } from "../auth/api";
import { Button, Field, Label, Row, useControls } from "../prototype/ui";
import type { Controller } from "./artwork";

export type SendReport = Controller["report"];

export function ReportMenu({
  send,
  thumbnail,
  block,
  refresh,
  ...context
}: ReportContext & {
  send: SendReport;
  thumbnail?: ReactNode;
  block?: SendBlock;
  refresh: () => void;
}) {
  const { t } = useControls();
  const [open, setOpen] = useState(false);
  const copy = reportCopy(t, context);
  return (
    <>
      <Button
        label={copy.menu}
        testID="report-options"
        compact
        icon={copy.reportOnly ? "flag" : "ellipsis"}
        iconOnly
        onPress={() => setOpen(true)}
      />
      {open && (
        <ReportSheet
          key={context.targetId}
          send={send}
          thumbnail={thumbnail}
          block={block}
          context={context}
          close={() => setOpen(false)}
          refresh={refresh}
        />
      )}
    </>
  );
}

function ReportSheet({
  send,
  thumbnail,
  block,
  context,
  refresh,
  close,
}: {
  send: SendReport;
  thumbnail?: ReactNode;
  block?: SendBlock;
  context: ReportContext;
  refresh: () => void;
  close: () => void;
}) {
  const { t } = useControls();
  const copy = reportCopy(t, context);
  const person = personToBlock(context);
  const [blocking, confirmBlock] = useState(false);
  const startBlock =
    person && block ? (
      <Button
        label={blockCopy(t, person.username).title}
        testID="block-account"
        onPress={() => {
          confirmBlock(true);
          scroll.current?.scrollTo({ y: 0, animated: false });
        }}
      />
    ) : null;
  const [target, select] = useState<ReportTarget | undefined>(
    copy.reportOnly && copy.targets.length === 1 ? copy.targets[0] : undefined,
  );
  const [reason, choose] = useState<ReportInput["reason"]>();
  const [note, edit] = useState("");
  const [result, show] = useState<ReportResult>();
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  const finished = result === "sent" || result === "unavailable";
  function dismiss() {
    if (busy) return;
    close();
    if (blocking || result === "unavailable") refresh();
  }
  async function submit() {
    if (!target || !reason || active.current) return;
    Keyboard.dismiss();
    setBusy(true);
    show(undefined);
    const task = new AbortController();
    active.current = task;
    const timeout = setTimeout(() => task.abort(), 15000);
    let status: ReportResult = "sent";
    try {
      await send({ ...target, reason, note }, task.signal);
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
    setBusy(false);
    show(status);
    scroll.current?.scrollTo({ y: 0, animated: false });
    AccessibilityInfo.announceForAccessibility(copy.status[status]);
  }
  return (
    <ActionSheet
      scroll={scroll}
      gestures
      busy={busy}
      close={dismiss}
      title={
        blocking ? undefined : target ? copy.labels[target.kind] : context.title
      }
      subtitle={!blocking && target ? context.title : undefined}
      confirmDismiss={
        !finished && (reason || note.trim())
          ? (proceed) => {
              const fi = t.locale === "fi";
              Alert.alert(
                fi ? "Hylätäänkö ilmoitus?" : "Discard report?",
                undefined,
                [
                  {
                    text: fi ? "Jatka muokkaamista" : "Keep editing",
                    style: "cancel",
                  },
                  {
                    text: fi ? "Hylkää" : "Discard",
                    style: "destructive",
                    onPress: proceed,
                  },
                ],
              );
            }
          : undefined
      }
    >
      {(requestClose) =>
        blocking && person && block ? (
          <BlockConfirmation
            username={person.username}
            change={{ action: "block", ...person }}
            send={block}
            busyChanged={setBusy}
            close={requestClose}
            cancel={() => confirmBlock(false)}
          />
        ) : (
          <>
            {result && (
              <Label kind={result === "sent" ? "body" : "error"}>
                {copy.status[result]}
              </Label>
            )}
            {result === "sent" && startBlock}
            {finished ? (
              <Button
                label={copy.close}
                kind="primary"
                onPress={requestClose}
              />
            ) : target ? (
              <>
                <Label kind="note">{copy.privacy}</Label>
                <Label kind="bold">{copy.why}</Label>
                {copy.reasons.map(({ label, value }) => (
                  <Button
                    key={value}
                    label={label}
                    testID={"report-" + value}
                    selected={reason === value}
                    disabled={busy}
                    onPress={() => choose(value)}
                  />
                ))}
                <Field
                  label={copy.details}
                  testID="report-note"
                  multiline
                  maxLength={500}
                  editable={!busy}
                  onChangeText={edit}
                />
                <Row>
                  <Button
                    label={copy.cancel}
                    disabled={busy}
                    onPress={requestClose}
                  />
                  <Button
                    label={copy.send}
                    testID="send-report"
                    kind="primary"
                    busy={busy}
                    disabled={!reason || busy}
                    onPress={() => void submit()}
                  />
                </Row>
              </>
            ) : (
              <>
                {copy.targets.map((item) => (
                  <ActionRow
                    icon="flag"
                    leading={item.kind === "image" ? thumbnail : undefined}
                    key={item.kind}
                    testID={"report-" + item.kind}
                    label={copy.labels[item.kind]}
                    onPress={() => select(item)}
                  />
                ))}
                {startBlock}
                <Button
                  label={copy.cancel}
                  kind="plain"
                  onPress={requestClose}
                />
              </>
            )}
          </>
        )
      }
    </ActionSheet>
  );
}
