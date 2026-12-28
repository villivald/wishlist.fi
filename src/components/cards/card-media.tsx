import { Gift, UserRound } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";
import { MediaImage } from "@/features/media/components/media-image";
import type { MediaImage as ImageDetails } from "@/features/media/types";
import { CARD_IMAGE_SIZES, STACK_IMAGE_SIZES } from "@/features/media/variants";
import { listThemes, resolveListTheme } from "@/features/premium/themes";
import { Link } from "@/i18n/navigation";
import { useText } from "@/i18n/use-text";
import styles from "./cards.module.css";
import { archivePrint, archivePrints } from "./wish-tones";

export function CardMediaLink({
  path,
  title,
  children,
}: {
  path: string;
  title: string;
  children: ReactNode;
}) {
  const t = useText();
  return (
    <Link
      href={path}
      className={styles["media-link"]}
      aria-label={t("Open {value0} from preview", { value0: title })}
    >
      {children}
    </Link>
  );
}

export function CardMedia({
  image,
  kind = "wish",
  priority = false,
  curated = false,
  singleOnMobile = false,
  guestListId,
  title,
  theme,
}: {
  theme?: string;
  image: ImageDetails | null;
  priority?: boolean;
  kind?: "wish" | "list";
  curated?: boolean;
  singleOnMobile?: boolean;
  guestListId?: string;
  title?: string;
}) {
  const art =
    kind === "list" ? listThemes[resolveListTheme(theme)].artwork : null;
  const sizes = [
    singleOnMobile && "(max-width: 760px) min(25vw, 7rem)",
    curated && "(max-width: 640px) 112px",
    CARD_IMAGE_SIZES,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div
      className={
        kind === "list"
          ? `${styles.media} ${styles["list-cover"]}`
          : styles.media
      }
      data-single-on-mobile={singleOnMobile || undefined}
    >
      {image ? (
        <MediaImage
          image={image}
          compact
          guestListId={guestListId}
          sizes={sizes}
        />
      ) : (
        <div
          className={styles.placeholder}
          aria-hidden="true"
          data-art={art ? "theme" : kind}
        >
          <Image
            loading={priority ? "eager" : "lazy"}
            alt=""
            src={
              art
                ? `/illustrations/themes/${art}`
                : `/illustrations/archive/${archivePrints[archivePrint(kind, title ?? "")]}`
            }
            width={400}
            height={400}
            sizes={sizes}
          />
          {kind === "wish" && (
            <span className={styles.seal}>
              <Gift size={26} />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function ListPreview({
  image,
  images,
  curated = false,
  singleOnMobile = false,
  title,
  theme,
}: {
  theme?: string;
  image: ImageDetails | null;
  images: ImageDetails[];
  curated?: boolean;
  singleOnMobile?: boolean;
  title?: string;
}) {
  const t = useText();

  if (image || !images.length)
    return (
      <CardMedia
        image={image}
        theme={theme}
        curated={curated}
        singleOnMobile={singleOnMobile}
        kind="list"
        title={title}
      />
    );

  const sizes = [
    singleOnMobile && "(max-width: 760px) min(25vw, 7rem)",
    curated && "(max-width: 640px) 64px",
    STACK_IMAGE_SIZES,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div
      className={`${styles.stack} ${styles["list-cover"]}`}
      data-single-on-mobile={singleOnMobile || undefined}
      aria-label={t("Preview of available wishes")}
    >
      {images.map((preview) => (
        <div key={preview.id} className={styles["stack-image"]}>
          <MediaImage image={preview} compact sizes={sizes} />
        </div>
      ))}
    </div>
  );
}

export function UserAvatar({
  image,
  compact = false,
}: {
  image: ImageDetails | null;
  compact?: boolean;
}) {
  return (
    <div
      className={`${styles.avatar} ${compact ? styles["compact-avatar"] : ""}`}
    >
      {image ? (
        <MediaImage image={image} compact sizes={compact ? "32px" : "64px"} />
      ) : (
        <UserRound aria-hidden="true" />
      )}
    </div>
  );
}
