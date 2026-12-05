import { BackLink } from "@/components/back-link";
import styles from "@/components/shell.module.css";
import { getText } from "@/i18n/server";

export async function generateMetadata() {
  const t = await getText();
  return { title: t("Page not found") };
}

export default async function NotFound() {
  const t = await getText();

  return (
    <section className={styles["account-panel"]}>
      <h1>{t("Page not found")}</h1>
      <p>{t("This page is unavailable.")}</p>
      <BackLink href="/">{t("Back to home")}</BackLink>
    </section>
  );
}
