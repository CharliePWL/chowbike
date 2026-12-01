'use client';

import { useState } from 'react';
import { Calendar, Clock, Layers, Loader2, Sparkles, X } from 'lucide-react';
import { addDays, formatWeekRange } from '@/lib/dates';
import { parseApiResponse } from '@/lib/http';
import { DAYS_OF_WEEK, type TrainingBlock } from '@/types/training';

interface GenerateBlockModalProps {
  mode: 'start' | 'next-week';
  currentWeekStart: string;
  activeBlock: TrainingBlock | null;
  onGenerated: (targetWeekStart: string) => void;
  onClose: () => void;
}

const HOUR_CAP_PRESETS = [6, 8, 10, 12, 14, 16];

export function GenerateBlockModal({
  mode,
  currentWeekStart,
  activeBlock,
  onGenerated,
  onClose,
}: GenerateBlockModalProps) {
  const isNextWeek = mode === 'next-week' && activeBlock !== null;

  const [startWeek, setStartWeek] = useState<string>(currentWeekStart);
  const [hoursMode, setHoursMode] = useState<'wiki' | 'cap'>('wiki');
  const [availableHours, setAvailableHours] = useState<string>(
    String(
      isNextWeek
        ? activeBlock.default_hours ?? 10
        : activeBlock?.default_hours ?? 10
    )
  );
  const [unavailableDays, setUnavailableDays] = useState<number[]>(
    isNextWeek ? activeBlock.unavailable_days ?? [] : []
  );
  const [environment, setEnvironment] = useState<'outdoor' | 'indoor'>(
    'outdoor'
  );
  const [checkInNotes, setCheckInNotes] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nextStartOption = addDays(currentWeekStart, 7);

  function toggleUnavailableDay(day: number) {
    setUnavailableDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    let parsedHoursCap: number | null = null;
    if (hoursMode === 'cap') {
      const n = Number(availableHours);
      if (!Number.isFinite(n) || n < 2 || n > 35) {
        setError('Please enter an hours cap between 2 and 35.');
        return;
      }
      parsedHoursCap = n;
    }

    setIsGenerating(true);
    try {
      const endpoint = isNextWeek
        ? '/api/blocks/next-week'
        : '/api/blocks/start';
      const bodyPayload = isNextWeek
        ? {
            blockId: activeBlock.id,
            availableHours: parsedHoursCap,
            unavailableDays,
            environment,
            checkInNotes,
          }
        : {
            startWeek,
            availableHours: parsedHoursCap,
            unavailableDays,
            environment,
            blockGoal: checkInNotes,
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });

      const payload = await parseApiResponse<{
        weekStart?: string;
        startWeek?: string;
      }>(res, 'Failed to generate workouts');

      onGenerated(
        payload.weekStart ?? payload.startWeek ?? currentWeekStart
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to generate workouts.'
      );
      setIsGenerating(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={
        isNextWeek
          ? 'Generate Next Week'
          : 'Start Training Block'
      }
    >
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-xl border border-[#E1E5EB] bg-white p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-lg sm:p-6">
        <div className="mb-5 flex items-center justify-between border-b border-[#E1E5EB] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#0077C8] text-white">
              <Layers className="h-4 w-4 stroke-[2]" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-[#1B2733]">
                {isNextWeek ? 'Generate Next Week' : 'Start Training Block'}
              </h2>
              <p className="font-mono text-[11px] text-[#64748B]">
                {isNextWeek
                  ? `${activeBlock.name} · Fresh from wiki & live telemetry`
                  : 'Fresh from wiki & live telemetry'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isGenerating}
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E1E5EB] bg-[#F8FAFC] text-[#64748B] transition hover:text-[#1B2733] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div className="rounded-md border border-[#B91C1C]/40 bg-[#FEF2F2] px-3.5 py-2 font-mono text-xs font-medium text-[#991B1B]">
              {error}
            </div>
          ) : null}

          {!isNextWeek ? (
            <div>
              <span className="mb-1.5 block font-mono text-[11px] font-medium tracking-wider text-[#6B6B68] uppercase">
                Week 1 Starts
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  { label: 'This Viewed Week', value: currentWeekStart },
                  { label: 'Next Week', value: nextStartOption },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setStartWeek(option.value)}
                    className={`flex items-center gap-2 rounded-md border px-3 py-2.5 text-left transition ${
                      startWeek === option.value
                        ? 'border-[#3B5B7A] bg-[#3B5B7A] text-[#F7F7F5]'
                        : 'border-[#D4D4CE] bg-white text-[#181818] hover:border-[#2A2A28] hover:bg-[#EFEFEC]'
                    }`}
                  >
                    <Calendar className="h-3.5 w-3.5 shrink-0" />
                    <div className="min-w-0">
                      <span className="block text-xs font-medium uppercase">
                        {option.label}
                      </span>
                      <span className="block truncate font-mono text-[11px] opacity-80">
                        {formatWeekRange(option.value)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Weekly Hours: Wiki Recommended default vs optional Time-Crunch Cap */}
          <div>
            <span className="mb-1.5 block font-mono text-[11px] font-medium tracking-wider text-[#6B6B68] uppercase">
              Weekly Hours
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setHoursMode('wiki')}
                className={`flex items-start gap-2 rounded-md border px-3 py-2.5 text-left transition ${
                  hoursMode === 'wiki'
                    ? 'border-[#0077C8] bg-[#0077C8] text-white'
                    : 'border-[#D4D4CE] bg-white text-[#181818] hover:border-[#2A2A28] hover:bg-[#EFEFEC]'
                }`}
              >
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div className="min-w-0">
                  <span className="block font-mono text-xs font-semibold uppercase">
                    Wiki Auto
                  </span>
                  <span className="block text-[11px] opacity-85">
                    Recommended hrs
                  </span>
                </div>
              </button>

              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setHoursMode('cap')}
                className={`flex items-start gap-2 rounded-md border px-3 py-2.5 text-left transition ${
                  hoursMode === 'cap'
                    ? 'border-[#181818] bg-[#181818] text-[#F7F7F5]'
                    : 'border-[#D4D4CE] bg-white text-[#181818] hover:border-[#2A2A28] hover:bg-[#EFEFEC]'
                }`}
              >
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div className="min-w-0">
                  <span className="block font-mono text-xs font-semibold uppercase">
                    Cap Hours
                  </span>
                  <span className="block text-[11px] opacity-85">
                    Less time this wk
                  </span>
                </div>
              </button>
            </div>

            {hoursMode === 'cap' ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] p-2.5">
                <input
                  id="block-hours"
                  type="number"
                  min={2}
                  max={35}
                  step={0.5}
                  required
                  disabled={isGenerating}
                  value={availableHours}
                  onChange={(e) => setAvailableHours(e.target.value)}
                  aria-label="Max weekly hours cap"
                  className="w-20 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-mono text-base font-medium text-[#1B2733] focus:border-[#0077C8] focus:outline-none sm:text-sm"
                />
                <div className="flex flex-wrap gap-1.5">
                  {HOUR_CAP_PRESETS.map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => setAvailableHours(String(hrs))}
                      className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition ${
                        Number(availableHours) === hrs
                          ? 'border-[#3B5B7A] bg-[#3B5B7A] text-[#F7F7F5]'
                          : 'border-[#D4D4CE] bg-white text-[#181818] hover:border-[#2A2A28] hover:bg-[#EFEFEC]'
                      }`}
                    >
                      {hrs}h
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Ride Environment Default: Outdoor vs Indoor ERG */}
          <div>
            <span className="mb-1.5 block font-mono text-[11px] font-medium tracking-wider text-[#6B6B68] uppercase">
              Environment Default
            </span>
            <div className="grid grid-cols-2 overflow-hidden rounded-md border border-[#D4D4CE] bg-white">
              {(['outdoor', 'indoor'] as const).map((env, idx) => (
                <button
                  key={env}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setEnvironment(env)}
                  className={`py-2 font-mono text-xs font-medium uppercase transition ${
                    idx === 0 ? 'border-r border-[#D4D4CE]' : ''
                  } ${
                    environment === env
                      ? 'bg-[#181818] text-[#F7F7F5]'
                      : 'bg-white text-[#6B6B68] hover:bg-[#EFEFEC] hover:text-[#181818]'
                  }`}
                >
                  {env === 'outdoor' ? 'OUTDOOR ROAD' : 'INDOOR ERG'}
                </button>
              ))}
            </div>
          </div>

          {/* Unavailable Days */}
          <div>
            <span className="mb-1.5 block font-mono text-[11px] font-medium tracking-wider text-[#6B6B68] uppercase">
              Days Off / Can&apos;t Ride
            </span>
            <div className="grid grid-cols-7 gap-1">
              {DAYS_OF_WEEK.map((d) => {
                const blocked = unavailableDays.includes(d.day);
                return (
                  <button
                    key={d.day}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => toggleUnavailableDay(d.day)}
                    className={`rounded-md border py-1.5 font-mono text-xs font-medium uppercase transition ${
                      blocked
                        ? 'border-[#991B1B] bg-[#FEF2F2] text-[#991B1B] line-through'
                        : 'border-[#D4D4CE] bg-white text-[#181818] hover:border-[#2A2A28] hover:bg-[#EFEFEC]'
                    }`}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Life / Schedule Check-in Notes */}
          <div>
            <label
              htmlFor="block-notes"
              className="mb-1.5 block font-mono text-[11px] font-medium tracking-wider text-[#6B6B68] uppercase"
            >
              Notes for This Week (optional)
            </label>
            <input
              id="block-notes"
              type="text"
              disabled={isGenerating}
              value={checkInNotes}
              onChange={(e) => setCheckInNotes(e.target.value)}
              placeholder="e.g., Heavy legs this week, travel Wednesday, Saturday group ride"
              className="w-full rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-base font-normal text-[#1B2733] placeholder:text-[#94A3B8] focus:border-[#0077C8] focus:outline-none sm:text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#E1E5EB] pt-4">
            <button
              type="button"
              disabled={isGenerating}
              onClick={onClose}
              className="h-10 rounded-md border border-[#CBD5E1] bg-white px-4 font-mono text-[11px] font-semibold text-[#1B2733] uppercase transition hover:bg-[#F8FAFC] disabled:opacity-50 sm:h-9"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isGenerating}
              className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#0077C8] px-4 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0062A3] disabled:opacity-60 sm:h-9"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {isNextWeek
                    ? 'Generating Next Week…'
                    : 'Generating Week 1…'}
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5 text-[#A8C1D8]" />
                  {isNextWeek
                    ? 'Generate Next Week'
                    : 'Start Block & Generate Week 1'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
