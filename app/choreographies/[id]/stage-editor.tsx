"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import type { Dancer } from "@/lib/dancers";
import { clampUnit, movePosition, type Positions } from "@/lib/positions";
import { moveDancer, type SaveResult } from "./actions";
import { SaveStatus, type SaveState } from "./save-status";

type Props = { sceneId: string; widthM: number; depthM: number; dancers: Dancer[]; positions: Positions };

// The drawing is in fixed units, so dot size and text stay the same on any stage size; only the aspect ratio follows the stage.
const STAGE_W = 1000;
const MARGIN = { left: 36, top: 24, right: 12, bottom: 44 };
const DOT_R = 18;
// Finger jitter on a tap is a few pixels; below this the gesture is a selection, not a move.
const DRAG_THRESHOLD_PX = 4;

export function StageEditor({ sceneId, widthM, depthM, dancers, positions }: Props) {
  // Shows a move at once; falls back to the server's positions when the save ends, so a failed save shows what is stored.
  const [shown, setShown] = useOptimistic(positions);
  const [, startTransition] = useTransition();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const lastFailed = useRef<(() => void) | null>(null);
  // offset: where inside the dot it was grabbed, so a grab off-centre does not make the dot jump.
  // moved: false until the pointer travels past a small threshold, so a tap only selects.
  const [drag, setDrag] = useState<{
    id: string; pointerId: number; x: number; y: number; dx: number; dy: number;
    startX: number; startY: number; moved: boolean;
  } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // Not saved: it is a view option, and playback has its own default.
  const [grid, setGrid] = useState(true);
  const svgRef = useRef<SVGSVGElement>(null);

  const stageH = (STAGE_W * depthM) / widthM;
  const perMeter = STAGE_W / widthM;
  const labelStep = widthM <= 20 ? 1 : 5;
  const locked = state !== "saved";

  function save(next: Positions, id: string, x: number, y: number) {
    // Set outside the transition, which would otherwise hold it back until the save ends.
    setState("saving");
    setError(null);
    startTransition(async () => {
      setShown(next);
      // A network failure or a redirected request throws; without this it would reach the error boundary.
      const result = await moveDancer(sceneId, id, x, y).catch((): SaveResult => ({ ok: false, error: "Salvestamine ebaõnnestus" }));
      if (result.ok) {
        lastFailed.current = null;
        setState("saved");
      } else {
        lastFailed.current = () => save(next, id, x, y);
        setState("failed");
        setError(result.error);
      }
    });
  }

  // Pointer position as a fraction of the stage, clamped so a dot cannot leave it.
  function toFraction(clientX: number, clientY: number) {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: clampUnit((p.x - MARGIN.left) / STAGE_W), y: clampUnit((p.y - MARGIN.top) / stageH) };
  }

  function endDrag(e: React.PointerEvent<SVGGElement>, id: string, commit: boolean) {
    // Another finger's pointer ending must not cancel this drag.
    if (!drag || drag.id !== id || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const final = drag;
    setDrag(null);
    if (!commit || !final.moved) return;
    const current = shown[id];
    if (current.x === final.x && current.y === final.y) return;
    const next = movePosition(shown, id, final);
    if (next) save(next, id, final.x, final.y);
  }

  const xs = Array.from({ length: Math.floor(widthM) + 1 }, (_, i) => i);
  const ys = Array.from({ length: Math.floor(depthM) + 1 }, (_, i) => i);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="stage-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="stage-heading" className="text-xl font-medium">Lava</h2>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />
            Ruudustik
          </label>
          <SaveStatus state={state} error={error} onRetry={() => lastFailed.current?.()} />
        </div>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${MARGIN.left + STAGE_W + MARGIN.right} ${MARGIN.top + stageH + MARGIN.bottom}`}
        role="img"
        aria-label="Lava ülalt vaadatuna"
        className="w-full select-none"
        onPointerDown={() => setSelected(null)}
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
        {dancers.map((d) => {
          const p = drag?.id === d.id ? drag : shown[d.id];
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
                if (drag) return;
                setSelected(d.id);
                if (locked) return;
                const f = toFraction(e.clientX, e.clientY);
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({
                  id: d.id, pointerId: e.pointerId, x: p.x, y: p.y,
                  dx: f ? p.x - f.x : 0, dy: f ? p.y - f.y : 0,
                  startX: e.clientX, startY: e.clientY, moved: false,
                });
              }}
              onPointerMove={(e) => {
                if (drag?.id !== d.id || drag.pointerId !== e.pointerId) return;
                if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD_PX) return;
                const f = toFraction(e.clientX, e.clientY);
                if (f) setDrag({ ...drag, x: clampUnit(f.x + drag.dx), y: clampUnit(f.y + drag.dy), moved: true });
              }}
              onPointerUp={(e) => endDrag(e, d.id, true)}
              onPointerCancel={(e) => endDrag(e, d.id, false)}
            >
              <circle cx={cx} cy={cy} r={DOT_R} className={d.gender === "mees" ? "fill-mees" : "fill-naine"} />
              {selected === d.id && <circle cx={cx} cy={cy} r={DOT_R + 4} fill="none" strokeWidth={3} className="stroke-slate-900" />}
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
      </svg>
    </section>
  );
}
