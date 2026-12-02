"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Dancer } from "@/lib/dancers";
import { buildScenePaths, frameAt, spotsAt, timelineDuration } from "@/lib/paths";
import type { Positions } from "@/lib/positions";
import { DotShape, MARGIN, STAGE_W, StageFrame, stageHeight } from "../stage-frame";

type Props = {
  widthM: number;
  depthM: number;
  dancers: Dancer[];
  scenes: { name: string; positions: Positions; transitionSeconds: number }[];
};

// A tab in the background stops animation frames; capping the step makes playback continue from where it was, not jump ahead.
const MAX_STEP_SECONDS = 0.25;

export function PlaybackView({ widthM, depthM, dancers, scenes }: Props) {
  const [start, setStart] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  // Playback shows only dots, so the grid is off unless asked for; the choice is not saved.
  const [grid, setGrid] = useState(false);
  // The animation loop advances this, so a pause keeps the exact moment to resume from.
  const elapsedRef = useRef(0);

  const stageH = stageHeight(widthM, depthM);
  const positions = useMemo(() => scenes.map((s) => s.positions), [scenes]);
  const transitions = useMemo(() => scenes.map((s) => s.transitionSeconds), [scenes]);
  // Paths are built once; each frame only looks up a point on them.
  const paths = useMemo(() => buildScenePaths(positions), [positions]);
  const duration = timelineDuration(transitions, start);
  const finished = elapsed >= duration;

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    function tick(now: number) {
      const step = Math.min((now - last) / 1000, MAX_STEP_SECONDS);
      last = now;
      elapsedRef.current = Math.min(duration, elapsedRef.current + step);
      setElapsed(elapsedRef.current);
      if (elapsedRef.current >= duration) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);

  function toggle() {
    if (playing) return setPlaying(false);
    // Playing again after the last scene starts over from the chosen scene.
    if (finished) {
      elapsedRef.current = 0;
      setElapsed(0);
    }
    setPlaying(true);
  }

  function chooseStart(index: number) {
    setPlaying(false);
    elapsedRef.current = 0;
    setElapsed(0);
    setStart(index);
  }

  const spots = spotsAt(positions, paths, frameAt(transitions, start, elapsed));
  const label = playing ? "Paus" : finished ? "Esita uuesti" : elapsed > 0 ? "Jätka" : "Esita";

  return (
    <section className="flex flex-col gap-3" aria-label="Esitus">
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={toggle}
          className="rounded-full border border-slate-900 bg-slate-900 px-5 py-1.5 font-medium text-white hover:bg-slate-700"
        >
          {label}
        </button>
        <label className="flex items-center gap-2 text-sm">
          Alusta stseenist
          <select
            value={start}
            onChange={(e) => chooseStart(Number(e.target.value))}
            className="rounded border border-slate-300 px-2 py-1"
          >
            {scenes.map((s, i) => (
              <option key={i} value={i}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />
          Ruudustik
        </label>
      </div>
      <StageFrame widthM={widthM} depthM={depthM} grid={grid}>
        {dancers.map((d) => {
          const p = spots.get(d.id);
          if (!p) return null;
          return (
            <g key={d.id} data-testid={`dancer-${d.label}`}>
              <DotShape cx={MARGIN.left + p.x * STAGE_W} cy={MARGIN.top + p.y * stageH} gender={d.gender} label={d.label} />
            </g>
          );
        })}
      </StageFrame>
    </section>
  );
}
