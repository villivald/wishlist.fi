import type { Locale } from "@/i18n/config";
import { useEffect, useState, useRef } from "react";
import type { Reader } from "./artwork";
import type { TabRead } from "./tab-read";
import {
  screenKey,
  ownRowsDuringSwitch,
  type Content,
  type ReadTarget,
} from "./load";
export function useRecords(
  controller: Reader,
  target: ReadTarget,
  locale?: Locale,
  tabRead?: TabRead,
) {
  const [response, receive] = useState<{
    target: ReadTarget;
    value?: Content | "missing" | "offline";
  }>(() => ({ target, value: tabRead?.initial(target) }));
  // Sorting or opening the fulfilled section should not replace the list
  // header. Only retain the mounted page during a same-list filter change.
  const lastList = response.target;
  const filtering =
    lastList.kind === "list" &&
    target.kind === "list" &&
    screenKey(lastList) === screenKey(target) &&
    (lastList.sort !== target.sort ||
      lastList.onlyReserved !== target.onlyReserved ||
      lastList.fulfilledPage !== target.fulfilledPage);
  const result =
    response.target === target ||
    (filtering &&
      typeof response.value === "object" &&
      response.value.kind === "list")
      ? response.value
      : tabRead?.initial(target);
  const previous = useRef(target);
  const [pendingPull, startPull] = useState<ReadTarget>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const last = previous.current;
    previous.current = target;
    const collection = target.kind === "browse" || target.kind === "favorites";
    if (collection && (target.q?.length ?? 0) > 120) return;
    const typing =
      collection &&
      target.q &&
      (last.kind === "browse" || last.kind === "favorites") &&
      last.q !== target.q;
    const setResult = (value: Content | "missing" | "offline") => {
      startPull(undefined);
      receive((current) =>
        current.target === target && current.value === value
          ? current
          : { target, value },
      );
    };
    const first = tabRead?.take(target);
    const task = first?.task ?? new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load(request?: Promise<Content>, changed = false) {
      timer = setTimeout(() => {
        task.abort();
        setResult("offline");
      }, 20000);
      try {
        const data = await (request ??
          controller.records(target, task.signal, locale));
        if (task.signal.aborted) return;
        if (
          (!request && data.kind === "lists") ||
          (changed &&
            collection &&
            (last.kind === "browse" || last.kind === "favorites") &&
            last.view !== target.view)
        )
          tabRead?.preparePhotos(data, task.signal);
        clearTimeout(timer);
        setResult(data);
        timer = setTimeout(load, 30000);
      } catch (error) {
        clearTimeout(timer);
        if (!task.signal.aborted)
          setResult(
            // A live reload may replace the error class while the signed-in
            // session still holds the previous API client.
            typeof error === "object" &&
              error !== null &&
              "code" in error &&
              error.code === "not_found"
              ? "missing"
              : "offline",
          );
      }
    }
    if (first?.ready) {
      // Adopt the exact object that is already on screen before another
      // render can observe an empty handoff after take().
      setResult(first.ready);
      timer = setTimeout(load, 30000);
    } else if (typing || target.kind === "preview")
      timer = setTimeout(load, 300);
    else void load(first?.response, !first && last !== target);
    return () => {
      clearTimeout(timer);
      task.abort();
    };
  }, [controller, target, revision, locale, tabRead]);
  return {
    result,
    switchingCategory:
      (target.kind === "browse" || target.kind === "favorites") &&
      lastList.kind === target.kind &&
      lastList.view !== target.view,
    pendingOwnRows:
      typeof response.value === "object" && response.value.kind === "lists"
        ? ownRowsDuringSwitch(
            target,
            response.target,
            response.value.collection.items,
          )
        : undefined,
    // Badge totals are independent of filtering. Keep them stable only
    // while this same Favorites screen is editing its query.
    counts:
      target.kind === "favorites" &&
      response.target.kind === "favorites" &&
      typeof response.value === "object" &&
      response.value.kind === "collection"
        ? response.value.collection.counts
        : undefined,
    pulling: pendingPull === target,
    pull: () => {
      if (
        (target.kind === "browse" || target.kind === "favorites") &&
        (target.q?.length ?? 0) > 120
      )
        return;
      startPull(target);
      setRevision((n) => n + 1);
    },
    recheck: () => setRevision((n) => n + 1),
    refresh: () => {
      receive({ target });
      setRevision((n) => n + 1);
    },
  };
}
