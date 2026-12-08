import { ArrowRight } from "lucide-react";
import Image from "next/image";
import { ListPreview } from "@/components/cards/card-media";
import { getCuratedWishlistCopy } from "@/features/discovery/service/curated-lists";
import type { readHomepagePicks } from "@/features/discovery/service/discovery";
import { Link } from "@/i18n/navigation";
import type { getText } from "@/i18n/server";
import type { TextKey } from "@/i18n/translator";
import { browsePath, listPath } from "@/paths";
import styles from "./home.module.css";
import { homeExamples } from "./home-examples";

const steps = [
  [
    "Save a wish.",
    "Start with a title. Add a photo, a link or a few words about what you have in mind.",
  ],
  [
    "Share your list.",
    "Choose who can see your wishes. Share the link when you send out an invitation.",
  ],
  [
    "Allow reservations.",
    "Turn on reservations so friends can see which wishes are still available.",
  ],
] as const;

export function HomeSections({
  t,
  picks,
  createHref,
  createLabel,
}: {
  t: Awaited<ReturnType<typeof getText>>;
  picks: Awaited<ReturnType<typeof readHomepagePicks>>;
  createHref: string;
  createLabel: TextKey;
}) {
  return (
    <>
      {picks.length > 0 && (
        <section className={styles.section} aria-labelledby="homepage-picks">
          <div className={styles["shelf-heading"]}>
            <h2 id="homepage-picks">{t("Picked by Wishlist")}</h2>
            <Link className={styles["arrow-link"]} href={browsePath}>
              <span>{t("Browse all lists")}</span>
              <ArrowRight aria-hidden="true" size={18} />
            </Link>
          </div>
          <ul className={styles.columns} role="list">
            {picks.map((list) => {
              const copy = getCuratedWishlistCopy(list, t.locale);
              const title = copy?.title ?? list.title;
              const description = copy?.homepageDescription ?? list.description;
              const descriptionId = description
                ? `pick-description-${list.id}`
                : undefined;
              return (
                <li key={list.id}>
                  <div className={styles.collection}>
                    <div className={styles.cover} aria-hidden="true">
                      <ListPreview
                        singleOnMobile
                        image={list.image}
                        images={list.wishes.flatMap(({ image }) =>
                          image ? [image] : [],
                        )}
                        title={title}
                      />
                    </div>
                    <h3>
                      <Link
                        className={styles["collection-link"]}
                        href={listPath(list.id)}
                        aria-describedby={descriptionId}
                      >
                        <span>{title}</span>
                        <ArrowRight aria-hidden="true" size={18} />
                      </Link>
                    </h3>
                    {description && <p id={descriptionId}>{description}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section
        className={styles.section}
        aria-labelledby="how-it-works-heading"
      >
        <h2 id="how-it-works-heading">{t("How Wishlist works")}</h2>
        <ol className={styles.columns} role="list">
          {steps.map(([title, description]) => (
            <li key={title}>
              <h3>{t(title)}</h3>
              <p>{t(description)}</p>
            </li>
          ))}
        </ol>
      </section>
      <section
        className={styles.example}
        aria-labelledby="example-wishlist-heading"
      >
        <div className={styles["example-heading"]}>
          <p>{t("An example wishlist")}</p>
          <h2 id="example-wishlist-heading">{t("Wishes for a day off")}</h2>
        </div>
        <ul className={styles.wishes} role="list">
          {homeExamples.map((example) => (
            <li key={example.title}>
              <Image
                src={example.image}
                alt=""
                width={1000}
                height={750}
                sizes="(max-width: 760px) 60px, (max-width: 1400px) clamp(88px, 8vw, 112px), 112px"
              />
              <div>
                <h3>{t(example.title)}</h3>
                <p>{t(example.note)}</p>
              </div>
            </li>
          ))}
        </ul>
        <Link href={createHref} className={styles["text-link"]}>
          {t(createLabel)}
        </Link>
      </section>
    </>
  );
}
