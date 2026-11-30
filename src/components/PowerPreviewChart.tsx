'use client';

import { useMemo } from 'react';
import { buildPowerPreviewBlocks } from '@/lib/fit/intervalParser';
import type { Workout } from '@/types/training';

interface PowerPreviewChartProps {
  workout: Workout;
  ftpWatts: number;
}

/** TrainingPeaks-style zone bar colors on dark slate background */
function barFill(watts: number, ftpWatts: number, intensity: string): string {
  if (intensity === 'recovery' || watts < ftpWatts * 0.56) return '#64748B';
  const ratio = watts / Math.max(100, ftpWatts);
  if (ratio < 0.76) return '#38BDF8';
  if (ratio < 0.90) return '#0EA5E9';
  if (ratio < 1.00) return '#F59E0B';
  if (ratio < 1.06) return '#F97316';
  if (ratio < 1.20) return '#EF4444';
  return '#DC2626';
}

export function PowerPreviewChart({
  workout,
  ftpWatts,
}: PowerPreviewChartProps) {
  const blocks = useMemo(
    () => buildPowerPreviewBlocks(workout, ftpWatts),
    [workout, ftpWatts]
  );

  if (blocks.length === 0) return null;

  const totalSec = blocks.reduce((sum, b) => sum + b.durationSec, 0);
  if (totalSec <= 0) return null;

  const maxBlockWatts = Math.max(...blocks.map((b) => b.watts), ftpWatts);
  const ceilingWatts = Math.max(ftpWatts * 1.25, maxBlockWatts * 1.08);
  const svgWidth = 280;
  const svgHeight = 52;
  const minBarHeight = 4;
  const ftpY =
    svgHeight -
    Math.max(minBarHeight, (ftpWatts / ceilingWatts) * (svgHeight - 6));

  return (
    <div
      className="mt-3 overflow-hidden rounded-md bg-[#0F172A]"
      aria-label="Workout interval power preview"
    >
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        preserveAspectRatio="none"
        className="h-[52px] w-full"
        role="img"
      >
        <rect x={0} y={svgHeight - 1} width={svgWidth} height={1} fill="#1E293B" />

        <line
          x1={0}
          x2={svgWidth}
          y1={ftpY}
          y2={ftpY}
          stroke="#94A3B8"
          strokeOpacity={0.55}
          strokeWidth={0.75}
          strokeDasharray="4 3"
        />

        {blocks.map((block, idx) => {
          const x = (block.startSec / totalSec) * svgWidth;
          const rawWidth = (block.durationSec / totalSec) * svgWidth;
          const width = Math.max(1.5, rawWidth - (blocks.length > 1 ? 0.8 : 0));
          const height = Math.max(
            minBarHeight,
            (block.watts / ceilingWatts) * (svgHeight - 6)
          );
          const y = svgHeight - height;
          const fill = barFill(block.watts, ftpWatts, block.intensity);

          const mins = Math.round(block.durationSec / 60);
          const durLabel =
            mins >= 1 ? `${mins}m` : `${block.durationSec}s`;
          const wattLabel =
            block.lowWatts === block.highWatts
              ? `${block.lowWatts}W`
              : `${block.lowWatts}-${block.highWatts}W`;

          return (
            <rect
              key={`${idx}-${block.startSec}`}
              x={x}
              y={y}
              width={width}
              height={height}
              rx={0.5}
              fill={fill}
              fillOpacity={0.94}
            >
              <title>{`${block.label}: ${durLabel} @ ${wattLabel}`}</title>
            </rect>
          );
        })}
      </svg>

      <div className="flex items-center justify-between px-2.5 py-1">
        <span className="font-mono text-[9px] font-medium tracking-wider text-[#94A3B8] uppercase">
          FTP {ftpWatts}W
        </span>
        <span className="font-mono text-[9px] font-medium tracking-wider text-[#475569] uppercase">
          POWER PROFILE
        </span>
      </div>
    </div>
  );
}
