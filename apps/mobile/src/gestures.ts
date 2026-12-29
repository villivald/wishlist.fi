export type Point = { pageX: number; pageY: number };
export function horizontalIntent(start: Point, end: Point) {
  const x = Math.abs(end.pageX - start.pageX),
    y = Math.abs(end.pageY - start.pageY);
  if (x < 12 && y < 10) return "pending";
  return x >= 12 && x > 1.6 * y ? "horizontal" : "cancel";
}
export function adjacent<T>(
  items: readonly T[],
  selected: T | undefined,
  start: Point,
  end: Point,
) {
  if (
    selected === undefined ||
    start.pageX < 28 ||
    horizontalIntent(start, end) !== "horizontal"
  )
    return;
  const distance = start.pageX - end.pageX;
  const current = items.indexOf(selected);
  if (current < 0 || Math.abs(distance) < 44) return;
  return items[current + Math.sign(distance)];
}
export function barTarget(
  point: Point,
  bounds: { x: number; y: number; width: number; height: number },
  count: number,
) {
  const x = point.pageX - bounds.x,
    y = point.pageY - bounds.y;
  if (x < 0 || x >= bounds.width || y < 0 || y >= bounds.height) return;
  return Math.floor((x * count) / bounds.width);
}
