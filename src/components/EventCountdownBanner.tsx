'use client';

import { ArrowRight, Flag, Trophy } from 'lucide-react';
import {
  diffCalendarDays,
  formatCountdownLabel,
  formatFullDate,
  getTrainingPhaseLabel,
} from '@/lib/dates';
import { getEventPriorityMeta, type TargetEvent } from '@/types/training';

interface EventCountdownBannerProps {
  events: TargetEvent[];
  todayStr: string | null;
  onOpenEvents: () => void;
}

export function EventCountdownBanner({
  events,
  todayStr,
  onOpenEvents,
}: EventCountdownBannerProps) {
  if (!todayStr) {
    return (
      <div
        aria-hidden="true"
        className="mb-4 h-[60px] rounded-lg border border-[#E1E5EB] bg-white sm:mb-5"
      />
    );
  }

  const referenceDate = todayStr;
  const upcoming = [...events]
    .filter((ev) => ev.event_date >= referenceDate)
    .sort((a, b) => a.event_date.localeCompare(b.event_date));

  const nextA = upcoming.find((ev) => ev.priority === 'A') ?? null;
  const nextB = upcoming.find((ev) => ev.priority === 'B') ?? null;
  const primary = nextA ?? nextB ?? upcoming[0] ?? null;

  if (!primary) {
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E1E5EB] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.05)] sm:mb-5 sm:px-5">
        <div className="flex items-center gap-2.5 text-xs font-medium text-[#64748B]">
          <Flag className="h-4 w-4 shrink-0 text-[#0077C8] stroke-[2]" />
          <span>
            No target races scheduled — add A/B events for AI periodization.
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenEvents}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#132238] px-3 py-1.5 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0077C8]"
        >
          Events Calendar
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>
    );
  }

  const primaryDays = diffCalendarDays(referenceDate, primary.event_date);
  const primaryCountdown = formatCountdownLabel(primaryDays);
  const primaryPhase = getTrainingPhaseLabel(primaryDays);
  const primaryMeta = getEventPriorityMeta(primary.priority);

  const secondaryB = nextB && nextB.id !== primary.id ? nextB : null;
  const secondaryBDays = secondaryB
    ? diffCalendarDays(referenceDate, secondaryB.event_date)
    : null;

  return (
    <section
      aria-label="Upcoming target race countdown"
      className="mb-4 rounded-lg border border-[#1E3352] bg-[#132238] px-4 py-3.5 text-white shadow-[0_1px_3px_rgba(16,24,40,0.12)] sm:mb-5 sm:px-5"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#0077C8] text-white sm:mt-0">
            <Trophy className="h-4 w-4 stroke-[2]" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold tracking-tight">
              <span className="font-mono text-[#7DD3FC] uppercase">
                {primaryCountdown}
              </span>
              <span>
                to {primary.name} ({primaryMeta.shortLabel})
              </span>
              <span className="rounded bg-white/95 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#132238] uppercase">
                {primaryPhase}
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-[#94A3B8] uppercase">
              {primary.event_type} · {formatFullDate(primary.event_date)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {secondaryB && secondaryBDays !== null ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#2C456B] bg-[#1D314F] px-2.5 py-1 font-mono text-[11px] font-medium text-[#CBD5E1] uppercase">
              B-RACE: {secondaryB.name} · {formatCountdownLabel(secondaryBDays)}
            </span>
          ) : null}

          <button
            type="button"
            onClick={onOpenEvents}
            className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 font-mono text-[11px] font-semibold text-[#132238] uppercase transition hover:bg-[#EFF6FF]"
          >
            Calendar
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>
    </section>
  );
}
