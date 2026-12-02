import { describe, expect, it } from "vitest";
import type { Point } from "./positions";
import { buildPath, curveAt, dedupePoints, frameAt, HOLD_SECONDS, pointAt, timelineDuration } from "./paths";

const p = (x: number, y: number): Point => ({ x, y });
const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

// Independent reference length: a very fine polyline over the curve parameter.
function curveLength(points: Point[]): number {
  const steps = (points.length - 1) * 20000;
  let total = 0;
  let previous = points[0];
  for (let i = 1; i <= steps; i++) {
    const point = curveAt(points, (i / steps) * (points.length - 1));
    total += dist(previous, point);
    previous = point;
  }
  return total;
}

// Distance actually travelled by pointAt between time 0 and t.
function travelled(path: ReturnType<typeof buildPath>, t: number): number {
  const steps = 4000;
  let total = 0;
  let previous = pointAt(path, 0);
  for (let i = 1; i <= steps; i++) {
    const point = pointAt(path, (i / steps) * t);
    total += dist(previous, point);
    previous = point;
  }
  return total;
}

const curves: [string, Point, Point[], Point][] = [
  ["straight line", p(0.1, 0.2), [], p(0.9, 0.7)],
  ["one waypoint", p(0.1, 0.9), [p(0.5, 0.1)], p(0.9, 0.9)],
  ["uneven waypoints", p(0.05, 0.5), [p(0.1, 0.52), p(0.6, 0.1), p(0.95, 0.95)], p(0.5, 0.5)],
  ["loop back to the start", p(0.3, 0.3), [p(0.7, 0.3), p(0.7, 0.7)], p(0.3, 0.3)],
];

describe("dedupePoints", () => {
  it("drops points within 1e-9 of the point before them", () => {
    expect(dedupePoints([p(0.5, 0.5), p(0.5, 0.5 + 5e-10), p(0.6, 0.5), p(0.6, 0.5)])).toEqual([
      p(0.5, 0.5),
      p(0.6, 0.5),
    ]);
  });

  it("keeps a point equal to an earlier but not adjacent one", () => {
    expect(dedupePoints([p(0, 0), p(1, 0), p(0, 0)])).toHaveLength(3);
  });
});

describe("buildPath and pointAt", () => {
  it.each(curves)("%s: endpoints within 1e-9", (_, from, waypoints, to) => {
    const path = buildPath(from, waypoints, to);
    expect(dist(pointAt(path, 0), from)).toBeLessThan(1e-9);
    expect(dist(pointAt(path, 1), to)).toBeLessThan(1e-9);
  });

  it.each(curves)("%s: distance travelled within 1e-3 of t × length", (_, from, waypoints, to) => {
    const path = buildPath(from, waypoints, to);
    const length = curveLength(path.points);
    for (const t of [0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      expect(Math.abs(travelled(path, t) - t * length)).toBeLessThan(1e-3);
    }
  });

  it.each(curves)("%s: passes through every waypoint", (_, from, waypoints, to) => {
    const path = buildPath(from, waypoints, to);
    waypoints.forEach((waypoint, i) => expect(dist(curveAt(path.points, i + 1), waypoint)).toBeLessThan(1e-9));
  });

  it("two points give a straight line", () => {
    const path = buildPath(p(0.1, 0.2), [], p(0.9, 0.6));
    for (const t of [0.2, 0.5, 0.8]) {
      expect(dist(pointAt(path, t), p(0.1 + 0.8 * t, 0.2 + 0.4 * t))).toBeLessThan(1e-9);
    }
  });

  it("a dancer who does not move stays put", () => {
    const spot = p(0.4, 0.6);
    const path = buildPath(spot, [], { ...spot });
    expect(path.points).toHaveLength(1);
    expect(path.length).toBe(0);
    for (const t of [0, 0.3, 1]) expect(pointAt(path, t)).toEqual(spot);
  });

  it("waypoints on the endpoints or on each other are dropped", () => {
    const from = p(0.2, 0.2);
    const to = p(0.8, 0.2);
    const stay = buildPath(from, [from, p(0.2, 0.2 + 1e-10)], { ...from });
    expect(stay.points).toHaveLength(1);
    const line = buildPath(from, [from, to, to], to);
    expect(line.points).toEqual([from, to]);
    expect(dist(pointAt(line, 0.5), p(0.5, 0.2))).toBeLessThan(1e-9);
  });
});

describe("timeline", () => {
  const transitions = [4, 2, 3];

  it("holds at the start scene, plays each transition, and ends on the last scene", () => {
    expect(timelineDuration(transitions, 0)).toBe(3 * HOLD_SECONDS + 2 + 3);
    expect(frameAt(transitions, 0, 0)).toEqual({ from: 0, to: 0, t: 0 });
    expect(frameAt(transitions, 0, 0.5)).toEqual({ from: 0, to: 0, t: 0 });
    expect(frameAt(transitions, 0, 1)).toEqual({ from: 0, to: 1, t: 0 });
    expect(frameAt(transitions, 0, 2)).toEqual({ from: 0, to: 1, t: 0.5 });
    expect(frameAt(transitions, 0, 3.5)).toEqual({ from: 1, to: 1, t: 0 });
    expect(frameAt(transitions, 0, 4 + 1.5)).toEqual({ from: 1, to: 2, t: 0.5 });
    expect(frameAt(transitions, 0, 7.5)).toEqual({ from: 2, to: 2, t: 0 });
    expect(frameAt(transitions, 0, 100)).toEqual({ from: 2, to: 2, t: 0 });
  });

  it("starts from a later scene and ignores the first scene's duration", () => {
    expect(timelineDuration(transitions, 1)).toBe(2 * HOLD_SECONDS + 3);
    expect(frameAt(transitions, 1, 0)).toEqual({ from: 1, to: 1, t: 0 });
    expect(frameAt(transitions, 1, 2.5)).toEqual({ from: 1, to: 2, t: 0.5 });
    expect(timelineDuration([4], 0)).toBe(HOLD_SECONDS);
    expect(frameAt([4], 0, 10)).toEqual({ from: 0, to: 0, t: 0 });
  });
});
