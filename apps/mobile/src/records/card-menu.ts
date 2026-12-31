import type { Locale } from "@/i18n/config";
import type { FavoriteChange } from "@/mobile-api/v1/records";
import { publicListsLink, recordLink } from "./links";
import type { Artwork, Content } from "./load";

type Menu = {
  title: string;
  subtitle?: string;
  image: Artwork | null;
  record: object;
  favorite?: FavoriteChange;
  share?: { kind: "person" | "list"; url: string };
};

// Use only the freshly authorized detail. A card can outlive a permission
// change, and an ordinary list link must never create a guest invitation.
export function cardMenu(
  data: Content,
  origin: string,
  locale: Locale,
): Menu | undefined {
  switch (data.kind) {
    case "listMenu": {
      const { list } = data;
      return {
        title: list.title,
        subtitle: list.ownerUsername ? `@${list.ownerUsername}` : undefined,
        image: list.image,
        record: list,
        favorite:
          list.favorite === undefined
            ? undefined
            : { kind: "list", targetId: list.id, saved: list.favorite },
        share:
          list.access === "HIDDEN"
            ? undefined
            : {
                kind: "list",
                url: recordLink(origin, locale, {
                  kind: "list",
                  listId: list.id,
                  page: 1,
                }),
              },
      };
    }
    case "person": {
      const { profile } = data;
      const handle = `@${profile.username}`;
      return {
        title: profile.name || handle,
        subtitle: profile.name ? handle : undefined,
        image: profile.image,
        record: profile,
        favorite:
          profile.favorite === undefined || !profile.favoriteRef
            ? undefined
            : {
                kind: "person",
                targetId: profile.username,
                profileRef: profile.favoriteRef,
                saved: profile.favorite,
              },
        share: profile.items.length
          ? {
              kind: "person",
              url: publicListsLink(origin, locale, profile.username),
            }
          : undefined,
      };
    }
    case "wish": {
      const { wish } = data;
      return {
        title: wish.title,
        subtitle: wish.wishlist.title,
        image: wish.image,
        record: wish,
        favorite:
          wish.favorite === undefined
            ? undefined
            : {
                kind: "wish",
                targetId: wish.id,
                listId: wish.wishlist.id,
                saved: wish.favorite,
              },
      };
    }
  }
}
