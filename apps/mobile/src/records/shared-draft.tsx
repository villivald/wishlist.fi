import { requireOptionalNativeModule } from "expo";
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import type { Locale } from "@/i18n/config";
import type { ListAccess } from "@/features/wishlist/list-access";
import type { Reader } from "./artwork";
import { Button, Label, useControls } from "../prototype/ui";
import { ActionSheet } from "./action-sheet";
import { ActionRow } from "./rows";
import { Pagination } from "./pagination";
import { useRecords } from "./use-records";

type Idea = {
  id: string;
  title: string;
  uri?: string;
  link?: string;
  host?: string;
  expires: string;
};
export type SharedDraft = Idea & { access: ListAccess };
const native = requireOptionalNativeModule<{
  sharedDraft?: (
    account: string | null,
    locale: string,
  ) => Promise<Idea | null>;
  discardSharedDraft?: (id: string) => Promise<void>;
}>("WishlistPhoto");

// Separate the group read from UI state so a late reply cannot open a
// previous account's draft or interrupt a pending change on resume.
export function unbindInbox() {
  void native?.sharedDraft?.(null, "").catch(() => undefined);
}
export function useSharedDraft(
  account: string,
  locale: Locale,
  active: boolean,
) {
  const [idea, setIdea] = useState<Idea>();
  const [dismissed, dismiss] = useState<string>();
  const cleared = useRef<string>(undefined);
  const [retry, request] = useState(0);
  useEffect(() => {
    if (!active || !native?.sharedDraft) return;
    let current = true;
    void native
      .sharedDraft(account, locale)
      .then((next) => {
        if (current)
          setIdea(next && next.id !== cleared.current ? next : undefined);
      })
      .catch(() => {
        if (current) setIdea(undefined);
      });
    return () => {
      current = false;
    };
  }, [active, account, locale, retry]);
  useEffect(() => {
    if (!active || !idea) return;
    const timer = setTimeout(
      () => request((n) => n + 1),
      Math.max(0, Number(idea.expires) - Date.now() + 10),
    );
    return () => clearTimeout(timer);
  }, [active, idea]);
  function discard(id: string) {
    cleared.current = id;
    setIdea((previous) => (previous?.id === id ? undefined : previous));
    void native?.discardSharedDraft?.(id).catch(() => {
      cleared.current = undefined;
      Alert.alert(
        locale === "fi"
          ? "Luonnoksen poisto epäonnistui."
          : "Couldn’t remove the draft.",
      );
    });
  }
  return {
    idea,
    open: !!idea && idea.id !== dismissed,
    close: () => dismiss(idea?.id),
    discard,
    reopen: () => {
      setIdea(undefined);
      request((n) => n + 1);
      dismiss(undefined);
    },
  };
}
export function SharedDraftPicker({
  idea,
  controller,
  close,
  choose,
  discard,
  create,
}: {
  idea: Idea;
  controller: Reader;
  close: () => void;
  choose: (listId: string, draft: SharedDraft) => void;
  discard: () => void;
  create: () => void;
}) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const [target, setTarget] = useState({
    kind: "lists" as const,
    page: 1,
    shared: true,
  });
  const { result, refresh } = useRecords(controller, target);
  const lists =
    typeof result === "object" && result.kind === "lists"
      ? result.collection
      : undefined;
  const remove = fi ? "Hylkää luonnos" : "Discard draft";
  return (
    <ActionSheet
      title={fi ? "Viimeistele toive" : "Finish your wish"}
      close={close}
    >
      {idea.uri && (
        <Image
          source={{ uri: idea.uri }}
          contentFit="contain"
          cachePolicy="none"
          style={{ height: 132 }}
          accessible
          accessibilityLabel={fi ? "Jaettu kuva" : "Shared photo"}
        />
      )}
      {!!idea.title && <Label kind="bold">{idea.title}</Label>}
      {idea.host && <Label kind="note">{idea.host}</Label>}
      <Label kind="note">
        {fi
          ? "Luonnos säilyy vain tällä iPhonella 24 tuntia. Voit muokata toivetta ennen tallennusta."
          : "This draft stays on your iPhone for 24 hours. Review and edit it before saving."}
      </Label>
      <Label kind="title">{fi ? "Valitse lista" : "Choose a list"}</Label>
      {!result ? (
        <Label kind="note">{fi ? "Ladataan…" : "Loading…"}</Label>
      ) : !lists ? (
        <Button label={t("Try again")} onPress={refresh} />
      ) : (
        <>
          {lists.items.map((list) =>
            "hidden" in list || !list.canManage ? null : (
              <ActionRow
                key={list.id}
                divider
                label={list.title}
                icon={
                  list.access === "PUBLIC"
                    ? "globe"
                    : list.access === "HIDDEN"
                      ? "eye.slash"
                      : "person.2"
                }
                detail={[
                  list.ownerUsername && `@${list.ownerUsername}`,
                  list.access === "PUBLIC"
                    ? t("Public")
                    : list.access === "HIDDEN"
                      ? t("Hidden")
                      : t("Invited people"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onPress={() =>
                  choose(list.id, { ...idea, access: list.access })
                }
              />
            ),
          )}
          {!lists.items.some(
            (item) => !("hidden" in item) && item.canManage,
          ) && (
            <Label kind="note">
              {fi
                ? "Tällä sivulla ei ole muokattavia listoja."
                : "No editable lists on this page."}
            </Label>
          )}
          <Pagination
            page={lists.page}
            totalPages={lists.totalPages}
            go={(page) => setTarget({ ...target, page })}
          />
          <Button label={t("Create list")} icon="plus" onPress={create} />
        </>
      )}
      <Button
        kind="danger"
        label={remove}
        onPress={() =>
          Alert.alert(`${remove}?`, undefined, [
            { text: t("Cancel"), style: "cancel" },
            { text: remove, style: "destructive", onPress: discard },
          ])
        }
      />
    </ActionSheet>
  );
}
