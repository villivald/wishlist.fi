import { List } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { SuccessMessage } from "@/components/form/success-message";
import { Pagination } from "@/components/pagination";
import styles from "@/components/shell.module.css";
import { getAuthOrRedirect } from "@/features/auth/queries/get-auth-or-redirect";
import { readFavoriteIds } from "@/features/favorites/service/favorites";
import { MyListCard } from "@/features/wishlist/components/my-list-card";
import { MyListsControls } from "@/features/wishlist/components/my-lists-controls";
import { MyListsWelcome } from "@/features/wishlist/components/my-lists-welcome";
import { readMyWishlists } from "@/features/wishlist/service/lists";
import { getText } from "@/i18n/server";
import { listsPath } from "@/paths";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getText();
  return {
    title: t("My lists"),
    robots: { index: false, follow: false },
  };
}

export default async function ListsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    deleted?: string;
    shared?: string;
    joined?: string;
    left?: string;
    roleChanged?: string;
  }>;
}) {
  const t = await getText();

  const params = await searchParams;
  const { user } = await getAuthOrRedirect();
  const preference = `wishlist-shared-${createHash("sha256").update(user.id).digest("hex").slice(0, 24)}`;
  const includeShared =
    params.shared === undefined
      ? (await cookies()).get(preference)?.value === "1"
      : params.shared === "1";
  const { lists, page, totalPages } = await readMyWishlists(
    user.id,
    Number(params.page ?? 1),
    includeShared,
  );
  const favoriteIds = await readFavoriteIds(
    user.id,
    "list",
    lists.map(({ id }) => id),
  );

  return (
    <section className={styles.page}>
      <MyListsControls includeShared={includeShared} preference={preference} />
      {params.joined === "1" && (
        <SuccessMessage queryKeys={["joined"]}>
          {t("Invitation accepted. You have joined the list.")}
        </SuccessMessage>
      )}
      {params.left === "1" && (
        <SuccessMessage queryKeys={["left"]}>
          {t("You have left the list.")}
        </SuccessMessage>
      )}
      {params.roleChanged === "1" && (
        <SuccessMessage queryKeys={["roleChanged"]}>
          {t("You are now a member. Admin controls are no longer available.")}
        </SuccessMessage>
      )}

      {params.deleted === "1" && (
        <SuccessMessage queryKeys={["deleted"]}>
          {t("List deleted.")}
        </SuccessMessage>
      )}

      {lists.length ? (
        <ul className={styles["list-grid"]}>
          {lists.map((list) => (
            <MyListCard
              key={list.id}
              list={list}
              favorite={favoriteIds.includes(list.id)}
            />
          ))}
        </ul>
      ) : page === 1 ? (
        <MyListsWelcome />
      ) : (
        <div className={styles["empty-state"]}>
          <List aria-hidden="true" />
          <h2>{t("No more lists")}</h2>
          <p className={styles.muted}>
            {t("Return to an earlier page to find your lists.")}
          </p>
        </div>
      )}

      <Pagination
        label={t("List pages")}
        page={page}
        total={totalPages}
        href={(target) =>
          `${listsPath}?page=${target}${includeShared ? "&shared=1" : params.shared === "0" ? "&shared=0" : ""}`
        }
      />
    </section>
  );
}
