import { useState } from "react";
import type { Locale } from "@/i18n/config";
import { Button, Label, useControls } from "../prototype/ui";
import { Picture, type Reader } from "./artwork";
import { FavoriteButton, type SendFavorite } from "./favorite";
import type { Destination } from "./load";
import type { Navigation } from "./navigation";
import { ActionSheet } from "./action-sheet";
import { ActionRow } from "./rows";
import { useRecords } from "./use-records";

export type QuickTarget = Extract<Destination, { kind: "wish" }>;

export function WishActions({
  target,
  nav,
  locale,
  controller,
  copy,
  favorite,
  recheck,
  close,
}: {
  target: QuickTarget;
  nav: Navigation;
  locale: Locale;
  controller: Reader;
  copy: (listId: string, wishId: string) => void;
  favorite?: SendFavorite;
  recheck: () => void;
  close: () => void;
}) {
  const { t } = useControls();
  const fi = locale === "fi";
  const [busy, setBusy] = useState(false);
  const { result, refresh } = useRecords(controller, target, locale);
  const detail =
    typeof result === "object" && result.kind === "wish" ? result : undefined;
  const wish = detail?.wish;
  return (
    <ActionSheet
      leading={
        wish?.image && (
          <Picture size="report" source={wish.image} controller={controller} />
        )
      }
      subtitle={wish?.wishlist.title}
      title={wish?.title ?? (fi ? "Pikatoiminnot" : "Quick actions")}
      gestures
      busy={busy}
      close={close}
    >
      {!result ? (
        <Label kind="note">{fi ? "Ladataan…" : "Loading…"}</Label>
      ) : !wish ? (
        <>
          <Label kind="note">
            {fi ? "Toivetta ei voitu avata." : "Couldn’t open this wish."}
          </Label>
          <Button label={t("Try again")} onPress={refresh} />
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
