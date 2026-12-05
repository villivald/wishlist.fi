"use client";

import { Search, SlidersHorizontal } from "lucide-react";
import { useId, useState } from "react";
import { AutoFilterForm } from "@/components/auto-filter-form";
import styles from "@/components/shell.module.css";
import { currencies } from "@/features/wish/utils/money";
import { localizedPath } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import { useText } from "@/i18n/use-text";
import { browsePath } from "@/paths";
import type { DiscoveryFilters as Filters } from "../service/query";
import browse from "./discovery.module.css";

export function DiscoveryFilters({
  filters,
  completionMessage,
}: {
  filters: Filters;
  completionMessage?: string;
}) {
  const t = useText();

  const wishes = filters.view === "wishes";
  const users = filters.view === "users";
  const hasAdvancedFilters = !!(
    filters.currency ||
    filters.min ||
    filters.max ||
    filters.priority ||
    filters.sort.startsWith("price")
  );
  const [advancedOpen, setAdvancedOpen] = useState<boolean | undefined>(
    hasAdvancedFilters ? true : undefined,
  );

  const filterId = useId();
  const panelId = `${filterId}-options`;
  const priceHelpId = `${filterId}-price-help`;
  const activeCount = [
    filters.sort !== "newest",
    filters.reservable,
    filters.currency,
    filters.min,
    filters.max,
    filters.priority,
  ].filter(Boolean).length;
  const [open, setOpen] = useState(activeCount > 0);
  const searchLabel = users
    ? t("Search people")
    : wishes
      ? t("Search wishes")
      : t("Search lists");
  return (
    <AutoFilterForm
      action={localizedPath(browsePath, t.locale)}
      className={browse.filters}
      label={t("Browse filters")}
      completionMessage={completionMessage}
    >
      <input type="hidden" name="view" value={filters.view} />
      {filters.owner && (
        <input type="hidden" name="owner" value={filters.owner} />
      )}
      <div className={styles.field}>
        <label
          className={browse["search-label"]}
          htmlFor={`${filterId}-search`}
        >
          {searchLabel}
        </label>
        <div className={browse["search-input"]}>
          <Search size={18} aria-hidden="true" />
          <input
            id={`${filterId}-search`}
            type="search"
            name="q"
            placeholder={searchLabel}
            maxLength={120}
            defaultValue={filters.q}
          />
        </div>
      </div>
      <button
        type="button"
        className={`${styles["secondary-button"]} ${browse.toggle}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal size={17} aria-hidden="true" />
        {t("Filters")}
        {activeCount > 0 && <span>({activeCount})</span>}
      </button>
      <div id={panelId} className={browse.options} data-open={open}>
        <div className={styles.field}>
          <label htmlFor={`${filterId}-sort`}>{t("Sort by")}</label>
          <select
            id={`${filterId}-sort`}
            name="sort"
            defaultValue={filters.sort}
          >
            <option value="newest">{t("Newest first")}</option>
            <option value="title">
              {users ? t("Name A–Z") : t("Title A–Z")}
            </option>
            {wishes && (
              <>
                <option value="priority">{t("Highest priority")}</option>
                <option value="price-low">{t("Price: low to high")}</option>
                <option value="price-high">{t("Price: high to low")}</option>
              </>
            )}
          </select>
        </div>
        {wishes && (
          <details
            className={`${styles.disclosure} ${browse.advanced}`}
            open={advancedOpen ?? hasAdvancedFilters}
            onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
          >
            <summary>{t("Price and priority filters")}</summary>
            <div className={styles["form-row"]}>
              <div className={styles.field}>
                <label htmlFor={`${filterId}-currency`}>{t("Currency")}</label>
                <select
                  id={`${filterId}-currency`}
                  name="currency"
                  defaultValue={filters.currency ?? ""}
                  aria-describedby={priceHelpId}
                >
                  <option value="">{t("Any currency")}</option>
                  {currencies.map((currency) => (
                    <option key={currency} value={currency}>
                      {currency}
                    </option>
                  ))}
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor={`${filterId}-min`}>{t("Minimum price")}</label>
                <input
                  id={`${filterId}-min`}
                  name="min"
                  inputMode="decimal"
                  maxLength={24}
                  defaultValue={filters.min}
                  aria-describedby={priceHelpId}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor={`${filterId}-max`}>{t("Maximum price")}</label>
                <input
                  id={`${filterId}-max`}
                  name="max"
                  inputMode="decimal"
                  maxLength={24}
                  defaultValue={filters.max}
                  aria-describedby={priceHelpId}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor={`${filterId}-priority`}>
                  {t("Minimum priority")}
                </label>
                <select
                  id={`${filterId}-priority`}
                  name="priority"
                  defaultValue={filters.priority}
                >
                  <option value="">{t("Any priority")}</option>
                  {[1, 2, 3, 4, 5].map((priority) => (
                    <option key={priority} value={priority}>
                      {t.plural("{count} star", "{count} stars", priority)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p id={priceHelpId} className={styles.muted}>
              {t(
                "Choose a currency to filter or sort by price. Only wishes priced in that currency are included.",
              )}
            </p>
          </details>
        )}
        <div className={styles["filter-options"]}>
          {!users && (
            <label className={styles["checkbox-label"]}>
              <input
                type="checkbox"
                name="reservable"
                defaultChecked={filters.reservable}
              />
              {t("Reservations enabled")}
            </label>
          )}
          {users && (
            <p className={styles.muted}>
              {t(
                "Find people by display name or username. Only people with a list visible to anyone appear here.",
              )}
            </p>
          )}
        </div>
      </div>
      <Link
        className={browse.clear}
        data-active={!!(activeCount || filters.q || filters.owner)}
        data-reset-filters
        href={`${browsePath}?view=${filters.view}`}
      >
        {t("Clear filters")}
      </Link>
    </AutoFilterForm>
  );
}
