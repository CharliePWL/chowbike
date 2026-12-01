'use client';

import { useEffect, useOptimistic, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Download,
  Loader2,
  Pencil,
  Sparkles,
  X,
} from 'lucide-react';
import {
  toggleWorkoutCompletedAction,
  updateWorkoutDetailsAction,
  updateWorkoutNotesAction,
} from '@/app/actions/training';
import { formatDuration } from '@/lib/dates';
import { downloadWorkoutFit } from '@/lib/fit/exportHelpers';
import { isExportableWorkout } from '@/lib/fit/intervalParser';
import { parseApiResponse } from '@/lib/http';
import { getZoneMeta, type Workout, type WorkoutEnvironment } from '@/types/training';
import { PowerPreviewChart } from './PowerPreviewChart';

const ATHLETE_LOG_MARKER = '\nLog: ';

function splitWorkoutNotes(rawNotes: string | null): {
  coachNote: string;
  athleteLog: string;
} {
  const trimmed = (rawNotes ?? '').trim();
  if (!trimmed) {
    return { coachNote: '', athleteLog: '' };
  }
  const markerIdx = trimmed.indexOf(ATHLETE_LOG_MARKER);
  if (markerIdx !== -1) {
    return {
      coachNote: trimmed.slice(0, markerIdx).trim(),
      athleteLog: trimmed.slice(markerIdx + ATHLETE_LOG_MARKER.length).trim(),
    };
  }
  if (/^\[[^\]]+\]/.test(trimmed) || /^(?:Unavailable day|Scheduled rest day)\b/i.test(trimmed)) {
    return { coachNote: trimmed, athleteLog: '' };
  }
  return { coachNote: '', athleteLog: trimmed };
}

function combineWorkoutNotes(coachNote: string, athleteLog: string): string {
  const cleanCoach = coachNote.trim();
  const cleanLog = athleteLog.trim();
  if (cleanCoach && cleanLog) {
    return `${cleanCoach}${ATHLETE_LOG_MARKER}${cleanLog}`;
  }
  return cleanCoach || cleanLog;
}

interface WorkoutItemProps {
  workout: Workout;
  dateStr: string;
  ftpWatts: number;
  weekEnvironment?: WorkoutEnvironment;
}

export function WorkoutItem({
  workout,
  dateStr,
  ftpWatts,
  weekEnvironment = 'outdoor',
}: WorkoutItemProps) {
  const router = useRouter();
  const [optimisticCompleted, setOptimisticCompleted] = useOptimistic(
    workout.completed,
    (_current: boolean, next: boolean) => next
  );
  const [saveState, setSaveState] = useState<
    'idle' | 'saving' | 'saved' | 'error'
  >('idle');
  const [, startToggleTransition] = useTransition();

  // Manual Edit state
  const [isEditing, setIsEditing] = useState(false);
  const [editDuration, setEditDuration] = useState(
    String(workout.duration_minutes)
  );
  const [editIntervals, setEditIntervals] = useState(workout.intervals ?? '');
  const [editNotes, setEditNotes] = useState(workout.notes ?? '');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, startEditTransition] = useTransition();

  // AI Adjust state
  const currentEnvironment: WorkoutEnvironment =
    workout.environment ?? weekEnvironment ?? 'outdoor';
  const [aiPrompt, setAiPrompt] = useState('');
  const [envOverride, setEnvOverride] = useState<{
    forBase: WorkoutEnvironment;
    value: WorkoutEnvironment;
  } | null>(null);
  const adjustEnvironment: WorkoutEnvironment =
    envOverride && envOverride.forBase === currentEnvironment
      ? envOverride.value
      : currentEnvironment;
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const { coachNote, athleteLog } = splitWorkoutNotes(workout.notes);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const isFocusedRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedLogRef = useRef(athleteLog);

  useEffect(() => {
    const { athleteLog: nextLog } = splitWorkoutNotes(workout.notes);
    lastSavedLogRef.current = nextLog;
    if (!isFocusedRef.current && inputRef.current) {
      inputRef.current.value = nextLog;
    }
  }, [workout.notes]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const zoneMeta = getZoneMeta(workout.zone);
  const exportable = isExportableWorkout(workout);

  function handleOpenEdit() {
    setEditDuration(String(workout.duration_minutes));
    setEditIntervals(workout.intervals ?? '');
    setEditNotes(workout.notes ?? '');
    setEditError(null);
    setIsEditing(true);
  }

  function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    setEditError(null);
    const parsedMinutes = Number(editDuration);
    if (!Number.isFinite(parsedMinutes) || parsedMinutes < 0) {
      setEditError('Enter a valid duration in minutes.');
      return;
    }

    startEditTransition(async () => {
      try {
        await updateWorkoutDetailsAction({
          workoutId: workout.id,
          durationMinutes: parsedMinutes,
          intervals: editIntervals || null,
          notes: editNotes || null,
        });
        lastSavedLogRef.current = splitWorkoutNotes(editNotes).athleteLog;
        setIsEditing(false);
        router.refresh();
      } catch (err) {
        setEditError(
          err instanceof Error ? err.message : 'Unable to save workout.'
        );
      }
    });
  }

  const canSubmitAdjust =
    Boolean(aiPrompt.trim()) ||
    adjustEnvironment === 'indoor' ||
    adjustEnvironment !== currentEnvironment;

  async function handleAiAdjust(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = aiPrompt.trim();
    if (!canSubmitAdjust || isAdjusting) return;

    setAdjustError(null);
    setIsAdjusting(true);
    try {
      const res = await fetch('/api/workouts/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workoutId: workout.id,
          instruction: trimmed,
          environment: adjustEnvironment,
        }),
      });
      await parseApiResponse<Record<string, unknown>>(
        res,
        'Failed to adjust workout'
      );
      setAiPrompt('');
      router.refresh();
    } catch (err) {
      setAdjustError(
        err instanceof Error ? err.message : 'Failed to adjust workout.'
      );
    } finally {
      setIsAdjusting(false);
    }
  }

  function handleToggleCompleted() {
    const nextValue = !optimisticCompleted;
    startToggleTransition(async () => {
      setOptimisticCompleted(nextValue);
      await toggleWorkoutCompletedAction({
        workoutId: workout.id,
        completed: nextValue,
      });
    });
  }

  async function persistNotes(nextLogRaw: string) {
    const cleanLog = nextLogRaw.trim();
    if (cleanLog === lastSavedLogRef.current) return;

    setSaveState('saving');
    try {
      const combined = combineWorkoutNotes(coachNote, cleanLog);
      await updateWorkoutNotesAction({
        workoutId: workout.id,
        notes: combined,
      });
      lastSavedLogRef.current = cleanLog;
      setSaveState('saved');
      setTimeout(() => {
        setSaveState((prev) => (prev === 'saved' ? 'idle' : prev));
      }, 1500);
    } catch {
      setSaveState('error');
    }
  }

  function handleNotesChange(nextValue: string) {
    if (saveState !== 'idle') setSaveState('idle');
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void persistNotes(nextValue);
    }, 800);
  }

  function handleNotesBlur() {
    isFocusedRef.current = false;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (inputRef.current) {
      void persistNotes(inputRef.current.value);
    }
  }

  return (
    <div
      className={`transition ${
        optimisticCompleted ? 'opacity-75' : ''
      }`}
    >
      {/* Top row: Checkbox + Title + Edit + .FIT download */}
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={optimisticCompleted}
          aria-label={`Mark "${workout.title}" as ${optimisticCompleted ? 'incomplete' : 'completed'}`}
          onClick={handleToggleCompleted}
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition sm:h-5 sm:w-5 ${
            optimisticCompleted
              ? 'border-[#1F9D55] bg-[#1F9D55] text-white'
              : 'border-[#CBD5E1] bg-white text-transparent hover:border-[#0077C8]'
          }`}
        >
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-2">
              <span
                className={`mt-[4px] h-2 w-2 shrink-0 rounded-full ${zoneMeta.dotClass}`}
                title={zoneMeta.label}
              />
              <h3
                className={`text-sm font-semibold leading-snug tracking-tight ${
                  optimisticCompleted
                    ? 'text-[#64748B] line-through'
                    : 'text-[#1B2733]'
                }`}
              >
                {workout.title}
              </h3>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  isEditing ? setIsEditing(false) : handleOpenEdit()
                }
                title={isEditing ? 'Cancel edit' : 'Edit duration, intervals, or notes'}
                aria-label={`Edit ${workout.title}`}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition sm:h-7 sm:w-7 ${
                  isEditing
                    ? 'border-[#132238] bg-[#132238] text-white'
                    : 'border-[#E1E5EB] bg-[#F8FAFC] text-[#64748B] hover:border-[#0077C8] hover:text-[#1B2733]'
                }`}
              >
                {isEditing ? (
                  <X className="h-3.5 w-3.5" />
                ) : (
                  <Pencil className="h-3.5 w-3.5" />
                )}
              </button>

              {exportable ? (
                <button
                  type="button"
                  onClick={() => downloadWorkoutFit(workout, dateStr, ftpWatts)}
                  title="Download Garmin .FIT"
                  aria-label={`Download ${workout.title} as .FIT`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E1E5EB] bg-[#F8FAFC] text-[#64748B] transition hover:border-[#0077C8] hover:bg-[#0077C8] hover:text-white sm:h-7 sm:w-7"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Zone tag + duration */}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="rounded bg-[#EFF6FF] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#0077C8] uppercase">
              {zoneMeta.shortLabel}
            </span>
            <span className="font-mono text-[11px] font-medium text-[#64748B] tabular-nums">
              {workout.duration_minutes > 0
                ? formatDuration(workout.duration_minutes)
                : 'REST'}
            </span>
          </div>

          {!isEditing && workout.intervals ? (
            <p className="mt-2 text-[13px] leading-relaxed text-[#334155]">
              {workout.intervals}
            </p>
          ) : null}
        </div>
      </div>

      {/* Inline Manual Edit Form */}
      {isEditing ? (
        <form
          onSubmit={handleSaveEdit}
          className="mt-3.5 space-y-3 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] p-3.5"
        >
          {editError ? (
            <p className="rounded border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#991B1B]">
              {editError}
            </p>
          ) : null}

          <div>
            <label
              htmlFor={`edit-dur-${workout.id}`}
              className="mb-1 block font-mono text-[10px] font-semibold tracking-wider text-[#64748B] uppercase"
            >
              Duration (minutes)
            </label>
            <input
              id={`edit-dur-${workout.id}`}
              type="number"
              min={0}
              max={720}
              value={editDuration}
              onChange={(e) => setEditDuration(e.target.value)}
              className="w-28 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-mono text-base font-medium text-[#1B2733] focus:border-[#0077C8] focus:outline-none sm:text-xs"
            />
          </div>

          <div>
            <label
              htmlFor={`edit-int-${workout.id}`}
              className="mb-1 block font-mono text-[10px] font-semibold tracking-wider text-[#64748B] uppercase"
            >
              Intervals / Description
            </label>
            <textarea
              id={`edit-int-${workout.id}`}
              rows={2}
              value={editIntervals}
              onChange={(e) => setEditIntervals(e.target.value)}
              className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-mono text-base leading-relaxed text-[#1B2733] focus:border-[#0077C8] focus:outline-none sm:text-xs"
            />
          </div>

          <div>
            <label
              htmlFor={`edit-notes-${workout.id}`}
              className="mb-1 block font-mono text-[10px] font-semibold tracking-wider text-[#64748B] uppercase"
            >
              Post-ride Notes
            </label>
            <textarea
              id={`edit-notes-${workout.id}`}
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="RPE, avg watts, how legs felt…"
              className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-base text-[#1B2733] placeholder:text-[#94A3B8] focus:border-[#0077C8] focus:outline-none sm:text-xs"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isSavingEdit}
              onClick={() => setIsEditing(false)}
              className="rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 font-mono text-[11px] font-medium text-[#1B2733] uppercase hover:bg-[#F1F5F9]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingEdit}
              className="inline-flex items-center gap-1 rounded-md bg-[#0077C8] px-3.5 py-1.5 font-mono text-[11px] font-semibold text-white uppercase hover:bg-[#0062A3] disabled:opacity-60"
            >
              {isSavingEdit ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : null}
              Save
            </button>
          </div>
        </form>
      ) : (
        <>
          {exportable ? (
            <PowerPreviewChart workout={workout} ftpWatts={ftpWatts} />
          ) : null}

          {coachNote ? (
            <p className="mt-2.5 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3 py-2 text-xs leading-relaxed text-[#475569] whitespace-pre-wrap select-text">
              {coachNote}
            </p>
          ) : null}

          {/* Quick Post-ride Log */}
          <div className="mt-2.5 flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              defaultValue={athleteLog}
              onFocus={() => {
                isFocusedRef.current = true;
              }}
              onChange={(e) => handleNotesChange(e.target.value)}
              onBlur={handleNotesBlur}
              placeholder="Log RPE, avg watts, how legs felt…"
              aria-label={`Post-ride log for ${workout.title}`}
              className="w-full rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3 py-2 text-base font-normal text-[#1B2733] placeholder:text-[#94A3B8] focus:border-[#0077C8] focus:bg-white focus:outline-none sm:py-1.5 sm:text-xs"
            />
            {saveState === 'saving' ? (
              <span className="shrink-0 font-mono text-[10px] font-medium text-[#64748B] uppercase">
                Saving…
              </span>
            ) : saveState === 'saved' ? (
              <span className="shrink-0 font-mono text-[10px] font-medium text-[#1F9D55] uppercase">
                Saved
              </span>
            ) : saveState === 'error' ? (
              <span className="shrink-0 font-mono text-[10px] font-medium text-[#991B1B] uppercase">
                Error
              </span>
            ) : null}
          </div>

          {/* Compact AI Adjust Row + INDOOR / OUTDOOR Toggle */}
          <form onSubmit={handleAiAdjust} className="mt-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <div
                role="group"
                aria-label="Workout environment"
                className="inline-flex h-9 shrink-0 overflow-hidden rounded-md border border-[#E1E5EB] bg-white sm:h-8"
              >
                {(['outdoor', 'indoor'] as const).map((env, idx) => (
                  <button
                    key={env}
                    type="button"
                    disabled={isAdjusting}
                    onClick={() =>
                      setEnvOverride({
                        forBase: currentEnvironment,
                        value: env,
                      })
                    }
                    className={`px-2.5 font-mono text-[11px] font-semibold uppercase transition sm:px-2 sm:text-[10px] ${
                      idx === 0 ? 'border-r border-[#E1E5EB]' : ''
                    } ${
                      adjustEnvironment === env
                        ? 'bg-[#132238] text-white'
                        : 'bg-white text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#1B2733]'
                    }`}
                  >
                    {env === 'outdoor' ? 'OUT' : 'IN'}
                  </button>
                ))}
              </div>

              <input
                type="text"
                disabled={isAdjusting}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder={
                  adjustEnvironment === 'indoor'
                    ? 'Indoor ERG (e.g., 60m max) or leave blank'
                    : currentEnvironment === 'indoor'
                      ? 'Outdoor road (e.g., 3h endurance) or leave blank'
                      : 'AI adjust (e.g., Only 60m today / Legs cooked)'
                }
                aria-label={`AI adjust ${workout.title}`}
                className="min-w-0 flex-1 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3 py-2 text-base font-normal text-[#1B2733] placeholder:text-[#94A3B8] focus:border-[#0077C8] focus:bg-white focus:outline-none disabled:opacity-60 sm:py-1.5 sm:text-xs"
              />
              <button
                type="submit"
                disabled={isAdjusting || !canSubmitAdjust}
                title="Adjust this day with AI"
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-md bg-[#0077C8] px-3 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0062A3] disabled:cursor-not-allowed disabled:bg-[#E2E8F0] disabled:text-[#94A3B8] sm:h-8 sm:px-2.5"
              >
                {isAdjusting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Adjust</span>
              </button>
            </div>
            {adjustError ? (
              <p className="mt-1.5 rounded border border-[#FECACA] bg-[#FEF2F2] px-2 py-1 font-mono text-[11px] font-medium text-[#991B1B]">
                {adjustError}
              </p>
            ) : null}
          </form>
        </>
      )}
    </div>
  );
}
