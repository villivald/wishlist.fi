import { Search } from "lucide-react";
import type { Metadata } from "next";
import { Pagination } from "@/components/pagination";
import styles from "@/components/shell.module.css";
import { getAuth } from "@/features/auth/actions/get-auth";
import { BrowseControls } from "@/features/discovery/components/discovery-controls";
import {
  DiscoveryListResults,
  DiscoveryResults,
} from "@/features/discovery/components/discovery-results";
import {
  discoverLists,
  discoverUsers,
  discoverWishes,
} from "@/features/discovery/service/discovery";
import {
  type DiscoveryQuery,
  discoveryUrl,
  parseDiscoveryQuery,
} from "@/features/discovery/service/query";
import { readFavoriteIds } from "@/features/favorites/service/favorites";
import { getText } from "@/i18n/server";
import browseStyles from "./browse.module.css";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getText();
  return {
    title: t("Browse wishlists"),
    robots: { index: false, follow: false },
  };
}

export default async function BrowsePage({
  searchParams,
}: {
  searchParams: Promise<DiscoveryQuery>;
}) {
  const t = await getText();

  const query = await searchParams;
  const { user } = await getAuth();
  const view = parseDiscoveryQuery(query).view;
  const result =
    view === "users"
      ? await discoverUsers(query, user?.id)
      : view === "wishes"
        ? await discoverWishes(query, user?.id)
        : await discoverLists(query, user?.id);
  const { filters, totalPages } = result;
  const curatedLists = "curatedLists" in result ? result.curatedLists : [];
  const canFavorite = !!user?.emailVerified;
  const favoriteIds = await readFavoriteIds(
    user?.emailVerified ? user.id : null,
    "lists" in result ? "list" : "wishes" in result ? "wish" : "person",
    "lists" in result
      ? [...result.lists, ...curatedLists].map(({ id }) => id)
      : "wishes" in result
        ? result.wishes.map(({ id }) => id)
        : result.users.map(({ username }) => username),
  );
  const count =
    "lists" in result
      ? result.lists.length
      : "wishes" in result
        ? result.wishes.length
        : result.users.length;
  const shown = count + curatedLists.length;
  const emptyMessage = t(
    filters.page > 1 ? "No more results" : "No results found",
  );

  return (
    <section className={styles.page}>
      <BrowseControls
        filters={filters}
        completionMessage={
          filters.error
            ? undefined
            : shown
              ? t.plural(
                  "{count} result shown.",
                  "{count} results shown.",
                  shown,
                )
              : emptyMessage
        }
      />
      {curatedLists.length > 0 && (
        <section
          className={browseStyles.curated}
          aria-labelledby="wishlist-inspiration"
        >
          <div>
            <p className={styles.eyebrow}>{t("Curated by Wishlist")}</p>
            <h2 id="wishlist-inspiration">{t("Wishlist inspiration")}</h2>
          </div>
          <DiscoveryListResults
            lists={curatedLists}
            canFavorite={canFavorite}
            favoriteIds={favoriteIds}
            curated
          />
        </section>
      )}
      {filters.error ? (
        <p role="alert" className={styles.error}>
          {t.message(filters.error)}
        </p>
      ) : !shown ? (
        <div className={styles["empty-state"]}>
          <Search aria-hidden="true" />
          <h2>{emptyMessage}</h2>
          <p className={styles.muted}>
            {filters.view === "users"
              ? t(
                  "Try another name or username. Only people with a list visible to anyone appear here.",
                )
              : t(
                  "Try different filters or check back for new public {value0}.",
                  {
                    value0: filters.view === "lists" ? t("lists") : t("wishes"),
                  },
                )}
          </p>
        </div>
      ) : count ? (
        <DiscoveryResults
          result={result}
          canFavorite={canFavorite}
          favoriteIds={favoriteIds}
        />
      ) : null}
      {!filters.error && (
        <Pagination
          label={t("Browse pages")}
          page={filters.page}
          total={totalPages}
          href={(page) => discoveryUrl(filters, page)}
        />
      )}
    </section>
  );
}
