import { describe, expect, it } from "vitest";
import { clampUnit, clearWaypoints, isPositions, isWaypointList, movePosition, setWaypoints, type Positions } from "./positions";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (x: number, y: number, waypoints: { x: number; y: number }[] = []) => ({ x, y, waypoints });

describe("isPositions", () => {
  it("accepts an empty object and valid positions", () => {
    expect(isPositions({})).toBe(true);
    expect(isPositions({ [id(1)]: at(0, 1, [{ x: 0.5, y: 0.5 }]) })).toBe(true);
  });

  it("rejects malformed positions", () => {
    for (const bad of [
      null,
      [],
      "x",
      { "not-a-uuid": at(0.5, 0.5) },
      { [id(1)]: at(1.1, 0.5) },
      { [id(1)]: at(-0.1, 0.5) },
      { [id(1)]: at(NaN, 0.5) },
      { [id(1)]: { x: 0.5, y: 0.5 } },
      { [id(1)]: { x: "0.5", y: 0.5, waypoints: [] } },
      { [id(1)]: at(0.5, 0.5, [{ x: 2, y: 0 }]) },
    ]) {
      expect(isPositions(bad)).toBe(false);
    }
  });

  it("allows 20 waypoints but not 21", () => {
    const wp = (n: number) => Array.from({ length: n }, () => ({ x: 0.5, y: 0.5 }));
    expect(isPositions({ [id(1)]: at(0.5, 0.5, wp(20)) })).toBe(true);
    expect(isPositions({ [id(1)]: at(0.5, 0.5, wp(21)) })).toBe(false);
  });
});

describe("movePosition", () => {
  const start: Positions = { [id(1)]: at(0.1, 0.1, [{ x: 0.3, y: 0.3 }]), [id(2)]: at(0.9, 0.9) };

  it("moves one dancer, keeps their waypoints and leaves the others alone", () => {
    const moved = movePosition(start, id(1), { x: 0.6, y: 0.7 });
    expect(moved?.[id(1)]).toEqual(at(0.6, 0.7, [{ x: 0.3, y: 0.3 }]));
    expect(moved?.[id(2)]).toEqual(start[id(2)]);
  });

  it("returns null for an unknown dancer or an out-of-range point", () => {
    expect(movePosition(start, id(3), { x: 0.5, y: 0.5 })).toBeNull();
    expect(movePosition(start, id(1), { x: 1.5, y: 0.5 })).toBeNull();
  });
});

describe("clampUnit", () => {
  it("keeps values inside 0–1", () => {
    expect(clampUnit(-0.2)).toBe(0);
    expect(clampUnit(1.7)).toBe(1);
    expect(clampUnit(0.4)).toBe(0.4);
  });
});

describe("clearWaypoints", () => {
  it("keeps every dancer's spot and empties their waypoints", () => {
    const start: Positions = { [id(1)]: at(0.1, 0.2, [{ x: 0.3, y: 0.3 }]), [id(2)]: at(0.9, 0.9) };
    expect(clearWaypoints(start)).toEqual({ [id(1)]: at(0.1, 0.2), [id(2)]: at(0.9, 0.9) });
  });
});

describe("setWaypoints", () => {
  const start: Positions = { [id(1)]: at(0.1, 0.1, [{ x: 0.3, y: 0.3 }]), [id(2)]: at(0.9, 0.9) };

  it("replaces one dancer's waypoints and keeps their spot and the others", () => {
    const next = setWaypoints(start, id(1), [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.4 }]);
    expect(next?.[id(1)]).toEqual(at(0.1, 0.1, [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.4 }]));
    expect(next?.[id(2)]).toEqual(start[id(2)]);
    expect(setWaypoints(start, id(1), [])?.[id(1)].waypoints).toEqual([]);
  });

  it("returns null for an unknown dancer, an out-of-range point or more than 20 waypoints", () => {
    expect(setWaypoints(start, id(3), [])).toBeNull();
    expect(setWaypoints(start, id(1), [{ x: 1.2, y: 0.5 }])).toBeNull();
    expect(setWaypoints(start, id(1), Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 })))).toBeNull();
  });
});

describe("isWaypointList", () => {
  it("accepts up to 20 valid points and rejects anything else", () => {
    expect(isWaypointList([])).toBe(true);
    expect(isWaypointList(Array.from({ length: 20 }, () => ({ x: 0, y: 1 })))).toBe(true);
    for (const bad of [null, {}, [{ x: 0.5 }], [{ x: "0.5", y: 0.5 }], [{ x: NaN, y: 0 }]]) {
      expect(isWaypointList(bad)).toBe(false);
    }
  });
});
