"use client";

import { useCallback, useLayoutEffect, useRef } from "react";
import shell from "@/components/shell.module.css";
import { usePathname } from "@/i18n/navigation";
import styles from "./header-navigation.module.css";
import { NavigationCaption, type NavigationItem, NavLink } from "./nav-link";
import { useDetailSection } from "./navigation-context";

const instantSelection =
  "(prefers-reduced-motion: reduce), (forced-colors: active)";

function tabClip(link: DOMRect, layer: DOMRect, edge: number, xOffset = 0) {
  const insets = [
    link.top - layer.top,
    layer.right - link.right - xOffset,
    layer.bottom - link.bottom,
    link.left - layer.left + xOffset,
  ].map((offset) => `${offset + edge}px`);
  return `inset(${insets.join(" ")} round calc(var(--radius) - ${edge}px))`;
}

export function HeaderNavigation({
  label,
  items,
  member,
}: {
  label: string;
  items: NavigationItem[];
  member: boolean;
}) {
  const pathname = usePathname();
  const section = useDetailSection();
  const detail =
    /^\/lists\/[^/]+(?:\/wishes\/[^/]+)?$/.test(pathname) &&
    pathname !== "/lists/shared" &&
    !pathname.endsWith("/new");
  const selected = items.findIndex(({ href, match = href }) =>
    detail
      ? match === `/${section}`
      : pathname === match || pathname.startsWith(`${match}/`),
  );
  const navigation = useRef<HTMLElement>(null);
  const border = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const previous = useRef(selected);
  const animations = useRef<Animation[]>([]);

  const settle = useCallback(() => {
    animations.current.forEach((animation) => {
      animation.onfinish = null;
      animation.cancel();
    });
    animations.current = [];
    navigation.current?.removeAttribute("data-highlight-moving");
  }, []);

  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = selected;
    if (from === selected) return;

    const nav = navigation.current;
    const edge = border.current;
    const face = fill.current;
    const links = nav?.querySelectorAll(":scope > a");
    const start = links?.[from];
    const end = links?.[selected];
    if (
      !nav ||
      !edge ||
      !face ||
      !start ||
      !end ||
      window.matchMedia(instantSelection).matches ||
      !CSS.supports("clip-path", "inset(0 round 2px)")
    ) {
      settle();
      return;
    }

    const frame = edge.getBoundingClientRect();
    const startBounds = start.getBoundingClientRect();
    const endBounds = end.getBoundingClientRect();
    const distance = endBounds.left - startBounds.left;
    const overshoot = Math.sign(distance) * Math.min(2, Math.abs(distance));
    // Clip the yellow face and its ink-colored captions together. The original
    // captions stay readable on the header wherever the tab does not cover them.
    const transition = [
      [edge, 0],
      [face, 1],
    ] as const;
    const keyframes = transition.map(([layer, inset]) => [
      {
        clipPath: animations.current.length
          ? getComputedStyle(layer).clipPath
          : tabClip(startBounds, frame, inset),
        easing: "ease-out",
      },
      {
        clipPath: tabClip(endBounds, frame, inset, overshoot),
        offset: 0.8,
        easing: "ease-in-out",
      },
      { clipPath: tabClip(endBounds, frame, inset) },
    ]);

    settle();
    const options: KeyframeAnimationOptions = {
      duration: 220,
      fill: "both",
    };
    animations.current = transition.map(([layer], index) =>
      layer.animate(keyframes[index], options),
    );
    animations.current[0].onfinish = settle;
    nav.setAttribute("data-highlight-moving", "");
  }, [selected, settle]);

  useLayoutEffect(() => {
    const preference = window.matchMedia(instantSelection);
    preference.addEventListener("change", settle);
    window.addEventListener("resize", settle);
    return () => {
      preference.removeEventListener("change", settle);
      window.removeEventListener("resize", settle);
      settle();
    };
  }, [settle]);

  const layout = member
    ? `${shell.navigation} ${shell["member-navigation"]}`
    : shell.navigation;
  return (
    <nav
      ref={navigation}
      aria-label={label}
      className={`${layout} ${styles.navigation}`}
      onFocus={settle}
    >
      {items.map((item, index) => (
        <NavLink key={item.href} {...item} active={index === selected} />
      ))}
      <div
        ref={border}
        className={`${styles.layer} ${styles.border}`}
        aria-hidden="true"
        data-highlight-border
      />
      <div
        ref={fill}
        className={`${layout} ${styles.layer} ${styles.fill}`}
        aria-hidden="true"
        inert
      >
        {items.map(({ href, label, icon, compactLabel }) => (
          <span key={href} className={shell["navigation-label"]}>
            <NavigationCaption
              label={label}
              icon={icon}
              compactLabel={compactLabel}
            />
          </span>
        ))}
      </div>
    </nav>
  );
}
