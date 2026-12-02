"use client";

import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import type { Dancer } from "@/lib/dancers";
import { buildPath, insertWaypoint, samplePath } from "@/lib/paths";
import { clampUnit, MAX_WAYPOINTS, movePosition, setWaypoints, type Point, type Positions } from "@/lib/positions";
import { moveDancer, saveWaypoints, type SaveResult } from "./actions";
import { SaveStatus, type SaveState } from "./save-status";

type Props = {
  sceneId: string;
  widthM: number;
  depthM: number;
  dancers: Dancer[];
  positions: Positions;
  // Where each dancer stood in the previous scene; null for the first scene, which has no paths.
  previousPositions: Positions | null;
};

// The drawing is in fixed units, so dot size and text stay the same on any stage size; only the aspect ratio follows the stage.
const STAGE_W = 1000;
const MARGIN = { left: 36, top: 24, right: 12, bottom: 44 };
const DOT_R = 18;
const WAYPOINT_R = 8;
// Finger jitter on a tap is a few pixels; below this the gesture is a selection, not a move.
const DRAG_THRESHOLD_PX = 4;

// offset (dx, dy): where inside the dot it was grabbed, so a grab off-centre does not make it jump.
// moved: false until the pointer travels past a small threshold, so a tap only selects.
type Grab = { pointerId: number; x: number; y: number; dx: number; dy: number; startX: number; startY: number; moved: boolean };
type DotDrag = Grab & { id: string };
type WaypointDrag = Grab & { id: string; index: number };

export function StageEditor({ sceneId, widthM, depthM, dancers, positions, previousPositions: previous }: Props) {
  // Shows an edit at once; falls back to the server's positions when the save ends, so a failed save shows what is stored.
  const [shown, setShown] = useOptimistic(positions);
  const [, startTransition] = useTransition();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const lastFailed = useRef<(() => void) | null>(null);
  const [dotDrag, setDotDrag] = useState<DotDrag | null>(null);
  const [waypointDrag, setWaypointDrag] = useState<WaypointDrag | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedWaypoint, setSelectedWaypoint] = useState<{ id: string; index: number } | null>(null);
  // The dancer whose click was refused for being at the waypoint limit; the note shows only while that dancer is selected and still full.
  const [limitHit, setLimitHit] = useState<string | null>(null);
  // Not saved: it is a view option, and playback has its own default.
  const [grid, setGrid] = useState(true);
  const svgRef = useRef<SVGSVGElement>(null);

  const stageH = (STAGE_W * depthM) / widthM;
  const perMeter = STAGE_W / widthM;
  const labelStep = widthM <= 20 ? 1 : 5;
  const locked = state !== "saved";

  function save(next: Positions, send: () => Promise<SaveResult>) {
    // Set outside the transition, which would otherwise hold it back until the save ends.
    setState("saving");
    setError(null);
    startTransition(async () => {
      setShown(next);
      // A network failure or a redirected request throws; without this it would reach the error boundary.
      const result = await send().catch((): SaveResult => ({ ok: false, error: "Salvestamine ebaõnnestus" }));
      if (result.ok) {
        lastFailed.current = null;
        setState("saved");
      } else {
        lastFailed.current = () => save(next, send);
        setState("failed");
        setError(result.error);
      }
    });
  }

  function commitWaypoints(id: string, waypoints: Point[]) {
    const next = setWaypoints(shown, id, waypoints);
    if (next) save(next, () => saveWaypoints(sceneId, id, waypoints));
  }

  // Pointer position as a fraction of the stage, clamped so a dot cannot leave it.
  function toFraction(clientX: number, clientY: number) {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: clampUnit((p.x - MARGIN.left) / STAGE_W), y: clampUnit((p.y - MARGIN.top) / stageH) };
  }

  function startGrab(e: React.PointerEvent, at: Point): Grab {
    const f = toFraction(e.clientX, e.clientY);
    return {
      pointerId: e.pointerId, x: at.x, y: at.y,
      dx: f ? at.x - f.x : 0, dy: f ? at.y - f.y : 0,
      startX: e.clientX, startY: e.clientY, moved: false,
    };
  }

  function moveGrab<T extends Grab>(grab: T, e: React.PointerEvent): T | null {
    if (grab.pointerId !== e.pointerId) return null;
    if (!grab.moved && Math.hypot(e.clientX - grab.startX, e.clientY - grab.startY) < DRAG_THRESHOLD_PX) return null;
    const f = toFraction(e.clientX, e.clientY);
    return f ? { ...grab, x: clampUnit(f.x + grab.dx), y: clampUnit(f.y + grab.dy), moved: true } : null;
  }

  function endDotDrag(e: React.PointerEvent<SVGGElement>, id: string, commit: boolean) {
    // Another finger's pointer ending must not cancel this drag.
    if (!dotDrag || dotDrag.id !== id || dotDrag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const final = dotDrag;
    setDotDrag(null);
    if (!commit || !final.moved) return;
    const current = shown[id];
    if (current.x === final.x && current.y === final.y) return;
    const next = movePosition(shown, id, final);
    if (next) save(next, () => moveDancer(sceneId, id, final.x, final.y));
  }

  function endWaypointDrag(e: React.PointerEvent<SVGGElement>, id: string, index: number, commit: boolean) {
    if (!waypointDrag || waypointDrag.id !== id || waypointDrag.index !== index || waypointDrag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const final = waypointDrag;
    setWaypointDrag(null);
    if (!commit || !final.moved) return;
    commitWaypoints(id, shown[id].waypoints.map((w, i) => (i === index ? { x: final.x, y: final.y } : w)));
  }

  // A click on a path adds a waypoint at that spot, in path order.
  function addWaypoint(dancer: Dancer, e: React.MouseEvent) {
    const from = previous?.[dancer.id];
    const current = shown[dancer.id];
    const f = toFraction(e.clientX, e.clientY);
    if (!from || !current || !f || locked) return;
    const result = insertWaypoint(from, current.waypoints, current, f);
    if (!result) {
      if (current.waypoints.length >= MAX_WAYPOINTS) setLimitHit(dancer.id);
      return;
    }
    setSelected(dancer.id);
    setSelectedWaypoint({ id: dancer.id, index: result.index });
    commitWaypoints(dancer.id, result.waypoints);
  }

  const selectedPoint = selectedWaypoint ? shown[selectedWaypoint.id]?.waypoints[selectedWaypoint.index] : undefined;

  function removeSelectedWaypoint() {
    if (!selectedWaypoint || !selectedPoint || locked) return;
    commitWaypoints(selectedWaypoint.id, shown[selectedWaypoint.id].waypoints.filter((_, i) => i !== selectedWaypoint.index));
    setSelectedWaypoint(null);
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Delete inside a text field edits the text, not the path.
      if (e.key !== "Delete" || (e.target instanceof Element && e.target.closest("input, textarea, select"))) return;
      removeSelectedWaypoint();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const spot = (id: string): Point | undefined => (dotDrag?.id === id ? dotDrag : shown[id]);
  const waypointsOf = (id: string): Point[] => {
    const list = shown[id]?.waypoints ?? [];
    return waypointDrag?.id === id ? list.map((w, i) => (i === waypointDrag.index ? waypointDrag : w)) : list;
  };

  // Paths of dancers who are not being dragged only change when the saved positions do.
  const restingPaths = useMemo(
    () => (previous ? new Map(dancers.map((d) => [d.id, pathData(previous[d.id], shown[d.id]?.waypoints ?? [], shown[d.id], stageH)])) : null),
    [dancers, previous, shown, stageH],
  );

  const xs = Array.from({ length: Math.floor(widthM) + 1 }, (_, i) => i);
  const ys = Array.from({ length: Math.floor(depthM) + 1 }, (_, i) => i);
  const selectedDancer = dancers.find((d) => d.id === selected);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="stage-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="stage-heading" className="text-xl font-medium">Lava</h2>
        <div className="flex flex-wrap items-center gap-4">
          {previous && (
            <button
              type="button"
              disabled={!selectedPoint || locked}
              onClick={removeSelectedWaypoint}
              className="rounded-full border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100 disabled:opacity-50"
            >
              Kustuta punkt
            </button>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />
            Ruudustik
          </label>
          <SaveStatus state={state} error={error} onRetry={() => lastFailed.current?.()} />
        </div>
      </div>
      {limitHit && limitHit === selected && (shown[limitHit]?.waypoints.length ?? 0) >= MAX_WAYPOINTS && (
        <p className="text-sm text-slate-600">Teel võib olla kuni {MAX_WAYPOINTS} punkti</p>
      )}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${MARGIN.left + STAGE_W + MARGIN.right} ${MARGIN.top + stageH + MARGIN.bottom}`}
        role="img"
        aria-label="Lava ülalt vaadatuna"
        className="w-full select-none"
        onPointerDown={() => {
          setSelected(null);
          setSelectedWaypoint(null);
        }}
      >
        <rect x={MARGIN.left} y={MARGIN.top} width={STAGE_W} height={stageH} className="fill-slate-50 stroke-slate-400" />
        {grid && (
          <g data-testid="grid" className="stroke-slate-300">
            {xs.map((m) => (
              <line key={`v${m}`} x1={MARGIN.left + m * perMeter} x2={MARGIN.left + m * perMeter} y1={MARGIN.top} y2={MARGIN.top + stageH} />
            ))}
            {ys.map((m) => (
              <line key={`h${m}`} x1={MARGIN.left} x2={MARGIN.left + STAGE_W} y1={MARGIN.top + m * perMeter} y2={MARGIN.top + m * perMeter} />
            ))}
          </g>
        )}
        <g className="fill-slate-600 text-[11px]" textAnchor="middle">
          {xs.filter((m) => m % labelStep === 0).map((m) => (
            <text key={`x${m}`} x={MARGIN.left + m * perMeter} y={MARGIN.top - 8}>{m}</text>
          ))}
          {ys.filter((m) => m % labelStep === 0).map((m) => (
            <text key={`y${m}`} x={MARGIN.left - 8} y={MARGIN.top + m * perMeter + 4} textAnchor="end">{m}</text>
          ))}
          <text x={MARGIN.left + STAGE_W / 2} y={MARGIN.top + stageH + 30} className="text-sm font-medium">Publik</text>
        </g>
        {previous && dancers.map((d) => {
          const dragging = dotDrag?.id === d.id || waypointDrag?.id === d.id;
          const data = dragging ? pathData(previous[d.id], waypointsOf(d.id), spot(d.id), stageH) : restingPaths?.get(d.id);
          if (!data) return null;
          return (
            <g key={`path-${d.id}`}>
              <path d={data} fill="none" strokeWidth={3} strokeLinecap="round" opacity={0.55} pointerEvents="none" className={d.gender === "mees" ? "stroke-mees" : "stroke-naine"} />
              {/* A wider invisible stroke gives fingers a target to tap. */}
              <path
                d={data}
                data-testid={`path-${d.label}`}
                fill="none"
                stroke="transparent"
                strokeWidth={22}
                pointerEvents="stroke"
                style={{ cursor: locked ? "default" : "copy" }}
                // A tap on a path must not deselect the dancer whose handles are showing.
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => addWaypoint(d, e)}
              />
            </g>
          );
        })}
        {dancers.map((d) => {
          const p = spot(d.id);
          if (!p) return null;
          const cx = MARGIN.left + p.x * STAGE_W;
          const cy = MARGIN.top + p.y * stageH;
          return (
            <g
              key={d.id}
              data-testid={`dancer-${d.label}`}
              // Stops the browser from scrolling or zooming when a finger drags a dot.
              style={{ touchAction: "none", cursor: locked ? "default" : "grab" }}
              onPointerDown={(e) => {
                e.stopPropagation();
                // A second finger on another dot is ignored while a drag is active.
                if (dotDrag || waypointDrag) return;
                setSelected(d.id);
                setSelectedWaypoint(null);
                if (locked) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setDotDrag({ id: d.id, ...startGrab(e, p) });
              }}
              onPointerMove={(e) => {
                if (dotDrag?.id !== d.id) return;
                const grab = moveGrab(dotDrag, e);
                if (grab) setDotDrag(grab);
              }}
              onPointerUp={(e) => endDotDrag(e, d.id, true)}
              onPointerCancel={(e) => endDotDrag(e, d.id, false)}
            >
              <circle cx={cx} cy={cy} r={DOT_R} className={d.gender === "mees" ? "fill-mees" : "fill-naine"} />
              {selected === d.id && !selectedWaypoint && <circle cx={cx} cy={cy} r={DOT_R + 4} fill="none" strokeWidth={3} className="stroke-slate-900" />}
              <text
                x={cx}
                y={cy + 5}
                textAnchor="middle"
                fontSize={14}
                fontWeight={600}
                fill="white"
                stroke="#0f172a"
                strokeWidth={0.8}
                paintOrder="stroke"
                pointerEvents="none"
              >
                {d.label}
              </text>
            </g>
          );
        })}
        {/* Handles only for the selected dancer, so the stage stays readable. */}
        {previous && selectedDancer && waypointsOf(selectedDancer.id).map((w, i) => {
          const cx = MARGIN.left + w.x * STAGE_W;
          const cy = MARGIN.top + w.y * stageH;
          const isSelected = selectedWaypoint?.id === selectedDancer.id && selectedWaypoint.index === i;
          return (
            <g
              key={`waypoint-${selectedDancer.id}-${i}`}
              data-testid={`waypoint-${i}`}
              style={{ touchAction: "none", cursor: locked ? "default" : "grab" }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (dotDrag || waypointDrag) return;
                setSelectedWaypoint({ id: selectedDancer.id, index: i });
                if (locked) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setWaypointDrag({ id: selectedDancer.id, index: i, ...startGrab(e, w) });
              }}
              onPointerMove={(e) => {
                if (waypointDrag?.id !== selectedDancer.id || waypointDrag.index !== i) return;
                const grab = moveGrab(waypointDrag, e);
                if (grab) setWaypointDrag(grab);
              }}
              onPointerUp={(e) => endWaypointDrag(e, selectedDancer.id, i, true)}
              onPointerCancel={(e) => endWaypointDrag(e, selectedDancer.id, i, false)}
            >
              {/* Larger invisible circle: the visible handle is too small for a finger. */}
              <circle cx={cx} cy={cy} r={WAYPOINT_R * 2} fill="transparent" />
              <circle cx={cx} cy={cy} r={WAYPOINT_R} strokeWidth={2} className={`stroke-white ${selectedDancer.gender === "mees" ? "fill-mees" : "fill-naine"}`} />
              {isSelected && <circle cx={cx} cy={cy} r={WAYPOINT_R + 4} fill="none" strokeWidth={3} className="stroke-slate-900" />}
            </g>
          );
        })}
      </svg>
    </section>
  );
}

// SVG path data for a dancer's route, or null when they do not move (nothing to draw or tap).
function pathData(from: Point | undefined, waypoints: Point[], to: Point | undefined, stageH: number): string | null {
  if (!from || !to) return null;
  const path = buildPath(from, waypoints, to);
  if (path.points.length < 2) return null;
  return samplePath(path)
    .map((p, i) => `${i === 0 ? "M" : "L"}${MARGIN.left + p.x * STAGE_W} ${MARGIN.top + p.y * stageH}`)
    .join(" ");
}
