"use client";

import { useEffect } from "react";
import { useRouter } from "@/i18n/navigation";

const channel = "wishlist-access";
// Using the same channel instance keeps the originating confirmation open.
let activeChannel: BroadcastChannel | null = null;
export function notifyVisibilityChange() {
  activeChannel?.postMessage("refresh");
}

// Other tabs only need to know their server data may be stale. Never send
// account IDs, targets or the direction of a change between windows.
export function VisibilityRefresh() {
  const router = useRouter();
  useEffect(() => {
    const incoming =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(channel)
        : null;
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    activeChannel = incoming;
    if (incoming) incoming.onmessage = refresh;
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      if (activeChannel === incoming) activeChannel = null;
      incoming?.close();
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return null;
}
