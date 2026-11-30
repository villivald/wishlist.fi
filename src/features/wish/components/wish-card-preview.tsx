import Image from "next/image";
import type { SelectedImage } from "@/features/media/components/image-picker";
import { MediaImage } from "@/features/media/components/media-image";
import type { MediaImage as ImageDetails } from "@/features/media/types";
import { useText } from "@/i18n/use-text";
import { currencies, formatWishPrice, parsePriceMinor } from "../utils/money";
import styles from "./wish-editor.module.css";
import { WishPriority } from "./wish-priority";

export function WishCardPreview({
  title,
  price,
  currency,
  priority,
  selected,
  currentImage,
}: {
  title: string;
  price: string;
  currency: string;
  priority: string;
  selected: SelectedImage | null;
  currentImage: ImageDetails | null;
}) {
  const t = useText();
  const name = title.trim() || t("Wish");
  const unit = currencies.find((value) => value === currency);
  let amount: number | null = null;
  // A partially typed price may not be valid yet.
  try {
    amount = parsePriceMinor(price);
  } catch {
    /* The form validates the price on submission. */
  }
  return (
    <figure className={styles.preview} aria-label={t("Wish preview")}>
      <figcaption>{t("Wish preview")}</figcaption>
      <div className={styles.card}>
        {(selected || currentImage) && (
          <div className={styles.photo} aria-hidden="true">
            {selected ? (
              <Image
                src={selected.previewUrl}
                width={320}
                height={320}
                alt=""
                unoptimized
              />
            ) : (
              <MediaImage
                image={currentImage}
                compact
                sizes="(max-width: 820px) 96px, 320px"
              />
            )}
          </div>
        )}
        <div className={styles.identity}>
          <p className={styles.name}>{name}</p>
          {unit && amount !== null && <p>{formatWishPrice(amount, unit, t)}</p>}
          <WishPriority priority={priority ? Number(priority) : null} />
        </div>
      </div>
    </figure>
  );
}
