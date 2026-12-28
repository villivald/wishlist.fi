import { BookmarkCheck, List } from "lucide-react";
import { useText } from "@/i18n/use-text";
import styles from "./cards.module.css";

export function ListWishCounts({
  enabled,
  availableWishCount,
  reservedWishCount,
}: {
  enabled: boolean;
  availableWishCount: number;
  reservedWishCount: number;
}) {
  const t = useText();
  if (!enabled && !reservedWishCount) return null;

  return (
    <p className={styles["list-counts"]}>
      {enabled && (
        <span>
          <List size={16} aria-hidden="true" />
          {t.plural(
            "{count} available wish",
            "{count} available wishes",
            availableWishCount,
          )}
        </span>
      )}
      {reservedWishCount > 0 && (
        <span>
          <BookmarkCheck size={16} aria-hidden="true" />
          {t("{count} reserved", { count: reservedWishCount })}
        </span>
      )}
    </p>
  );
}
