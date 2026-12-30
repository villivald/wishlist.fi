// Distances are in points, velocities in points per second.
export function pageStep(distance: number, velocity: number, width: number) {
  "worklet";
  // A deliberate reversal before lifting cancels the turn.
  if (distance * velocity < 0 && Math.abs(velocity) > 320) return 0;
  if (Math.abs(distance) < 18) return 0;
  if (
    Math.abs(distance) < Math.min(60, width * 0.15) &&
    Math.abs(velocity) < 430
  )
    return 0;
  return -Math.sign(distance);
}

export function pageDrag(
  distance: number,
  width: number,
  index: number,
  count: number,
) {
  "worklet";
  const direction = -Math.sign(distance);
  const atEdge = index + direction < 0 || index + direction >= count;
  // Inside the strip, one point of finger travel moves the whole strip
  // one point, regardless of how quickly the next response arrives.
  if (!atEdge) return Math.max(-width, Math.min(width, distance));
  const limit = width * 0.065;
  return -direction * limit * (1 - Math.exp(-Math.abs(distance) / limit));
}

// A tap can skip a category. The two visible pages still meet at one seam.
export function pageOffset(
  page: number,
  position: number,
  span: number,
  width: number,
) {
  "worklet";
  return ((page - position) / span) * width;
}

export function barPosition(x: number, width: number, count: number) {
  "worklet";
  return Math.max(0, Math.min(count - 1, (x * count) / width - 0.5));
}

export function barTarget(
  x: number,
  y: number,
  width: number,
  height: number,
  count: number,
) {
  "worklet";
  if (x < 0 || x >= width || y < 0 || y >= height) return;
  return Math.floor((x * count) / width);
}

export function shouldDismiss(
  distance: number,
  velocity: number,
  height: number,
) {
  "worklet";
  return (
    velocity > -250 &&
    (distance >= Math.min(104, height * 0.3) ||
      (distance >= 18 && velocity > 540))
  );
}
