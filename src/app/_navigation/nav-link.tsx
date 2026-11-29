"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";
import shell from "@/components/shell.module.css";
import { Link, usePathname } from "@/i18n/navigation";
import { useText } from "@/i18n/use-text";
import styles from "./nav-link.module.css";
import { useDetailSection } from "./navigation-context";

function NavigationProgress() {
  const { pending } = useLinkStatus();
  const t = useText();
  return (
    <>
      <span
        aria-hidden="true"
        className={styles.progress}
        data-navigation-pending={pending || undefined}
      />
      <span
        aria-live="polite"
        aria-atomic="true"
        className={shell["visually-hidden"]}
      >
        {pending ? t("Loading") : null}
      </span>
    </>
  );
}

export type NavigationItem = {
  href: string;
  match?: string;
  label: string;
  icon?: ReactNode;
  compactLabel?: string;
};

export function NavLink({
  href,
  match = href,
  label,
  icon,
  compactLabel,
}: NavigationItem) {
  const pathname = usePathname();
  const section = useDetailSection();
  const detail =
    /^\/lists\/[^/]+(?:\/wishes\/[^/]+)?$/.test(pathname) &&
    pathname !== "/lists/shared" &&
    !pathname.endsWith("/new");
  const active = detail
    ? match === `/${section}`
    : pathname === match || pathname.startsWith(`${match}/`);

  return (
    <Link
      href={href}
      className={styles.link}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      title={label}
    >
      {icon}
      <span
        className={
          compactLabel ? shell["full-nav-caption"] : shell["nav-caption"]
        }
      >
        {label}
      </span>
      {compactLabel && (
        <span className={shell["compact-nav-caption"]}>{compactLabel}</span>
      )}
      <NavigationProgress />
    </Link>
  );
}
