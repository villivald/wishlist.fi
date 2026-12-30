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
  wishHold,
  wishMenuReader,
  type HoldHandler,
  type WishHold,
} from "./wish-hold";
import type { Navigation } from "./navigation";
import { ActionSheet } from "./action-sheet";
import { ActionRow } from "./rows";
import { useRecords } from "./use-records";

type Props = {
  nav: Navigation;
  locale: Locale;
  controller: Reader;
  copy: (listId: string, wishId: string) => void;
  favorite?: SendFavorite;
  recheck: () => void;
};

// Keep press updates local to the sheet. The grid and its photos can stay
// mounted without rendering again as the long press is recognized.
export function WishActions({
  ref,
  ...props
}: Props & { ref: Ref<HoldHandler> }) {
  const [hold, change] = useState<WishHold>();
  const gesture = useMemo(() => wishHold(change), []);
  useImperativeHandle(ref, () => gesture.press, [gesture]);
  useEffect(() => gesture.reset, [gesture]);
  return hold ? (
    <WishMenu
      key={hold.target.wishId}
      {...props}
      {...hold}
      close={() => change(undefined)}
    />
  ) : null;
}

function WishMenu({
  target,
  open,
  nav,
  locale,
  controller,
  copy,
  favorite,
  recheck,
  close,
}: Props & WishHold & { close: () => void }) {
  const { t } = useControls();
  const fi = locale === "fi";
  const [busy, setBusy] = useState(false);
  const reader = useMemo(() => wishMenuReader(controller), [controller]);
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
  return (
    <ActionSheet
      leading={
        wish?.image && (
          <Picture size="report" source={wish.image} controller={reader} />
        )
      }
      subtitle={wish?.wishlist.title}
      title={wish?.title ?? (fi ? "Pikatoiminnot" : "Quick actions")}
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
      ) : !wish ? (
        <>
          <Label kind="note">
            {fi ? "Toivetta ei voitu avata." : "Couldn’t open this wish."}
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
          {detail?.wishOnly &&
            (!favorite || wish.favorite === undefined) &&
            wish.reservation.state !== "available" && (
              <Label kind="note">
                {fi
                  ? "Ei pikatoimintoja tälle toiveelle."
                  : "No quick actions available for this wish."}
              </Label>
            )}
          {favorite && wish.favorite !== undefined && (
            <FavoriteButton
              menu={setBusy}
              send={favorite}
              record={wish}
              input={{
                kind: "wish",
                targetId: wish.id,
                listId: wish.wishlist.id,
                saved: wish.favorite,
              }}
              recheck={() => {
                close();
                recheck();
              }}
            />
          )}
          {wish.reservation.state === "available" && (
            <ActionRow
              divider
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
          {!detail?.wishOnly && (
            <ActionRow
              divider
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
