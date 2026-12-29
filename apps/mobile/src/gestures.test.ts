import { expect, it } from "vitest";
import { adjacent, barTarget, horizontalIntent } from "./gestures";
const point = (pageX: number, pageY = 30) => ({ pageX, pageY });
const views = ["lists", "wishes", "people"];
it("moves just one category and respects the back edge and ends", () => {
  expect(adjacent(views, "lists", point(200), point(32))).toBe("wishes");
  expect(adjacent(views, "people", point(90), point(270))).toBe("wishes");
  expect(adjacent(views, "people", point(160), point(40))).toBeUndefined();
  expect(adjacent(views, "wishes", point(16), point(260))).toBeUndefined();
  expect(adjacent(views, undefined, point(100), point(20))).toBeUndefined();
});
it("leaves scroll, diagonal movement, taps and holds alone", () => {
  expect(horizontalIntent(point(88), point(85))).toBe("pending");
  expect(horizontalIntent(point(88), point(70, 80))).toBe("cancel");
  expect(adjacent(views, "wishes", point(80), point(190, 124))).toBeUndefined();
  expect(adjacent(views, "wishes", point(80), point(114))).toBeUndefined();
});
it("selects only the final destination inside the bar in safe area coordinates", () => {
  const bounds = { x: 22, y: 10, width: 400, height: 62 };
  expect(barTarget(point(392), bounds, 4)).toBe(3);
  expect(barTarget(point(122), bounds, 2)).toBe(0);
  for (const end of [point(21), point(422), point(90, 9), point(90, 73)])
    expect(barTarget(end, bounds, 4)).toBeUndefined();
});
