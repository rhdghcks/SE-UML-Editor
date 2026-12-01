import type { NodeLayout } from './types';
import type { BendPoint } from './manual-routes';
import { estimateTextWidth } from './canvas-text';

/** Strict interior intersection: touching a border is allowed. */
export function crossesBox(a: BendPoint, b: BendPoint, box: NodeLayout): boolean {
  let low = 0, high = 1;
  for (const [origin, delta, min, max] of [
    [a.x, b.x - a.x, box.x + 0.01, box.x + box.width - 0.01],
    [a.y, b.y - a.y, box.y + 0.01, box.y + box.height - 0.01],
  ]) {
    if (delta === 0) {
      if (origin <= min || origin >= max) return false;
    } else {
      const t1 = (min - origin) / delta, t2 = (max - origin) / delta;
      low = Math.max(low, Math.min(t1, t2));
      high = Math.min(high, Math.max(t1, t2));
      if (low >= high) return false;
    }
  }
  return low < high;
}

/** Labels sit above the longest segment, preferably a horizontal corridor. */
export function automaticLabelPosition(points: BendPoint[]): BendPoint {
  let best = -Infinity, position = points[0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const score = Math.hypot(b.x - a.x, b.y - a.y) + (a.y === b.y ? 10000 : 0);
    if (score > best) { best = score; position = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  }
  return position;
}

/** Automatic geometry is derived from boxes; it is never stored as manual bends. */
export function automaticRoute(start: BendPoint, end: BendPoint, from: NodeLayout, to: NodeLayout,
  others: NodeLayout[], label: string): BendPoint[] {
  const obstacles = [from, to, ...others.map(box => ({ ...box,
    x: box.x - 20, y: box.y - 20, width: box.width + 40, height: box.height + 40 }))];
  const clear = (points: BendPoint[]) => points.slice(1).every((p, i) =>
    obstacles.every(box => !crossesBox(points[i], p, box)));
  const direct = [start, end];
  if (clear(direct)) return direct;
  const exit = (p: BendPoint, box: NodeLayout): BendPoint => {
    if (Math.abs(p.x - box.x) < 0.1) return { x: p.x - 24, y: p.y };
    if (Math.abs(p.x - box.x - box.width) < 0.1) return { x: p.x + 24, y: p.y };
    return { x: p.x, y: p.y + (Math.abs(p.y - box.y) < 0.1 ? -24 : 24) };
  };
  const a = exit(start, from), b = exit(end, to);
  const xs = new Set([a.x, b.x, ...obstacles.flatMap(box => [Math.max(0, box.x - 24), box.x + box.width + 24])]);
  const ys = new Set([a.y, b.y, ...obstacles.flatMap(box => [Math.max(0, box.y - 24), box.y + box.height + 24])]);
  const candidates = [
    ...[...xs].map(x => [start, a, { x, y: a.y }, { x, y: b.y }, b, end]),
    ...[...ys].map(y => [start, a, { x: a.x, y }, { x: b.x, y }, b, end]),
  ];
  let best = Infinity, result = direct;
  for (const candidate of candidates) {
    const points: BendPoint[] = [];
    for (const p of candidate) {
      const last = points[points.length - 1], prior = points[points.length - 2];
      if (last && last.x === p.x && last.y === p.y) continue;
      if (prior && ((prior.x === last.x && last.x === p.x) || (prior.y === last.y && last.y === p.y))) points.pop();
      points.push(p);
    }
    if (!clear(points)) continue;
    const position = automaticLabelPosition(points);
    const labelBox = { ...from, x: position.x - estimateTextWidth(label) / 2 - 8,
      y: position.y - 44, width: estimateTextWidth(label) + 16, height: 40 };
    const labelOverlaps = label && others.some(box => labelBox.x < box.x + box.width &&
      labelBox.x + labelBox.width > box.x && labelBox.y < box.y + box.height && labelBox.y + labelBox.height > box.y);
    const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
    const score = length + points.length * 24 + (labelOverlaps ? 10000 : 0);
    if (score < best) { best = score; result = points; }
  }
  // Overlapping endpoint boxes may leave no corridor. Keep the existing line in that case.
  return result;
}
