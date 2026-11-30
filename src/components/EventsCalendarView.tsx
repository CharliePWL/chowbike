'use client';

import { useState, useTransition } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Flag,
  Pencil,
  Plus,
  Trash2,
  Trophy,
} from 'lucide-react';
import { deleteTargetEventAction } from '@/app/actions/events';
import {
  diffCalendarDays,
  formatCountdownLabel,
  formatFullDate,
  formatMonthYear,
  getTrainingPhaseLabel,
} from '@/lib/dates';
import { getEventPriorityMeta, type TargetEvent } from '@/types/training';

interface EventsCalendarViewProps {
  events: TargetEvent[];
  todayStr: string | null;
  onAddEvent: () => void;
  onEditEvent: (event: TargetEvent) => void;
}

export function EventsCalendarView({
  events,
  todayStr,
  onAddEvent,
  onEditEvent,
}: EventsCalendarViewProps) {
  const [showPast, setShowPast] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isDeleting, startDeleteTransition] = useTransition();

  if (!todayStr) {
    return null;
  }

  const referenceDate = todayStr;
  const sorted = [...events].sort((a, b) =>
    a.event_date.localeCompare(b.event_date)
  );

  const upcoming = sorted.filter((ev) => ev.event_date >= referenceDate);
  const past = sorted
    .filter((ev) => ev.event_date < referenceDate)
    .reverse();

  const aCount = upcoming.filter((e) => e.priority === 'A').length;
  const bCount = upcoming.filter((e) => e.priority === 'B').length;
  const cCount = upcoming.filter((e) => e.priority === 'C').length;

  const groupedByMonth: Array<{ monthLabel: string; items: TargetEvent[] }> = [];
  for (const ev of upcoming) {
    const label = formatMonthYear(ev.event_date);
    const existing = groupedByMonth.find((g) => g.monthLabel === label);
    if (existing) {
      existing.items.push(ev);
    } else {
      groupedByMonth.push({ monthLabel: label, items: [ev] });
    }
  }

  function handleQuickDelete(eventId: string) {
    setDeletingId(eventId);
    startDeleteTransition(async () => {
      try {
        await deleteTargetEventAction(eventId);
      } finally {
        setDeletingId(null);
      }
    });
  }

  return (
    <div className="space-y-5">
      {/* Season Summary Header */}
      <section className="rounded-lg border border-[#E1E5EB] bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.06)] sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-[#0077C8] uppercase">
              <Trophy className="h-3.5 w-3.5 stroke-[2]" />
              Season Targets &amp; Periodization
            </div>
            <h1 className="mt-1.5 text-xl font-bold tracking-tight text-[#1B2733]">
              Events &amp; Races Calendar
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
              Add A, B, and C priority races so the AI coach times your build,
              overload, peak, and recovery blocks.
            </p>
          </div>

          <button
            type="button"
            onClick={onAddEvent}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#0077C8] px-4 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0062A3] sm:h-9"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Race / Event
          </button>
        </div>

        {/* Priority Counts */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#E1E5EB] pt-4 font-mono text-[11px] font-semibold uppercase">
          <span className="inline-flex items-center gap-1.5 rounded bg-[#132238] px-2.5 py-1 text-white">
            {aCount} Peak A-Race{aCount === 1 ? '' : 's'}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded bg-[#0077C8] px-2.5 py-1 text-white">
            {bCount} Prep B-Race{bCount === 1 ? '' : 's'}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded border border-[#E1E5EB] bg-[#F8FAFC] px-2.5 py-1 text-[#1B2733]">
            {cCount} Training C-Race{cCount === 1 ? '' : 's'}
          </span>
        </div>
      </section>

      {/* Upcoming Season Timeline */}
      {upcoming.length === 0 ? (
        <section className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-white px-6 py-14 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-[#EFF6FF] text-[#0077C8]">
            <Flag className="h-4 w-4 stroke-[2]" />
          </div>
          <h2 className="mt-3 text-sm font-bold tracking-tight text-[#1B2733]">
            No upcoming races scheduled
          </h2>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-[#64748B]">
            Add your target A-race and key B/C prep races to unlock live phase
            countdowns and race-timed adaptive blocks.
          </p>
          <button
            type="button"
            onClick={onAddEvent}
            className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-md bg-[#0077C8] px-4 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0062A3]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add First Target Event
          </button>
        </section>
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map((group) => (
            <section key={group.monthLabel} className="space-y-3.5">
              <div className="flex items-center gap-2.5">
                <Calendar className="h-3.5 w-3.5 text-[#0077C8] stroke-[2]" />
                <h2 className="font-mono text-xs font-semibold tracking-wider text-[#1B2733] uppercase">
                  {group.monthLabel}
                </h2>
                <div className="h-px flex-1 bg-[#E1E5EB]" />
              </div>

              <div className="relative space-y-3.5 pl-5 before:absolute before:top-2 before:bottom-2 before:left-1.5 before:w-px before:bg-[#CBD5E1]">
                {group.items.map((ev) => {
                  const priorityMeta = getEventPriorityMeta(ev.priority);
                  const daysOut = diffCalendarDays(referenceDate, ev.event_date);
                  const countdown = formatCountdownLabel(daysOut);
                  const phase =
                    ev.priority === 'A' ? getTrainingPhaseLabel(daysOut) : null;
                  const busy = isDeleting && deletingId === ev.id;

                  return (
                    <article
                      key={ev.id}
                      className="relative rounded-lg border border-[#E1E5EB] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.05)] sm:p-5"
                    >
                      <span
                        className={`absolute top-6 -left-[19px] h-2.5 w-2.5 rounded-full border border-[#F2F4F7] ${priorityMeta.dotClass}`}
                      />

                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold uppercase">
                            <span
                              className={`inline-flex items-center rounded border px-2 py-0.5 ${priorityMeta.badgeClass}`}
                            >
                              {priorityMeta.shortLabel}
                            </span>

                            <span className="rounded border border-[#E1E5EB] bg-[#F8FAFC] px-2 py-0.5 text-[#1B2733]">
                              {ev.event_type}
                            </span>

                            <span className="rounded border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-[#0077C8] tabular-nums">
                              {countdown}
                            </span>

                            {phase ? (
                              <span className="text-[#64748B]">· {phase}</span>
                            ) : null}
                          </div>

                          <h3 className="mt-2.5 text-base font-bold tracking-tight text-[#1B2733]">
                            {ev.name}
                          </h3>

                          <p className="mt-0.5 font-mono text-xs font-normal text-[#64748B] uppercase">
                            {formatFullDate(ev.event_date)}
                          </p>

                          {ev.notes ? (
                            <p className="mt-3 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-[#334155]">
                              {ev.notes}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onEditEvent(ev)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3 font-mono text-[11px] font-semibold text-[#1B2733] uppercase transition hover:border-[#0077C8] hover:bg-white"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleQuickDelete(ev.id)}
                            aria-label={`Delete ${ev.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E1E5EB] bg-white text-[#64748B] transition hover:border-[#DC2626] hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Past Events */}
      {past.length > 0 ? (
        <section className="rounded-lg border border-[#E1E5EB] bg-white p-4">
          <button
            type="button"
            onClick={() => setShowPast((prev) => !prev)}
            className="flex w-full items-center justify-between text-left font-mono text-xs font-semibold text-[#1B2733] uppercase"
          >
            <span>Past Events ({past.length})</span>
            {showPast ? (
              <ChevronUp className="h-4 w-4 text-[#64748B]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#64748B]" />
            )}
          </button>

          {showPast ? (
            <div className="mt-3 space-y-2">
              {past.map((ev) => {
                const priorityMeta = getEventPriorityMeta(ev.priority);
                const daysOut = diffCalendarDays(referenceDate, ev.event_date);
                return (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${priorityMeta.badgeClass}`}
                        >
                          {priorityMeta.shortLabel}
                        </span>
                        <span className="text-xs font-semibold text-[#1B2733]">
                          {ev.name}
                        </span>
                        <span className="font-mono text-[11px] text-[#64748B]">
                          · {ev.event_type} · {formatFullDate(ev.event_date)} (
                          {formatCountdownLabel(daysOut)})
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onEditEvent(ev)}
                      className="rounded-md border border-[#E1E5EB] bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-[#1B2733] uppercase hover:border-[#0077C8]"
                    >
                      Edit
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
