import { notFound } from "next/navigation";
import styles from "@/components/shell.module.css";
import { getAuthOrRedirect } from "@/features/auth/queries/get-auth-or-redirect";
import { BlockButton } from "@/features/moderation/components/block-button";
import { readBlocks } from "@/features/moderation/service/blocks";
import { Link } from "@/i18n/navigation";
import { getText } from "@/i18n/server";
import { accountProfilePath, blockedAccountsPath } from "@/paths";

export async function generateMetadata() {
  const t = await getText();
  return {
    title: t("Blocked accounts"),
    robots: { index: false, follow: false },
  };
}

export default async function BlockedAccounts({
  searchParams,
}: {
  searchParams: Promise<{ after?: string }>;
}) {
  const { user, session } = await getAuthOrRedirect();
  const { after } = await searchParams;
  const page = await readBlocks(user.id, session.id, after);
  if (!page) notFound();
  const t = await getText();
  return (
    <section className={styles.page}>
      <Link href={accountProfilePath}>{t("Your account")}</Link>
      <h1>{t("Blocked accounts")}</h1>
      <p>
        {t(
          "Only you can see this list. Blocking and unblocking do not send a notification.",
        )}
      </p>
      <div className={styles["content-stack"]}>
        {!page.accounts.length && !after && (
          <p>{t("You haven’t blocked anyone.")}</p>
        )}
        {page.accounts.map((account) => (
          <div key={account.id} className={styles["content-panel"]}>
            <div className={styles.actions}>
              <BlockButton account={account} />
            </div>
          </div>
        ))}
      </div>
      <div className={styles.actions}>
        {after && (
          <Link href={blockedAccountsPath}>{t("Blocked accounts")}</Link>
        )}
        {page.more && (
          <Link
            href={blockedAccountsPath + "?after=" + page.accounts.at(-1)!.id}
          >
            {t("Next page")}
          </Link>
        )}
      </div>
    </section>
  );
}
