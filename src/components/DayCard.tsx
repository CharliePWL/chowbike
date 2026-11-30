'use client';

import { ArrowLeftRight, CheckCircle2, GripVertical } from 'lucide-react';
import { formatDuration, formatShortDayDate } from '@/lib/dates';
import type { IntervalsRideSummary } from '@/lib/intervals/client';
import {
  getZoneMeta,
  type Workout,
  type WorkoutEnvironment,
} from '@/types/training';
import { WorkoutItem } from './WorkoutItem';

interface DayCardProps {
  day: number;
  shortName: string;
  fullName: string;
  dateStr: string;
  isToday: boolean;
  workouts: Workout[];
  completedRides: IntervalsRideSummary[];
  ftpWatts: number;
  weekEnvironment?: WorkoutEnvironment;
  canReorder?: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  onDragStartDay?: (day: number) => void;
  onDragEndDay?: () => void;
  onDragOverDay?: (day: number) => void;
  onDropOnDay?: (toDay: number) => void;
  onRequestMoveDay?: (day: number) => void;
}

/** Map a workout's primary zone to a TrainingPeaks-style 4px left-accent color */
function zoneAccentColor(zone: string): string {
  const z = zone.trim().toLowerCase();
  if (z.includes('anaerobic') || z.includes('z6')) return '#DC2626';
  if (z.includes('vo2') || z.includes('z5')) return '#EA580C';
  if (z.includes('threshold') || z.includes('z4')) return '#D97706';
  if (z.includes('tempo') || z.includes('z3')) return '#0077C8';
  if (z.includes('z2') || z.includes('endurance')) return '#38BDF8';
  return '#CBD5E1';
}

function primaryZoneForDay(workouts: Workout[]): string {
  const order = ['Anaerobic', 'VO2max', 'Threshold', 'Tempo', 'Z2', 'Recovery', 'Rest'];
  for (const z of order) {
    if (workouts.some((w) => getZoneMeta(w.zone).value === z)) return z;
  }
  return workouts[0]?.zone ?? 'Rest';
}

export function DayCard({
  day,
  shortName,
  fullName,
  dateStr,
  isToday,
  workouts,
  completedRides,
  ftpWatts,
  weekEnvironment = 'outdoor',
  canReorder = false,
  isDragging = false,
  isDropTarget = false,
  onDragStartDay,
  onDragEndDay,
  onDragOverDay,
  onDropOnDay,
  onRequestMoveDay,
}: DayCardProps) {
  const plannedMinutes = workouts.reduce(
    (sum, item) => sum + (item.duration_minutes || 0),
    0
  );
  const completedRideMinutes = completedRides.reduce(
    (sum, ride) => sum + (ride.duration_minutes || 0),
    0
  );
  const completedRideTss = completedRides.reduce(
    (sum, ride) => sum + (ride.training_load_tss || 0),
    0
  );

  const hasCompletedActivity =
    completedRides.length > 0 || workouts.some((w) => w.completed);
  const hasPlannedWorkouts = workouts.some((w) => w.duration_minutes > 0);

  const accentColor = hasCompletedActivity
    ? '#1F9D55'
    : hasPlannedWorkouts
      ? zoneAccentColor(primaryZoneForDay(workouts))
      : '#CBD5E1';

  return (
    <section
      aria-label={`${fullName} ${dateStr}`}
      onDragOver={(e) => {
        if (!canReorder) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        onDragOverDay?.(day);
      }}
      onDrop={(e) => {
        if (!canReorder) return;
        e.preventDefault();
        onDropOnDay?.(day);
      }}
      className={`flex overflow-hidden rounded-lg border bg-white shadow-[0_1px_3px_rgba(16,24,40,0.06)] transition ${
        isDragging ? 'opacity-50 scale-[0.99]' : ''
      } ${
        isDropTarget
          ? 'border-[#0077C8] bg-[#EFF6FF]/40 ring-2 ring-[#0077C8]'
          : isToday
            ? 'border-[#0077C8] ring-1 ring-[#0077C8]/25'
            : 'border-[#E1E5EB]'
      }`}
    >
      {/* 4px TrainingPeaks compliance / zone bar */}
      <div
        className="w-1 shrink-0"
        style={{ background: accentColor }}
        aria-hidden="true"
      />

      <div className="min-w-0 flex-1">
        {/* Day header bar (draggable on desktop + Move/Swap button for mobile & desktop) */}
        <div
          draggable={canReorder}
          onDragStart={(e) => {
            if (!canReorder) return;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(day));
            onDragStartDay?.(day);
          }}
          onDragEnd={() => {
            onDragEndDay?.();
          }}
          className={`flex items-center justify-between gap-2 border-b px-3.5 py-2.5 sm:px-4 ${
            canReorder ? 'cursor-grab active:cursor-grabbing' : ''
          } ${
            isToday
              ? 'border-[#1E3352] bg-[#132238] text-white'
              : 'border-[#E1E5EB] bg-[#F8FAFC] text-[#1B2733]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {canReorder ? (
              <GripVertical
                className={`hidden h-3.5 w-3.5 shrink-0 sm:block ${
                  isToday ? 'text-[#94A3B8]' : 'text-[#94A3B8]'
                }`}
                aria-hidden="true"
              />
            ) : null}
            <h2 className="text-xs font-bold tracking-wider uppercase">
              {shortName}
            </h2>
            <span
              className={`font-mono text-[11px] uppercase ${
                isToday ? 'text-[#94A3B8]' : 'text-[#64748B]'
              }`}
            >
              {formatShortDayDate(dateStr)}
            </span>
            {isToday ? (
              <span className="rounded bg-[#0077C8] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-white uppercase">
                TODAY
              </span>
            ) : null}
            {isDropTarget ? (
              <span className="rounded bg-[#0077C8] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-white uppercase">
                Drop to swap
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] font-semibold tabular-nums">
            {completedRideMinutes > 0 ? (
              <span
                className={`rounded px-1.5 py-0.5 ${
                  isToday
                    ? 'bg-[#1F9D55]/25 text-[#6EE7B7]'
                    : 'bg-[#EBF8F1] text-[#15803D]'
                }`}
                title="Completed duration from Intervals.icu"
              >
                {formatDuration(completedRideMinutes)} done
                {completedRideTss > 0 ? ` · ${Math.round(completedRideTss)} TSS` : ''}
              </span>
            ) : null}
            {plannedMinutes > 0 ? (
              <span className={isToday ? 'text-[#E2E8F0]' : 'text-[#334155]'}>
                {completedRideMinutes > 0 ? `/ ${formatDuration(plannedMinutes)}` : formatDuration(plannedMinutes)}
              </span>
            ) : null}

            {canReorder && onRequestMoveDay ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestMoveDay(day);
                }}
                title={`Move or swap ${fullName}`}
                aria-label={`Move or swap ${fullName}`}
                className={`inline-flex h-7 items-center gap-1 rounded px-1.5 text-[10px] font-semibold uppercase transition ${
                  isToday
                    ? 'bg-[#1D314F] text-[#CBD5E1] hover:bg-[#274066] hover:text-white'
                    : 'border border-[#E1E5EB] bg-white text-[#64748B] hover:border-[#0077C8] hover:text-[#0077C8]'
                }`}
              >
                <ArrowLeftRight className="h-3 w-3" />
                <span className="sm:hidden">Move</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Sessions + Auto-synced Intervals.icu Completed Rides */}
        <div className="space-y-3.5 p-3.5 sm:p-4">
          {workouts.length === 0 && completedRides.length === 0 ? (
            <div className="rounded-md border border-dashed border-[#E1E5EB] bg-[#F8FAFC] px-4 py-4 text-center font-mono text-[11px] font-medium tracking-wide text-[#64748B] uppercase">
              No session scheduled
            </div>
          ) : (
            workouts.map((workout) => (
              <WorkoutItem
                key={workout.id}
                workout={workout}
                dateStr={dateStr}
                ftpWatts={ftpWatts}
                weekEnvironment={weekEnvironment}
              />
            ))
          )}

          {completedRides.length > 0 ? (
            <div className="space-y-2 border-t border-[#E1E5EB] pt-3">
              {completedRides.map((ride) => {
                const metrics: string[] = [];
                if (ride.duration_minutes > 0) {
                  metrics.push(formatDuration(ride.duration_minutes));
                }
                if (ride.distance_km !== null && ride.distance_km > 0) {
                  metrics.push(`${ride.distance_km} km`);
                }
                if (ride.average_power_watts !== null) {
                  metrics.push(`${ride.average_power_watts}W avg`);
                }
                if (ride.normalized_power_watts !== null) {
                  metrics.push(`${ride.normalized_power_watts}W NP`);
                }
                if (ride.training_load_tss !== null) {
                  metrics.push(`${ride.training_load_tss} TSS`);
                }
                if (ride.average_hr_bpm !== null) {
                  metrics.push(`${ride.average_hr_bpm} bpm`);
                }

                return (
                  <div
                    key={ride.id}
                    className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1F9D55]" />
                        <span className="truncate text-xs font-semibold text-[#14532D]">
                          {ride.name}
                        </span>
                      </div>
                      <span className="shrink-0 rounded bg-white/90 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#15803D] uppercase ring-1 ring-[#BBF7D0]">
                        {ride.type === 'VirtualRide' ? 'Indoor · Synced' : `${ride.type} · Synced`}
                      </span>
                    </div>

                    {metrics.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-5 font-mono text-[11px] font-medium text-[#166534] tabular-nums">
                        {metrics.map((m) => (
                          <span key={m}>{m}</span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
