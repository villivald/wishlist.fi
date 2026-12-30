import { expect, it } from "vitest";
import {
  barPosition,
  barTarget,
  pageDrag,
  pageOffset,
  pageStep,
  shouldDismiss,
} from "./gestures";

it("moves just one page on a pull or quick flick and cancels short or reversed drags", () => {
  expect(pageStep(-290, -100, 390)).toBe(1);
  expect(pageStep(75, 0, 390)).toBe(-1);
  expect(pageStep(32, 500, 390)).toBe(-1);
  expect(pageStep(-32, -40, 390)).toBe(0);
  expect(pageStep(-12, -900, 390)).toBe(0);
  expect(pageStep(-85, 380, 390)).toBe(0);
});
it("resists the ends and follows a reversing finger", () => {
  const offset = pageDrag(100, 390, 1, 3);
  expect(offset).toBe(100);
  expect(pageDrag(-370, 390, 0, 3)).toBe(-370);
  expect(pageDrag(-510, 390, 0, 3)).toBe(-390);
  expect(pageDrag(-100, 390, 1, 3)).toBe(-offset);
  expect(pageDrag(100, 390, 0, 3)).toBeLessThan(26);
  expect(pageDrag(-100, 390, 2, 3)).toBeGreaterThan(-26);
  expect(pageDrag(0, 320, 1, 3)).toBe(0);
});
it("keeps neighboring results together on a swipe, reversal or direct tap", () => {
  for (const [from, to] of [
    [0, 1],
    [1, 0],
    [1, 2],
    [2, 0],
    [0, 2],
  ]) {
    const span = Math.abs(to - from);
    for (const progress of [0, 0.1, 0.8, 0.6, 1]) {
      const current = from + (to - from) * progress;
      const before = pageOffset(from, current, span, 393);
      const after = pageOffset(to, current, span, 393);
      expect(Math.abs(after - before)).toBeCloseTo(393);
      expect(Math.abs(before)).toBeCloseTo(progress * 393);
    }
  }
});
it("moves continuously between tab centers and selects only a release inside the bar", () => {
  expect(
    [0, 50, 75, 100, 150, 360, 450].map((x) => barPosition(x, 400, 4)),
  ).toEqual([0, 0, 0.25, 0.5, 1, 3, 3]);
  expect(barTarget(399, 0, 400, 62, 4)).toBe(3);
  expect(barTarget(100, 61, 400, 62, 2)).toBe(0);
  for (const [x, y] of [
    [-1, 12],
    [400, 22],
    [90, -1],
    [90, 62],
  ])
    expect(barTarget(x, y, 400, 62, 4)).toBeUndefined();
});
it("requires a deliberate downward pull or flick, with less travel on short sheets", () => {
  expect(shouldDismiss(50, 0, 160)).toBe(true);
  expect(shouldDismiss(50, 0, 480)).toBe(false);
  expect(shouldDismiss(110, -350, 480)).toBe(false);
  expect(shouldDismiss(110, 0, 480)).toBe(true);
  expect(shouldDismiss(23, 650, 480)).toBe(true);
  expect(shouldDismiss(5, 750, 480)).toBe(false);
});
