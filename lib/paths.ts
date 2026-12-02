// Pure path and timing math, kept free of React and the DOM so Vitest can test it.
import { MAX_WAYPOINTS, type Point, type Positions } from "./positions";

export const DUPLICATE_EPSILON = 1e-9;
export const HOLD_SECONDS = 1;
// Dense enough that arc-length lookup stays well inside the 1e-3 tolerance on a unit stage.
const SAMPLES_PER_SEGMENT = 100;

export type Path = {
  points: Point[];
  // Curve parameter and cumulative arc length at each sample, used to move at constant speed.
  params: number[];
  lengths: number[];
  length: number;
};

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function mix(a: Point, b: Point, wa: number, wb: number): Point {
  return { x: a.x * wa + b.x * wb, y: a.y * wa + b.y * wb };
}

// Equal neighbours would give zero-length knot intervals and divide by zero in Catmull-Rom.
export function dedupePoints(points: Point[]): Point[] {
  return keptIndices(points).map((i) => points[i]);
}

// Indices into `points` that survive dedupe, so a spot on the drawn path can be mapped back to the stored waypoint list.
function keptIndices(points: Point[]): number[] {
  const kept: number[] = [];
  points.forEach((point, i) => {
    const last = kept[kept.length - 1];
    if (last === undefined || distance(points[last], point) > DUPLICATE_EPSILON) kept.push(i);
  });
  return kept;
}

// Point on the curve through `points` at parameter u in [0, points.length - 1];
// segment i runs from points[i] (u = i) to points[i + 1] (u = i + 1).
export function curveAt(points: Point[], u: number): Point {
  const last = points.length - 1;
  if (last <= 0) return points[0];
  const clamped = Math.min(last, Math.max(0, u));
  const i = Math.min(last - 1, Math.floor(clamped));
  const local = clamped - i;
  const p1 = points[i];
  const p2 = points[i + 1];
  if (points.length === 2) return mix(p1, p2, 1 - local, local);

  // Phantom points mirrored across the ends give the end tangents.
  const p0 = i > 0 ? points[i - 1] : mix(p1, p2, 2, -1);
  const p3 = i + 2 <= last ? points[i + 2] : mix(p2, p1, 2, -1);

  // Centripetal knots (alpha 0.5): no cusps or self-intersections within a segment.
  const t0 = 0;
  const t1 = t0 + Math.sqrt(distance(p0, p1));
  const t2 = t1 + Math.sqrt(distance(p1, p2));
  const t3 = t2 + Math.sqrt(distance(p2, p3));
  const t = t1 + (t2 - t1) * local;

  // Barry-Goldman pyramid evaluation.
  const a1 = mix(p0, p1, (t1 - t) / (t1 - t0), (t - t0) / (t1 - t0));
  const a2 = mix(p1, p2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1));
  const a3 = mix(p2, p3, (t3 - t) / (t3 - t2), (t - t2) / (t3 - t2));
  const b1 = mix(a1, a2, (t2 - t) / (t2 - t0), (t - t0) / (t2 - t0));
  const b2 = mix(a2, a3, (t3 - t) / (t3 - t1), (t - t1) / (t3 - t1));
  return mix(b1, b2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1));
}

// Path from a dancer's spot in the previous scene, through the waypoints, to their spot in this scene.
export function buildPath(from: Point, waypoints: Point[], to: Point): Path {
  const points = dedupePoints([from, ...waypoints, to]);
  const params = [0];
  const lengths = [0];
  const steps = (points.length - 1) * SAMPLES_PER_SEGMENT;
  let previous = points[0];
  for (let step = 1; step <= steps; step++) {
    const u = step / SAMPLES_PER_SEGMENT;
    const point = curveAt(points, u);
    params.push(u);
    lengths.push(lengths[lengths.length - 1] + distance(previous, point));
    previous = point;
  }
  return { points, params, lengths, length: lengths[lengths.length - 1] };
}

// Position at time fraction t in [0, 1], moving at constant speed along the path.
export function pointAt(path: Path, t: number): Point {
  const { points, params, lengths, length } = path;
  if (points.length === 1 || t <= 0) return points[0];
  if (t >= 1) return points[points.length - 1];
  const target = t * length;
  let low = 0;
  let high = lengths.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (lengths[middle] < target) low = middle;
    else high = middle;
  }
  const span = lengths[high] - lengths[low];
  const fraction = span > 0 ? (target - lengths[low]) / span : 0;
  return curveAt(points, params[low] + (params[high] - params[low]) * fraction);
}

// The curve as a list of points, for drawing.
export function samplePath(path: Path): Point[] {
  return path.params.map((u) => curveAt(path.points, u));
}

// Closest spot on the drawn curve to `target`, with its curve parameter.
export function nearestOnPath(path: Path, target: Point): { point: Point; u: number } {
  let best = { point: path.points[0], u: 0 };
  let bestDistance = Infinity;
  for (const u of path.params) {
    const point = curveAt(path.points, u);
    const d = distance(point, target);
    if (d < bestDistance) {
      bestDistance = d;
      best = { point, u };
    }
  }
  return best;
}

// Adds a waypoint on the path nearest `target`, in path order. It sits on the curve as drawn, so the path stays close to
// where it was; adding a point still shifts the Catmull-Rom tangents a little.
// Null when the dancer does not move (no path to click) or the path already has the most waypoints.
export function insertWaypoint(
  from: Point,
  waypoints: Point[],
  to: Point,
  target: Point,
): { waypoints: Point[]; index: number } | null {
  if (waypoints.length >= MAX_WAYPOINTS) return null;
  const kept = keptIndices([from, ...waypoints, to]);
  if (kept.length < 2) return null;
  const { point, u } = nearestOnPath(buildPath(from, waypoints, to), target);
  // kept[segment] is the combined index of the point the new one follows, which equals the number of waypoints before it.
  const index = kept[Math.min(kept.length - 2, Math.floor(u))];
  return { waypoints: [...waypoints.slice(0, index), point, ...waypoints.slice(index)], index };
}

// `transitions[i]` is scene i's transition_seconds; scene 0's value is ignored.
// From scene K: hold, transition to K+1, hold, ..., ending with a hold on the last scene.
export function timelineDuration(transitions: number[], start: number): number {
  let total = HOLD_SECONDS;
  for (let i = start + 1; i < transitions.length; i++) total += transitions[i] + HOLD_SECONDS;
  return total;
}

// Scenes to interpolate between at `elapsed` seconds; from === to while holding or after the end.
export type Frame = { from: number; to: number; t: number };

export function frameAt(transitions: number[], start: number, elapsed: number): Frame {
  const lastScene = transitions.length - 1;
  let time = elapsed;
  for (let scene = start; scene < lastScene; scene++) {
    if (time < HOLD_SECONDS) return { from: scene, to: scene, t: 0 };
    time -= HOLD_SECONDS;
    const duration = transitions[scene + 1];
    if (time < duration) return { from: scene, to: scene + 1, t: time / duration };
    time -= duration;
  }
  return { from: lastScene, to: lastScene, t: 0 };
}

// Built once per scene list, not per frame: paths[i] holds each dancer's path into scene i. Scene 0 has none.
export function buildScenePaths(scenes: Positions[]): Map<string, Path>[] {
  return scenes.map((scene, i) => {
    const paths = new Map<string, Path>();
    if (i === 0) return paths;
    for (const [id, next] of Object.entries(scene)) {
      const previous = scenes[i - 1][id];
      if (previous) paths.set(id, buildPath(previous, next.waypoints, next));
    }
    return paths;
  });
}

// Where every dancer is at a timeline frame: standing in scene `to` while holding, on their path while moving.
export function spotsAt(scenes: Positions[], paths: Map<string, Path>[], frame: Frame): Map<string, Point> {
  const spots = new Map<string, Point>();
  for (const [id, position] of Object.entries(scenes[frame.to])) {
    const path = frame.from === frame.to ? undefined : paths[frame.to].get(id);
    spots.set(id, path ? pointAt(path, frame.t) : { x: position.x, y: position.y });
  }
  return spots;
}
