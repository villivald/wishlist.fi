import { ChevronRight, Clock3, ShieldCheck } from "lucide-react";
import Image from "next/image";
import { notFound } from "next/navigation";
import shell from "@/components/shell.module.css";
import { getAuth } from "@/features/auth/actions/get-auth";
import { reportInput } from "@/features/moderation/report";
import { reasonLabels } from "@/features/moderation/report-copy";
import {
  accountOverview,
  moderationStats,
} from "@/features/moderation/service/admin";
import {
  type Decision,
  decisionSchema,
  pageSize,
  reviewDetail,
  reviewQueue,
} from "@/features/moderation/service/review";
import { isLocale, languageTag } from "@/i18n/config";
import { createText } from "@/i18n/text";
import { resolveReport } from "./actions";
import styles from "./review.module.css";
import { AdminStats, AdminUsers } from "./sections";

function labels(t: ReturnType<typeof createText>) {
  const reset = t(
    "Replace the username and remove the name, description and portrait. Lists stay intact.",
  );
  const actions: Record<Decision, [string, string]> = {
    dismiss: [
      t("Close without action"),
      t("Keep the item and account unchanged."),
    ],
    archive: [
      t("Archive list"),
      t(
        "Everyone loses access to this list and its images. Active reservations end.",
      ),
    ],
    deleteWish: [
      t("Permanently delete wish"),
      t(
        "Delete the wish, its reservations and saved copies in Favorites. This cannot be undone.",
      ),
    ],
    blockImage: [
      t("Remove and block this image"),
      t(
        "Remove this photo and prevent matching uploads. Other existing copies need separate review.",
      ),
    ],
    detach: [
      t("Remove reported image"),
      t("Remove the image and its description. Keep the rest of the item."),
    ],
    resetProfile: [t("Reset public profile"), reset],
    revoke: [
      t("Revoke invitation"),
      t(
        "The pending invitation stops working. Existing access stays unchanged.",
      ),
    ],
    suspend: [
      t("Suspend account"),
      t(
        "Sign the person out everywhere, prevent sign-in and revoke their pending outgoing invitations. Memberships, reservations and billing stay unchanged.",
      ),
    ],
    release: [
      t("Restore sign-in"),
      t("Allow future sign-ins. Invitations and removed content stay removed."),
    ],
  };
  const kinds = {
    profile: t("Public profile"),
    list: t("List"),
    wish: t("Wish"),
    image: t("Image"),
    invitation: t("List invitation"),
    groupInvitation: t("Group invitation"),
  };
  const reasons = reasonLabels(t);
  return {
    actions,
    reset,
    kind: (kind: string) =>
      kind === "account"
        ? t("Admin action")
        : kinds[reportInput.shape.kind.parse(kind)],
    reason: (reason: string) => reasons[reportInput.shape.reason.parse(reason)],
    decision: (row: { decision: string | null; releasedAt: Date | null }) =>
      row.releasedAt
        ? t("Sign-in restored")
        : actions[decisionSchema.parse(row.decision)][0],
  };
}

export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{
    report?: string;
    view?: string;
    user?: string;
    history?: string;
    page?: string;
    status?: string;
  }>;
}) {
  const { lang } = await params;
  const { session } = await getAuth();
  if (!session || !isLocale(lang)) notFound();
  const t = createText(lang);
  const copy = labels(t);
  const query = await searchParams;
  const users = query.view === "users";
  const stats = query.view === "stats";
  const reports = !users && !stats;

  const history = reports && query.history === "1";
  const user = typeof query.user === "string" ? query.user : undefined;
  const page = Number(query.page ?? 1);
  const id =
    reports && typeof query.report === "string" ? query.report : undefined;
  const base = "/moderation/" + lang;
  const href = (n: number, report?: string) =>
    base +
    "?" +
    new URLSearchParams({
      page: String(n),
      ...(history && { history: "1" }),
      ...(report && { report }),
    });
  const detail = id ? await reviewDetail(session.id, id) : null;
  const queue =
    id || !reports ? null : await reviewQueue(session.id, history, page);
  const accounts = users ? await accountOverview(session.id, user) : null;
  const counts = stats ? await moderationStats(session.id) : null;
  if (!queue && !detail && !accounts && !counts) notFound();
  const here = users
    ? base + "?view=users" + (user ? "&user=" + encodeURIComponent(user) : "")
    : stats
      ? base + "?view=stats"
      : href(page, id);
  const other = lang === "en" ? "fi" : "en";
  const format = new Intl.DateTimeFormat(languageTag(lang), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Helsinki",
  });
  const time = (date: Date) => (
    <time dateTime={date.toISOString()}>{format.format(date)}</time>
  );
  const status =
    query.status === "saved"
      ? t("Decision saved.")
      : query.status === "stale"
        ? t("The report or item changed. Review it again.")
        : query.status === "failed"
          ? t("No change was saved. Please try again.")
          : null;
  return (
    <main className={styles.main}>
      <header className={styles.top}>
        <a className={styles.brand} href={base}>
          <ShieldCheck aria-hidden="true" size={26} /> {t("Wishlist Admin")}
        </a>
        <a href={here.replace(base, "/moderation/" + other)} lang={other}>
          {other === "fi" ? "Suomi" : "English"}
        </a>
      </header>
      <nav className={styles.tabs} aria-label={t("Wishlist Admin")}>
        <a aria-current={reports && !history ? "page" : undefined} href={base}>
          {t("Open reports")}
        </a>
        <a
          aria-current={history ? "page" : undefined}
          href={base + "?history=1"}
        >
          {t("Reviewed")}
        </a>
        <a
          aria-current={users ? "page" : undefined}
          href={base + "?view=users"}
        >
          {t("Users")}
        </a>
        <a
          aria-current={stats ? "page" : undefined}
          href={base + "?view=stats"}
        >
          {t("Statistics")}
        </a>
      </nav>
      <h1>
        {users
          ? t("Users")
          : stats
            ? t("Statistics")
            : history
              ? t("Moderation history")
              : t("Report review")}
      </h1>
      {accounts && (
        <AdminUsers
          result={accounts}
          lang={lang}
          id={user}
          missing={query.status === "missing"}
        />
      )}
      {counts && <AdminStats stats={counts} lang={lang} />}

      {status && (
        <p className={styles.notice} role="status">
          {status}
        </p>
      )}
      {queue && (
        <>
          <p>
            {history
              ? t("Only the decision and a minimal record remain after review.")
              : t(
                  "Review the most urgent reports first. Aim to respond within 24 hours.",
                )}
          </p>
          {!history && queue.overdue > 0 && (
            <p className={styles.notice}>
              <Clock3 aria-hidden="true" size={18} />
              {t("Over 24 hours")} · {queue.overdue}
            </p>
          )}
          {queue.items.length ? (
            <ul className={styles.queue}>
              {queue.items.map((row) => (
                <li key={row.id}>
                  <a href={href(page, row.id)}>
                    <span className={styles.line}>
                      <span>
                        {copy.kind(row.kind)} ·{" "}
                        {time(row.resolvedAt ?? row.createdAt)}
                      </span>
                      {!history && row.urgent && (
                        <strong className={styles.badge}>
                          {t("Priority")}
                        </strong>
                      )}
                      <strong>{copy.reason(row.reason)}</strong>
                      {row.resolvedAt && <span>{copy.decision(row)}</span>}
                    </span>
                    <ChevronRight aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.card}>
              {history ? t("No decisions yet") : t("No open reports")}
            </p>
          )}
          {queue.total > pageSize && (
            <nav className={styles.pages}>
              {page > 1 && <a href={href(page - 1)}>{t("Previous page")}</a>}{" "}
              <span>
                {page} / {Math.ceil(queue.total / pageSize)}
              </span>{" "}
              {page * pageSize < queue.total && (
                <a href={href(page + 1)}>{t("Next page")}</a>
              )}
            </nav>
          )}
        </>
      )}
      {detail && (
        <>
          <a href={href(page)}>{t("Back to reports")}</a>
          <article className={styles.card}>
            <p>
              {copy.kind(detail.kind)} · {time(detail.createdAt)}
            </p>
            <h2>{copy.reason(detail.reason)}</h2>
            {detail.note && (
              <>
                <h3>{t("Reporter’s note")}</h3>
                <p className={styles.quoted} dir="auto">
                  {detail.note}
                </p>
              </>
            )}
            {detail.resolvedAt ? (
              <>
                <p>
                  {copy.actions[decisionSchema.parse(detail.decision)][0]} ·{" "}
                  {time(detail.resolvedAt)}
                </p>
                {detail.managedAccountId && (
                  <a
                    href={
                      base +
                      "?view=users&user=" +
                      encodeURIComponent(detail.managedAccountId)
                    }
                  >
                    {t("Account ID")} · <bdi>{detail.managedAccountId}</bdi>
                  </a>
                )}
                {detail.suspendedAccountId && !detail.managedAccountId && (
                  <p>
                    {t("Suspended account ID")} ·{" "}
                    <bdi>{detail.suspendedAccountId}</bdi>
                  </p>
                )}
                {detail.releasedAt && (
                  <p>
                    {t("Sign-in restored")} · {time(detail.releasedAt)}
                  </p>
                )}
              </>
            ) : detail.subject ? (
              <>
                <h3>{t("Reported item")}</h3>
                <div className={styles.quoted}>
                  <strong dir="auto">{detail.subject.title}</strong>
                  {detail.subject.text && (
                    <p dir="auto">{detail.subject.text}</p>
                  )}
                  {detail.subject.link && (
                    <p dir="ltr">{detail.subject.link}</p>
                  )}
                  {detail.subject.photo && (
                    <details>
                      <summary>{t("Show reported image")}</summary>
                      <Image
                        className={styles.image}
                        unoptimized
                        src={"/api/moderation/" + detail.id}
                        alt={detail.subject.photo.alt}
                        width={600}
                        height={450}
                      />
                    </details>
                  )}
                </div>
              </>
            ) : (
              <p role="status">
                {t(
                  "The item has changed or is no longer available. You can close the report without taking action.",
                )}
              </p>
            )}
          </article>
          {detail.actions.length > 0 && (
            <form
              className={styles.card}
              action={resolveReport.bind(null, lang)}
            >
              <input type="hidden" name="id" value={detail.id} />
              <fieldset className={styles.options}>
                <legend>{t("Review decision")}</legend>
                {detail.actions.map((action) => (
                  <label key={action}>
                    <input
                      type="radio"
                      name="decision"
                      value={action}
                      required
                    />
                    <span>
                      <strong>{copy.actions[action][0]}</strong>
                      {copy.actions[action][1]}
                      {action === "suspend" &&
                        detail.kind === "profile" &&
                        " " + copy.reset}
                    </span>
                  </label>
                ))}
              </fieldset>
              <label className={styles.confirm}>
                <input type="checkbox" name="confirm" required value="yes" />
                {t(
                  "I have checked the item and the consequences of my decision.",
                )}
              </label>
              <button className={shell.button} type="submit">
                {t("Save decision")}
              </button>
            </form>
          )}
        </>
      )}
      <footer className={styles.pages}>
        <a href={`/${lang}/account/profile`}>{t("Account settings")}</a>
        <a href={`/${lang}`}>{t("Return to Wishlist")}</a>
      </footer>
    </main>
  );
}
