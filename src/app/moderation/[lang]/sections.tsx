import { Search, ShieldAlert } from "lucide-react";
import { randomUUID } from "node:crypto";
import shell from "@/components/shell.module.css";
import { reportReasons } from "@/features/moderation/report";
import { reasonLabels } from "@/features/moderation/report-copy";
import type {
  accountOverview,
  moderationStats,
} from "@/features/moderation/service/admin";
import { languageTag, type Locale } from "@/i18n/config";
import { createText } from "@/i18n/text";
import { searchUsers, suspendUser } from "./actions";
import styles from "./review.module.css";

export function AdminStats({
  stats,
  lang,
}: {
  stats: NonNullable<Awaited<ReturnType<typeof moderationStats>>>;
  lang: Locale;
}) {
  const t = createText(lang);
  const format = new Intl.NumberFormat(languageTag(lang));
  const counts = [
    [t("Open reports"), stats.pending],
    [t("Priority reports"), stats.urgent],
    [t("Over 24 hours"), stats.overdue],
    [t("Reviewed reports"), stats.reviewed],
    [t("Suspended accounts"), stats.suspended],
    [t("Active blocks"), stats.blocks],
  ] as const;
  return (
    <>
      <dl className={styles.metrics}>
        {counts.map(([label, count]) => (
          <div key={label} className={styles.card}>
            <dt>{label}</dt>
            <dd>{format.format(count)}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.notice}>
        {t(
          "Priority and overdue counts are part of open reports. Active blocks count current restrictions in each direction. Individual blocks stay private.",
        )}
      </p>
    </>
  );
}

export function AdminUsers({
  result,
  lang,
  id,
  missing,
}: {
  result: NonNullable<Awaited<ReturnType<typeof accountOverview>>>;
  lang: Locale;
  id?: string;
  missing: boolean;
}) {
  const { person, self } = result;
  const t = createText(lang);
  const reasons = reasonLabels(t);
  return (
    <>
      <form action={searchUsers.bind(null, lang)} className={styles.card}>
        <div className={styles.search}>
          <label>
            {t("Find by")}
            <select name="by">
              <option value="username">{t("Username")}</option>
              <option value="email">{t("Email")}</option>
              <option value="id">{t("Account ID")}</option>
            </select>
          </label>
          <label className={styles.term}>
            {t("Exact match")}
            <input
              type="search"
              required
              name="query"
              maxLength={254}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
          <button type="submit" className={shell.button}>
            <Search size={18} aria-hidden="true" />
            {t("Find account")}
          </button>
        </div>
      </form>
      {(missing || (id && !person)) && (
        <p role="status" className={styles.notice}>
          {t("No matching account found.")}
        </p>
      )}
      {person && (
        <section className={styles.card}>
          <h2>
            <bdi>@{person.username}</bdi>
          </h2>
          <p>
            {t("Account ID")} · <bdi>{person.id}</bdi>
          </p>
          <p>
            {t("Joined")} ·{" "}
            {new Intl.DateTimeFormat(languageTag(lang), {
              dateStyle: "medium",
              timeZone: "Europe/Helsinki",
            }).format(person.createdAt)}{" "}
            ·{" "}
            {person.emailVerified ? t("Email verified") : t("Email unverified")}
          </p>
          {self ? (
            <p>{t("This is your administrator account.")}</p>
          ) : person.suspendedByReport ? (
            <>
              <p className={styles.notice}>{t("Sign-in suspended")}</p>
              <a
                className={shell["secondary-button"]}
                href={`/moderation/${lang}?history=1&report=${encodeURIComponent(person.suspendedByReport)}`}
              >
                {t("Review suspension and restore sign-in")}
              </a>
            </>
          ) : (
            <>
              <p>{t("Sign-in allowed")}</p>
              <details className={styles.disclosure}>
                <summary>{t("Suspend account")}</summary>
                <form
                  action={suspendUser.bind(
                    null,
                    lang,
                    person.id,
                    person.username,
                    randomUUID(),
                  )}
                  className={styles.suspension}
                >
                  <p>
                    {t(
                      "Sign the person out everywhere, prevent sign-in and revoke their pending outgoing invitations. Memberships, reservations and billing stay unchanged.",
                    )}
                  </p>
                  <p>
                    {t(
                      "The public profile and lists stay visible. Review reported content separately.",
                    )}
                  </p>
                  <label>
                    {t("Reason for suspension")}
                    <select required name="reason" defaultValue="">
                      <option value="" disabled>
                        {t("Choose a reason")}
                      </option>
                      {reportReasons.map((reason) => (
                        <option key={reason} value={reason}>
                          {reasons[reason]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.confirm}>
                    <input
                      type="checkbox"
                      required
                      name="confirm"
                      value="yes"
                    />
                    {t(
                      "I have checked the account and the consequences of suspension.",
                    )}
                  </label>
                  <button type="submit" className={shell["danger-button"]}>
                    <ShieldAlert aria-hidden="true" size={18} />
                    {t("Suspend @{username}", { username: person.username })}
                  </button>
                </form>
              </details>
            </>
          )}
        </section>
      )}
    </>
  );
}
