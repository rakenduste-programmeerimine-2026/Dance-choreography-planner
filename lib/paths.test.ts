import { describe, expect, it } from "vitest";
import type { Point, Positions } from "./positions";
import { buildPath, buildScenePaths, curveAt, dedupePoints, frameAt, HOLD_SECONDS, insertWaypoint, nearestOnPath, pointAt, samplePath, spotsAt, timelineDuration } from "./paths";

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

describe("insertWaypoint", () => {
  const from = p(0.1, 0.5);
  const to = p(0.9, 0.5);
  const peak = p(0.5, 0.1);

  it("inserts into a straight path (two points) at the clicked spot", () => {
    const result = insertWaypoint(from, [], to, p(0.5, 0.52))!;
    expect(result.index).toBe(0);
    expect(result.waypoints).toHaveLength(1);
    expect(dist(result.waypoints[0], p(0.5, 0.5))).toBeLessThan(0.01);
  });

  it("inserts in path order: a click on the first leg goes before the waypoint, on the second leg after it", () => {
    const path = buildPath(from, [peak], to);
    const first = insertWaypoint(from, [peak], to, pointAt(path, 0.15))!;
    expect(first.index).toBe(0);
    expect(first.waypoints[1]).toEqual(peak);
    const second = insertWaypoint(from, [peak], to, pointAt(path, 0.85))!;
    expect(second.index).toBe(1);
    expect(second.waypoints[0]).toEqual(peak);
  });

  it("keeps the order when earlier waypoints were dropped as duplicates", () => {
    const path = buildPath(from, [from, peak], to);
    const result = insertWaypoint(from, [from, peak], to, pointAt(path, 0.85))!;
    expect(result.index).toBe(2);
    expect(result.waypoints.slice(0, 2)).toEqual([from, peak]);
  });

  it("puts the new waypoint on the existing curve, so its shape does not change", () => {
    const path = buildPath(from, [peak], to);
    const result = insertWaypoint(from, [peak], to, pointAt(path, 0.3))!;
    expect(dist(nearestOnPath(path, result.waypoints[0]).point, result.waypoints[0])).toBeLessThan(1e-9);
  });

  it("returns null for a dancer who does not move and for a path with 20 waypoints", () => {
    expect(insertWaypoint(from, [], { ...from }, p(0.1, 0.5))).toBeNull();
    const full = Array.from({ length: 20 }, (_, i) => p(0.1 + i * 0.04, i % 2 ? 0.3 : 0.7));
    expect(insertWaypoint(from, full, to, p(0.5, 0.5))).toBeNull();
    expect(insertWaypoint(from, full.slice(0, 19), to, p(0.5, 0.5))).not.toBeNull();
  });
});

describe("samplePath", () => {
  it("starts and ends on the path's end points", () => {
    const from = p(0.1, 0.5);
    const points = samplePath(buildPath(from, [p(0.5, 0.1)], p(0.9, 0.5)));
    expect(dist(points[0], from)).toBeLessThan(1e-9);
    expect(dist(points[points.length - 1], p(0.9, 0.5))).toBeLessThan(1e-9);
  });
});

describe("playback spots", () => {
  const at = (x: number, y: number, waypoints: Point[] = []) => ({ x, y, waypoints });
  const scenes: Positions[] = [
    { a: at(0.1, 0.1), b: at(0.5, 0.5) },
    { a: at(0.9, 0.1, [p(0.5, 0.6)]), b: at(0.5, 0.5) },
    { a: at(0.9, 0.9), b: at(0.2, 0.8) },
  ];
  const transitions = [4, 2, 3];
  const paths = buildScenePaths(scenes);
  const spots = (start: number, elapsed: number) => spotsAt(scenes, paths, frameAt(transitions, start, elapsed));
  const same = (a: Point | undefined, b: Point) => expect(a && dist(a, b)).toBeLessThan(1e-9);

  it("stands in the start scene while holding", () => {
    same(spots(0, 0).get("a"), p(0.1, 0.1));
    same(spots(0, 0.9).get("b"), p(0.5, 0.5));
    same(spots(1, 0).get("a"), p(0.9, 0.1));
  });

  it("every dancer is exactly on their next spot when each transition ends", () => {
    // Transition into scene 1 ends at 1 + 2 = 3 s; into scene 2 at 3 + 1 + 3 = 7 s.
    for (const [elapsed, scene] of [[3, 1], [7, 2]] as const) {
      for (const [id, position] of Object.entries(scenes[scene])) same(spots(0, elapsed).get(id), p(position.x, position.y));
    }
    for (const [id, position] of Object.entries(scenes[2])) {
      same(spots(0, timelineDuration(transitions, 0)).get(id), p(position.x, position.y));
      same(spots(0, 1000).get(id), p(position.x, position.y));
    }
  });

  it("moves along the path in between, and a dancer who does not move stays put", () => {
    // Halfway through the transition into scene 1: 1 s hold + 1 s of 2 s.
    const middle = spots(0, 2);
    expect(dist(middle.get("a")!, p(0.1, 0.1))).toBeGreaterThan(0.1);
    expect(dist(middle.get("a")!, p(0.9, 0.1))).toBeGreaterThan(0.1);
    same(middle.get("b"), p(0.5, 0.5));
  });
});
