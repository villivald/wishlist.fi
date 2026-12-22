import { useEffect, useEffectEvent, useState } from "react";
import { RequestError } from "../auth/api";
export function useSharingRead<T>(
  active: boolean,
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  paused = false,
  interval = 30000,
) {
  const [result, set] = useState<{
    key: string;
    value: T | "missing" | "offline";
  }>();
  const [revision, update] = useState(0);
  const request = useEffectEvent(load);
  if (!active && result) set(undefined);
  useEffect(() => {
    if (!active || paused) return;
    const task = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function fetchLatest() {
      timer = setTimeout(() => {
        task.abort();
        set({ key, value: "offline" });
      }, 18000);
      try {
        const value = await request(task.signal);
        if (task.signal.aborted) return;
        set({ key, value });
        clearTimeout(timer);
        timer = setTimeout(fetchLatest, interval);
      } catch (error) {
        clearTimeout(timer);
        if (!task.signal.aborted)
          set({
            key,
            value:
              error instanceof RequestError && error.code === "not_found"
                ? "missing"
                : "offline",
          });
      }
    }
    void fetchLatest();
    return () => {
      clearTimeout(timer);
      task.abort();
    };
  }, [active, key, revision, paused, interval]);
  return {
    result: active && result?.key === key ? result.value : undefined,
    refresh: () => {
      set(undefined);
      update((n) => n + 1);
    },
  };
}
