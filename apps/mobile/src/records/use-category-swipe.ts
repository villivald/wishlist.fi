import { useLayoutEffect, useRef, useState } from "react";
import type { Category } from "@/mobile-api/v1/records";
import type { CollectionTarget, Content, ReadTarget } from "./load";
import type { Navigation } from "./navigation";
import { adjacentViews, type TabRead } from "./tab-read";

export function useCategorySwipe(
  source: ReadTarget,
  read: TabRead | undefined,
  nav: Navigation,
  active: Extract<Content, { kind: "collection" }> | undefined,
) {
  const request = useRef<
    | {
        from: CollectionTarget;
        target: CollectionTarget;
        cancel: () => void;
      }
    | undefined
  >(undefined);
  const [preview, show] = useState<{
    from: CollectionTarget;
    target: CollectionTarget;
    data?: Extract<Content, { kind: "collection" }>;
  }>();
  // Retire the preview only once the route has actually changed. Clearing
  // it in the release callback leaves a gap if navigation renders later.
  if (preview && preview.from !== source) show(undefined);
  useLayoutEffect(
    () => () => {
      request.current?.cancel();
      request.current = undefined;
    },
    [source, read],
  );
  // Keep the dependencies primitive so a periodic refresh of the current
  // page doesn't restart speculative reads on an idle screen.
  const [first, second] = adjacentViews(active?.collection);
  useLayoutEffect(() => {
    if (first && (source.kind === "browse" || source.kind === "favorites"))
      return read?.prepareNeighbors(source, second ? [first, second] : [first]);
  }, [source, read, first, second]);

  function approach(view: Category | undefined) {
    request.current?.cancel();
    request.current = undefined;
    if (
      !view ||
      !read ||
      (source.kind !== "browse" && source.kind !== "favorites") ||
      (source.q?.length ?? 0) > 120
    )
      return;
    const { target, ready, cancel } = read.beginCategory(
      source,
      view,
      (data) => {
        if (data?.kind === "collection") show({ from: source, target, data });
        else
          show((current) => (current?.target === target ? undefined : current));
      },
    );
    show({
      from: source,
      target,
      data: ready?.kind === "collection" ? ready : undefined,
    });
    request.current = { from: source, target, cancel };
  }

  function choose(view: Category) {
    const next = request.current;
    if (read && next && next.from === source && next.target.view === view) {
      read.confirm(next.target);
      nav.turn(next.from, next.target);
    } else {
      approach(undefined);
      if (
        read &&
        (source.kind === "browse" || source.kind === "favorites") &&
        source.view !== view &&
        (source.q?.length ?? 0) <= 120
      ) {
        const { target } = read.beginCategory(source, view);
        read.confirm(target);
        nav.turn(source, target);
      } else nav.choose(view);
    }
  }
  return {
    approach,
    choose,
    preview: preview?.from === source ? preview : undefined,
  };
}
