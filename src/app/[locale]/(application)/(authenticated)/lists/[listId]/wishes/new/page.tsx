import type { Metadata } from "next";
import { notFound } from "next/navigation";
import styles from "@/components/shell.module.css";
import { getAuthOrRedirect } from "@/features/auth/queries/get-auth-or-redirect";
import { PostingRules } from "@/features/moderation/components/posting-rules";
import editor from "@/features/wish/components/wish-editor.module.css";
import { WishForm } from "@/features/wish/components/wish-form";
import { readManagedWishlist } from "@/features/wishlist/service/lists";
import { getText } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getText();
  return {
    title: t("Add a wish"),
    robots: { index: false, follow: false },
  };
}

export default async function NewWishPage({
  params,
}: {
  params: Promise<{ listId: string }>;
}) {
  const t = await getText();

  const { user } = await getAuthOrRedirect();
  const { listId } = await params;
  const list = await readManagedWishlist(listId, user.id);

  if (!list) {
    notFound();
  }

  return (
    <section
      className={`${styles.page} ${styles["profile-page"]} ${editor.page}`}
    >
      <header className={styles["page-heading"]}>
        <div>
          <h1>{t("Add a wish")}</h1>
          <p className={styles.description}>
            {t("In “{title}”", { title: list.title })}
          </p>
        </div>
      </header>
      <PostingRules userId={user.id}>
        <WishForm listId={list.id} />
      </PostingRules>
    </section>
  );
}
