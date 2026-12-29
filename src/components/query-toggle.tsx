"use client";

import { useSearchParams } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import styles from "./shell.module.css";

export function QueryToggle({
  name,
  preference,
  checked,
  label,
}: {
  name: string;
  preference?: string;
  checked: boolean;
  label: string;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [optimisticChecked, setOptimisticChecked] = useOptimistic(checked);
  return (
    <label className={styles["checkbox-label"]} aria-busy={pending}>
      <input
        type="checkbox"
        role="switch"
        checked={optimisticChecked}
        aria-disabled={pending}
        onChange={(event) => {
          if (pending) return;
          const nextChecked = event.target.checked;
          const query = new URLSearchParams(params);
          // Incoming links can override this view without writing a preference.
          if (preference) {
            const secure =
              window.location.protocol === "https:" ? "; Secure" : "";
            document.cookie = `${preference}=1; Max-Age=${nextChecked ? 31536000 : 0}; Path=/; SameSite=Lax${secure}`;
          }
          // An explicit off value also changes the URL when the bare page
          // inherited an enabled preference from its cookie.
          if (preference) query.set(name, nextChecked ? "1" : "0");
          else if (nextChecked) query.set(name, "1");
          else query.delete(name);
          query.delete("page");
          startTransition(() => {
            setOptimisticChecked(nextChecked);
            router.replace(`${pathname}?${query}`, { scroll: false });
          });
        }}
      />
      {label}
    </label>
  );
}
