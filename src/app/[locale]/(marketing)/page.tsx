import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { randomInt } from "node:crypto";
import styles from "@/components/home/home.module.css";
import { HomeHeroArt } from "@/components/home/home-hero-art";
import { homeHeroArtworks } from "@/components/home/home-hero-artworks";
import { HomeSections } from "@/components/home/home-sections";
import shell from "@/components/shell.module.css";
import { getAuth } from "@/features/auth/actions/get-auth";
import { readHomepagePicks } from "@/features/discovery/service/discovery";
import { Link } from "@/i18n/navigation";
import { getText } from "@/i18n/server";
import { getCanonicalUrl } from "@/lib/search-indexing";
import {
  browsePath,
  emailVerificationPath,
  listsPath,
  newListPath,
  signUpPath,
} from "@/paths";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getText(), getLocale()]);
  return {
    title: t("Create and share your wishlist"),
    description: t(
      "Collect the things you love, share a list with your people, and make finding the right gift a little easier.",
    ),
    alternates: { canonical: getCanonicalUrl("/", locale) },
  };
}

export default async function HomePage() {
  const [t, { user }] = await Promise.all([getText(), getAuth()]);
  const picks = await readHomepagePicks(user?.id);

  const artwork = homeHeroArtworks[randomInt(homeHeroArtworks.length)];
  const createAction = user
    ? user.emailVerified
      ? { href: newListPath, label: "Create a list" as const }
      : { href: emailVerificationPath, label: "Verify email" as const }
    : { href: signUpPath, label: "Start your own list" as const };

  return (
    <div className={styles["home-page"]}>
      <section className={styles.hero}>
        <div className={styles["hero-copy"]}>
          <h1>
            {t("A little space for")} <em>{t("your wishes.")}</em>
          </h1>
          <p className={styles.intro}>
            {t(
              "Keep your wishes in one place and share them with your people. There’s room for things you love and plans to make together.",
            )}
          </p>
          <div className={styles.actions}>
            <Link
              href={user?.emailVerified ? listsPath : createAction.href}
              className={shell.button}
            >
              {t(
                user
                  ? user.emailVerified
                    ? "My lists"
                    : "Verify email"
                  : "Create a free account",
              )}
            </Link>
            <Link
              href={user?.emailVerified ? newListPath : browsePath}
              className={styles["text-link"]}
            >
              {t(user?.emailVerified ? "Create a list" : "Browse wishlists")}
            </Link>
          </div>
        </div>
        <HomeHeroArt artwork={artwork} />
      </section>
      <HomeSections
        t={t}
        picks={picks}
        createHref={createAction.href}
        createLabel={createAction.label}
      />
    </div>
  );
}
