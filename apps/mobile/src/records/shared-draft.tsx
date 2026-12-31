import { displayHost } from "../display-host";
import { requireOptionalNativeModule } from "expo";
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { Alert, View, useWindowDimensions } from "react-native";
import type { Locale } from "@/i18n/config";
import type { ListAccess } from "@/features/wishlist/list-access";
import type { Reader } from "./artwork";
import {
  Button,
  Icon,
  Label,
  palettes,
  styles,
  useControls,
  yellow,
} from "../prototype/ui";
import { ActionSheet } from "./action-sheet";
import { ListThumbnail } from "./discovery";
import type { ListRow } from "./load";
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

function DraftSource({ idea }: { idea: Idea }) {
  const { t } = useControls();
  const fi = t.locale === "fi";
  const host = idea.host && displayHost(idea.host);
  const name = idea.title || host || (fi ? "Jaettu kuva" : "Shared photo");
  return (
    <View style={styles.split}>
      {idea.uri ? (
        <Image
          source={{ uri: idea.uri }}
          contentFit="contain"
          cachePolicy="none"
          style={{ width: 64, height: 64, borderRadius: 10 }}
          accessible={false}
        />
      ) : (
        <Icon name="link" />
      )}
      <View style={styles.copy}>
        <Label kind="bold" lines={2} spokenLabel={name}>
          {name}
        </Label>
        {!!host && host !== name && <Label kind="note">{host}</Label>}
      </View>
    </View>
  );
}

type Destination = Exclude<ListRow, { hidden: true }>;

function ListChoices({
  destinations,
  onlyChoice,
  controller,
  onChoose,
}: {
  destinations: Destination[];
  onlyChoice: boolean;
  controller: Reader;
  onChoose: (list: Destination) => void;
}) {
  const { t, c, contrast } = useControls();
  const { width, fontScale } = useWindowDimensions();
  const showCovers = width / fontScale >= 350;
  return (
    <>
      <View style={{ marginTop: 6 }}>
        <Label kind="bold">
          {t.locale === "fi" ? "Valitse lista" : "Choose a list"}
        </Label>
      </View>
      <View
        style={[
          styles.panel,
          {
            backgroundColor: c.surface,
            borderColor: contrast ? c.ink : c.border,
            padding: 0,
            gap: 0,
          },
        ]}
      >
        {destinations.map((list, index) => (
          <ActionRow
            key={list.id}
            divider={index > 0}
            inset={12}
            testID={`draft-list-${list.id}`}
            label={list.title}
            leading={
              showCovers && (
                <ListThumbnail list={list} controller={controller} />
              )
            }
            trailing={
              onlyChoice ? (
                <View
                  style={{
                    backgroundColor: yellow,
                    padding: 8,
                    borderRadius: 18,
                  }}
                >
                  <Icon
                    name="arrow.right"
                    size={20}
                    color={palettes.light.ink}
                  />
                </View>
              ) : undefined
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
            onPress={() => onChoose(list)}
          />
        ))}
      </View>
    </>
  );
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
  const { c, t } = useControls();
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
  const destinations =
    lists?.items.filter(
      (list): list is Destination => !("hidden" in list) && list.canManage,
    ) ?? [];
  const firstList = !destinations.length && lists?.totalPages === 1;
  const onlyChoice = destinations.length === 1 && lists?.totalPages === 1;
  const createLabel = fi ? "Luo uusi lista" : "Create a new list";
  return (
    <ActionSheet
      title={fi ? "Viimeistele toive" : "Finish your wish"}
      close={close}
    >
      <DraftSource idea={idea} />
      <Label kind="note">
        {fi
          ? "Voit muokata toivetta ennen tallennusta."
          : "You can edit your wish before saving it."}
      </Label>
      {!result ? (
        <View style={{ minHeight: 124, justifyContent: "center" }}>
          <Label kind="note" center>
            {fi ? "Ladataan listoja…" : "Loading lists…"}
          </Label>
        </View>
      ) : !lists ? (
        <>
          <Label kind="note">
            {fi
              ? "Listojen lataaminen epäonnistui."
              : "Couldn’t load your lists."}
          </Label>
          <Button label={t("Try again")} onPress={refresh} />
        </>
      ) : (
        <>
          {destinations.length > 0 ? (
            <ListChoices
              destinations={destinations}
              onlyChoice={onlyChoice}
              controller={controller}
              onChoose={(list) =>
                choose(list.id, { ...idea, access: list.access })
              }
            />
          ) : (
            <Label kind="note">
              {firstList
                ? fi
                  ? "Luo ensin lista toivettasi varten."
                  : "Create a list for your wish to get started."
                : fi
                  ? "Tällä sivulla ei ole muokattavia listoja."
                  : "No editable lists on this page."}
            </Label>
          )}
          <Pagination
            page={lists.page}
            totalPages={lists.totalPages}
            go={(page) => setTarget({ ...target, page })}
          />
          {firstList && (
            <Button
              kind="primary"
              label={createLabel}
              icon="plus"
              onPress={create}
            />
          )}
        </>
      )}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          columnGap: "3%",
        }}
      >
        {lists && !firstList && (
          <Button
            kind="plain"
            compact
            paired
            label={createLabel}
            icon="plus"
            onPress={create}
          />
        )}
        <Button
          kind="plainDanger"
          compact
          paired
          icon="trash"
          label={remove}
          onPress={() =>
            Alert.alert(`${remove}?`, undefined, [
              { text: t("Cancel"), style: "cancel" },
              { text: remove, style: "destructive", onPress: discard },
            ])
          }
        />
      </View>
      <View
        style={{ borderTopWidth: 1, borderColor: c.border, paddingTop: 12 }}
      >
        <Label kind="note" center>
          {fi
            ? "Luonnos säilyy vain tällä iPhonella 24\u00a0tuntia."
            : "This draft stays on this iPhone for 24\u00a0hours."}
        </Label>
      </View>
    </ActionSheet>
  );
}
