import { cardMenu } from "./card-menu";
import { screenKey } from "./load";
import { ShareLinkRow } from "./share";
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
  type Ref,
} from "react";
import { View } from "react-native";
import type { Locale } from "@/i18n/config";
import { Button, Label, useControls } from "../prototype/ui";
import { Picture, type Reader } from "./artwork";
import { FavoriteButton, type SendFavorite } from "./favorite";
import {
  cardHold,
  cardMenuReader,
  type HoldHandler,
  type CardHold,
} from "./card-hold";
import type { Navigation } from "./navigation";
import { ActionSheet } from "./action-sheet";
import { ActionRow } from "./rows";
import { useRecords } from "./use-records";

type Props = {
  origin: string;
  nav: Navigation;
  locale: Locale;
  controller: Reader;
  copy: (listId: string, wishId: string) => void;
  favorite?: SendFavorite;
  recheck: () => void;
};

// Keep press updates local to the sheet. The grid and its photos can stay
// mounted without rendering again as the long press is recognized.
export function CardActions({
  ref,
  ...props
}: Props & { ref: Ref<HoldHandler> }) {
  const [hold, change] = useState<CardHold>();
  const gesture = useMemo(() => cardHold(change), []);
  useImperativeHandle(ref, () => gesture.press, [gesture]);
  useEffect(() => gesture.reset, [gesture]);
  return hold ? (
    <CardMenu
      key={screenKey(hold.target)}
      {...props}
      {...hold}
      close={() => change(undefined)}
    />
  ) : null;
}

function CardMenu({
  target,
  origin,
  open,
  nav,
  locale,
  controller,
  copy,
  favorite,
  recheck,
  close,
}: Props & CardHold & { close: () => void }) {
  const { t } = useControls();
  const fi = locale === "fi";
  const [busy, setBusy] = useState(false);
  const reader = useMemo(() => cardMenuReader(controller), [controller]);
  const { result, refresh } = useRecords(reader, target, locale);
  const [slow, showLoading] = useState(false);
  useEffect(() => {
    if (!open || result) return;
    const timer = setTimeout(() => showLoading(true), 120);
    return () => clearTimeout(timer);
  }, [open, result]);
  if (!open || (!result && !slow)) return null;
  const detail =
    typeof result === "object" && result.kind === "wish" ? result : undefined;
  const wish = detail?.wish;
  const menu =
    typeof result === "object" ? cardMenu(result, origin, locale) : undefined;
  const canReserve = wish?.reservation.state === "available";
  const canCopy = wish && !detail?.wishOnly;
  const canFavorite = !!favorite && !!menu?.favorite;
  const hasActions = !!(canFavorite || menu?.share || canReserve || canCopy);
  return (
    <ActionSheet
      actionList={hasActions}
      leading={
        menu?.image && (
          <Picture
            size={target.kind === "person" ? "avatar" : "report"}
            avatarSize={40}
            source={menu.image}
            controller={reader}
          />
        )
      }
      subtitle={menu?.subtitle}
      title={menu?.title ?? (fi ? "Pikatoiminnot" : "Quick actions")}
      gestures
      busy={busy}
      close={close}
    >
      {!result ? (
        <View style={{ minHeight: 174, justifyContent: "center" }}>
          <Label kind="note" center>
            {fi ? "Ladataan…" : "Loading…"}
          </Label>
        </View>
      ) : !menu ? (
        <>
          <Label kind="note">
            {fi
              ? "Pikatoimintoja ei voitu ladata."
              : "Couldn’t load quick actions."}
          </Label>
          <Button
            label={t("Try again")}
            onPress={() => {
              showLoading(true);
              refresh();
            }}
          />
        </>
      ) : (
        <>
          {!hasActions && (
            <Label kind="note">
              {fi
                ? "Ei pikatoimintoja saatavilla."
                : "No quick actions available."}
            </Label>
          )}
          {favorite && menu.favorite && (
            <FavoriteButton
              menu={setBusy}
              send={favorite}
              record={menu.record}
              input={menu.favorite}
              recheck={() => {
                close();
                recheck();
              }}
            />
          )}
          {menu.share && (
            <ShareLinkRow
              {...menu.share}
              locale={locale}
              disabled={busy}
              divider={canFavorite}
              testID={`quick-share-${menu.share.kind}`}
            />
          )}
          {canReserve && (
            <ActionRow
              divider={canFavorite}
              icon="bookmark"
              disabled={busy}
              testID="quick-reserve"
              label={fi ? "Varaa toive…" : "Reserve wish…"}
              onPress={() => {
                close();
                nav.open({
                  kind: "review",
                  action: "reserve",
                  wishId: wish.id,
                  listId: wish.wishlist.id,
                });
              }}
            />
          )}
          {canCopy && (
            <ActionRow
              divider={canFavorite || canReserve}
              disabled={busy}
              icon="doc.on.doc"
              testID="quick-copy"
              label={`${t("Copy wish to a list")}…`}
              onPress={() => {
                close();
                copy(wish.wishlist.id, wish.id);
              }}
            />
          )}
        </>
      )}
    </ActionSheet>
  );
}
