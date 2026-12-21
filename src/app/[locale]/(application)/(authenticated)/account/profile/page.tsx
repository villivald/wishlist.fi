import { Heart, ShieldCheck, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import styles from "@/components/shell.module.css";
import { AccountDetails } from "@/features/account/components/account-details";
import { AccountLayout } from "@/features/account/components/account-layout";
import { ProfileForm } from "@/features/account/components/profile-form";
import { readProfile } from "@/features/account/service/account";
import { AccountSecurity } from "@/features/auth/components/account-security";
import { getAuthOrRedirect } from "@/features/auth/queries/get-auth-or-redirect";
import { suggestUsername } from "@/features/auth/utils/username";
import { ImageEditor } from "@/features/media/components/image-editor";
import { readAvatar } from "@/features/media/service/media";
import { PostingRules } from "@/features/moderation/components/posting-rules";
import { canModerate } from "@/features/moderation/service/operator";
import { readPremiumAccess } from "@/features/premium/service/entitlements";
import { Link } from "@/i18n/navigation";
import { getText } from "@/i18n/server";
import { accountPlanPath, blockedAccountsPath } from "@/paths";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getText();
  return {
    title: t("Account"),
    robots: { index: false, follow: false },
  };
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const t = await getText();

  const { user, session } = await getAuthOrRedirect();

  const [image, profile, access, { google }, admin] = await Promise.all([
    readAvatar(user.id),
    readProfile(user.id),
    readPremiumAccess(user.id),
    searchParams,
    canModerate(session.id),
  ]);

  return (
    <section className={`${styles.page} ${styles["profile-page"]}`}>
      <PostingRules userId={user.id} />
      <AccountLayout
        identity={<AccountDetails user={user} />}
        profile={
          <ProfileForm
            profile={profile}
            usernameSuggestion={suggestUsername(user.email)}
            premium={access.plan === "PREMIUM"}
          />
        }
        plan={
          <section
            className={styles["plan-summary"]}
            aria-labelledby="profile-plan-heading"
          >
            <p className={styles.muted}>{t("Your current plan")}</p>
            <h2 id="profile-plan-heading" className={styles["icon-label"]}>
              {access.plan === "PREMIUM" ? (
                <Sparkles size={20} aria-hidden="true" />
              ) : (
                <Heart size={20} aria-hidden="true" />
              )}
              {access.plan === "PREMIUM" ? "Premium" : t("Free")}
            </h2>
            <p>
              {access.plan === "PREMIUM"
                ? t(
                    "List themes, QR sharing cards, and private sharing are included in your plan.",
                  )
                : t("Premium adds list themes, QR cards, and private sharing.")}
            </p>
            <div className={styles.actions}>
              <Link
                href={accountPlanPath}
                className={styles["secondary-button"]}
              >
                {t("Your plan and promo codes")}
              </Link>
              <Link href="/premium">{t("Compare plans")}</Link>
            </div>
          </section>
        }
        avatar={
          <ImageEditor
            target={{ kind: "avatar" }}
            image={image}
            label={t("Your avatar")}
          />
        }
        security={
          <>
            {admin && (
              <a
                className={styles["secondary-button"]}
                href={`/moderation/${t.locale}`}
              >
                <ShieldCheck size={18} aria-hidden="true" />
                {t("Wishlist Admin")}
              </a>
            )}
            <Link
              href={blockedAccountsPath}
              className={styles["secondary-button"]}
            >
              {t("Blocked accounts")}
            </Link>
            <AccountSecurity userId={user.id} google={google} />
          </>
        }
      />
    </section>
  );
}
