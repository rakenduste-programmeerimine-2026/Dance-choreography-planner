// Pure so Vitest can test it. The database only checks that positions is a JSON object,
// so these guards keep the contents valid.
import { isUuid } from "./choreography-input";

export type Point = { x: number; y: number };
export type Position = Point & { waypoints: Point[] };
export type Positions = Record<string, Position>;

export const MAX_WAYPOINTS = 20;

export function isUnit(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isPoint(value: unknown): value is Point {
  return typeof value === "object" && value !== null && !Array.isArray(value) &&
    "x" in value && "y" in value && isUnit(value.x) && isUnit(value.y);
}

function isPosition(value: unknown): value is Position {
  return isPoint(value) && "waypoints" in value && Array.isArray(value.waypoints) &&
    value.waypoints.length <= MAX_WAYPOINTS && value.waypoints.every(isPoint);
}

export function isPositions(value: unknown): value is Positions {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.entries(value).every(([id, position]) => isUuid(id) && isPosition(position));
}

// Moving a dancer keeps their waypoints. Null when the dancer is not in the scene.
export function movePosition(positions: Positions, dancerId: string, point: Point): Positions | null {
  const current = positions[dancerId];
  if (!current || !isPoint(point)) return null;
  return { ...positions, [dancerId]: { ...current, x: point.x, y: point.y } };
}

// A new scene starts from the last scene's spots; its paths start empty because the previous scene is new.
export function clearWaypoints(positions: Positions): Positions {
  return Object.fromEntries(Object.entries(positions).map(([id, p]) => [id, { x: p.x, y: p.y, waypoints: [] }]));
}

export function isWaypointList(value: unknown): value is Point[] {
  return Array.isArray(value) && value.length <= MAX_WAYPOINTS && value.every(isPoint);
}

// Replaces one dancer's waypoints and keeps their spot. Null when the dancer is not in the scene.
export function setWaypoints(positions: Positions, dancerId: string, waypoints: Point[]): Positions | null {
  const current = positions[dancerId];
  if (!current || !isWaypointList(waypoints)) return null;
  return { ...positions, [dancerId]: { ...current, waypoints } };
}

export function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}
