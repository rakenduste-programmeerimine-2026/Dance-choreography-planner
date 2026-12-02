import type { ReactNode, Ref } from "react";
import type { Gender } from "@/lib/dancers";

// Shared by the editor and playback. The drawing is in fixed units, so dot size and text stay the same
// on any stage size; only the aspect ratio follows the stage.
export const STAGE_W = 1000;
export const MARGIN = { left: 36, top: 24, right: 12, bottom: 44 };
const DOT_R = 18;

export const stageHeight = (widthM: number, depthM: number) => (STAGE_W * depthM) / widthM;

type FrameProps = {
  widthM: number;
  depthM: number;
  grid: boolean;
  svgRef?: Ref<SVGSVGElement>;
  onPointerDown?: () => void;
  children: ReactNode;
};

// The stage seen from above: audience along the bottom edge, meter labels, optional 1 m grid. Children are drawn on top.
export function StageFrame({ widthM, depthM, grid, svgRef, onPointerDown, children }: FrameProps) {
  const stageH = stageHeight(widthM, depthM);
  const perMeter = STAGE_W / widthM;
  const labelStep = widthM <= 20 ? 1 : 5;
  const xs = Array.from({ length: Math.floor(widthM) + 1 }, (_, i) => i);
  const ys = Array.from({ length: Math.floor(depthM) + 1 }, (_, i) => i);

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${MARGIN.left + STAGE_W + MARGIN.right} ${MARGIN.top + stageH + MARGIN.bottom}`}
      role="img"
      aria-label="Lava ülalt vaadatuna"
      className="w-full select-none"
      onPointerDown={onPointerDown}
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
      {children}
    </svg>
  );
}

// A dancer: gender-colored dot with a short white label and thin dark outline. A selected dot gets a dark ring, never another fill.
export function DotShape({ cx, cy, gender, label, ring }: { cx: number; cy: number; gender: Gender; label: string; ring?: boolean }) {
  return (
    <>
      <circle cx={cx} cy={cy} r={DOT_R} className={gender === "mees" ? "fill-mees" : "fill-naine"} />
      {ring && <circle cx={cx} cy={cy} r={DOT_R + 4} fill="none" strokeWidth={3} className="stroke-slate-900" />}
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
        {label}
      </text>
    </>
  );
}
