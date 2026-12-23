import { ShieldCheck } from "lucide-react";
import { cache } from "react";
import styles from "@/components/shell.module.css";
import { canModerate } from "@/features/moderation/service/operator";
import { Link } from "@/i18n/navigation";
import { getText } from "@/i18n/server";
import {
  accountDeletePath,
  accountPasswordPath,
  blockedAccountsPath,
} from "@/paths";
import { readAccountSecurity } from "../service/google";
import { GoogleFeedback, GoogleOption } from "./google-option";

const securityForRequest = cache((userId: string, sessionId: string) =>
  Promise.all([readAccountSecurity(userId), canModerate(sessionId)]),
);

export async function AccountSecurity({
  userId,
  sessionId,
  google,
}: {
  userId: string;
  sessionId: string;
  google?: string;
}) {
  const [t, [security, admin]] = await Promise.all([
    getText(),
    securityForRequest(userId, sessionId),
  ]);
  return (
    <>
      <div className={styles.actions}>
        {admin && (
          <a
            className={styles["secondary-button"]}
            href={`/moderation/${t.locale}`}
          >
            <ShieldCheck size={18} aria-hidden="true" />
            {t("Wishlist Admin")}
          </a>
        )}
        <Link href={blockedAccountsPath} className={styles["secondary-button"]}>
          {t("Blocked accounts")}
        </Link>
      </div>
      <GoogleFeedback status={google} intent="connect" />
      {security.googleConnected ? (
        <p>{t("Google is connected to your account.")}</p>
      ) : security.hasPassword ? (
        <GoogleOption
          intent="connect"
          incorrectPassword={google === "incorrect-password"}
        />
      ) : null}
      <div className={styles.actions}>
        <Link href={accountPasswordPath}>
          {security.hasPassword ? t("Change password") : t("Set a password")}
        </Link>
        <Link href={accountDeletePath}>{t("Delete account")}</Link>
      </div>
    </>
  );
}
