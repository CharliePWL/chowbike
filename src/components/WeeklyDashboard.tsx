'use client';

import {
  useOptimistic,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bike,
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileArchive,
  Flag,
  Loader2,
  LogOut,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import {
  clearAllWorkoutsAction,
  swapDaysWorkoutsAction,
} from '@/app/actions/training';
import { signOutAction } from '@/app/login/actions';
import {
  addDays,
  formatDuration,
  formatShortDayDate,
  formatWeekRange,
  getMondayOfWeek,
  getTodayDateString,
} from '@/lib/dates';
import { downloadWeekFitZip } from '@/lib/fit/exportHelpers';
import { parseApiResponse } from '@/lib/http';
import {
  computeWeeklyZoneSplit,
  isExportableWorkout,
} from '@/lib/fit/intervalParser';
import type {
  IntervalsPowerCurveResult,
  IntervalsRideSummary,
} from '@/lib/intervals/client';
import {
  DAYS_OF_WEEK,
  type AthleteProfile,
  type TargetEvent,
  type TrainingBlock,
  type TrainingWeek,
  type Workout,
} from '@/types/training';
import {
  CouncilChatView,
  type CouncilChatMessage,
} from './CouncilChatView';
import { DayCard } from './DayCard';
import { EventCountdownBanner } from './EventCountdownBanner';
import { EventModal } from './EventModal';
import { EventsCalendarView } from './EventsCalendarView';
import { GenerateBlockModal } from './GenerateBlockModal';
import { ProfileView } from './ProfileView';

interface WeeklyDashboardProps {
  weekStart: string;
  week: TrainingWeek | null;
  activeBlock: TrainingBlock | null;
  workouts: Workout[];
  completedRides: IntervalsRideSummary[];
  events: TargetEvent[];
  profile: AthleteProfile;
  powerCurves: IntervalsPowerCurveResult;
  userEmail: string;
}

const emptySubscribe = () => () => {};

export function WeeklyDashboard({
  weekStart,
  week,
  activeBlock,
  workouts,
  completedRides,
  events,
  profile,
  powerCurves,
  userEmail,
}: WeeklyDashboardProps) {
  const router = useRouter();
  const todayStr = useSyncExternalStore(
    emptySubscribe,
    getTodayDateString,
    () => null
  );

  const [activeTab, setActiveTab] = useState<
    'block' | 'events' | 'council' | 'profile'
  >('block');
  const [councilMessages, setCouncilMessages] = useState<CouncilChatMessage[]>(
    []
  );
  const [blockModalMode, setBlockModalMode] = useState<
    'start' | 'next-week' | null
  >(null);
  const [eventModalState, setEventModalState] = useState<{
    open: boolean;
    event: TargetEvent | null;
  }>({ open: false, event: null });
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isPushingIntervals, setIsPushingIntervals] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [draggedDay, setDraggedDay] = useState<number | null>(null);
  const [dropTargetDay, setDropTargetDay] = useState<number | null>(null);
  const [moveSourceDay, setMoveSourceDay] = useState<number | null>(null);
  const [, startSwapTransition] = useTransition();
  const [optimisticWorkouts, applyOptimisticSwap] = useOptimistic(
    workouts,
    (current: Workout[], swap: { fromDay: number; toDay: number }) =>
      current.map((w) => {
        if (w.day_of_week === swap.fromDay) {
          return { ...w, day_of_week: swap.toDay };
        }
        if (w.day_of_week === swap.toDay) {
          return { ...w, day_of_week: swap.fromDay };
        }
        return w;
      })
  );
  const [pushFeedback, setPushFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const ftpWatts = profile.ai_estimated_ftp || 365;
  const prevWeekStart = addDays(weekStart, -7);
  const nextWeekStart = addDays(weekStart, 7);

  const plannedMinutes = workouts.reduce(
    (sum, item) => sum + (item.duration_minutes || 0),
    0
  );
  const checkedMinutes = workouts
    .filter((item) => item.completed)
    .reduce((sum, item) => sum + (item.duration_minutes || 0), 0);
  const syncedMinutes = completedRides.reduce(
    (sum, ride) => sum + (ride.duration_minutes || 0),
    0
  );
  const actualMinutes = syncedMinutes > 0 ? syncedMinutes : checkedMinutes;
  const weeklyTss = Math.round(
    completedRides.reduce((sum, ride) => sum + (ride.training_load_tss || 0), 0)
  );
  const exportableCount = workouts.filter(isExportableWorkout).length;
  const zoneSplit = computeWeeklyZoneSplit(workouts, ftpWatts);

  const canGenerateNextWeek = activeBlock !== null;

  const currentPhaseLabel = activeBlock
    ? activeBlock.phase_outline?.find(
        (p) => p.week === (week?.block_week ?? activeBlock.current_week)
      )?.phase ?? week?.block_phase
    : week?.block_phase;

  const currentWeekStart = todayStr ? getMondayOfWeek(todayStr) : null;
  const weekOffset = currentWeekStart
    ? Math.round(
        (Date.parse(`${weekStart}T00:00:00Z`) -
          Date.parse(`${currentWeekStart}T00:00:00Z`)) /
          (7 * 86_400_000)
      )
    : 0;
  const weekLabel =
    weekOffset === 0
      ? 'Current'
      : weekOffset === 1
        ? 'Next Week'
        : weekOffset === -1
          ? 'Last Week'
          : weekOffset > 1
            ? `In ${weekOffset} Wks`
            : `${Math.abs(weekOffset)} Wks Ago`;

  async function handleExportWeekZip() {
    if (exportableCount === 0 || isExportingZip) return;
    setIsExportingZip(true);
    try {
      await downloadWeekFitZip(weekStart, workouts, ftpWatts);
    } finally {
      setIsExportingZip(false);
    }
  }

  async function handlePushToIntervals() {
    if (exportableCount === 0 || isPushingIntervals) return;
    setIsPushingIntervals(true);
    setPushFeedback(null);
    try {
      const res = await fetch('/api/intervals/push-week', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekStart }),
      });
      const payload = await parseApiResponse<{
        pushedCount?: number;
      }>(res, 'Failed to push week to Intervals.icu');
      setPushFeedback({
        type: 'success',
        message: `Pushed ${payload.pushedCount ?? exportableCount} workouts to Intervals.icu`,
      });
    } catch (err) {
      setPushFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Failed to push week to Intervals.icu.',
      });
    } finally {
      setIsPushingIntervals(false);
    }
  }

  async function handleConfirmClearAll() {
    if (isClearingAll) return;
    setClearError(null);
    setIsClearingAll(true);
    try {
      await clearAllWorkoutsAction();
      setConfirmClearOpen(false);
      setPushFeedback(null);
      router.push('/');
      router.refresh();
    } catch (err) {
      setClearError(
        err instanceof Error ? err.message : 'Failed to clear workouts.'
      );
    } finally {
      setIsClearingAll(false);
    }
  }

  function handleSwapDays(fromDay: number, toDay: number) {
    if (!week?.id || fromDay === toDay) return;
    setMoveSourceDay(null);
    setDraggedDay(null);
    setDropTargetDay(null);

    startSwapTransition(async () => {
      applyOptimisticSwap({ fromDay, toDay });
      try {
        await swapDaysWorkoutsAction({
          weekId: week.id,
          fromDay,
          toDay,
        });
        router.refresh();
      } catch (err) {
        setPushFeedback({
          type: 'error',
          message:
            err instanceof Error ? err.message : 'Failed to swap days.',
        });
      }
    });
  }

  const navItems: Array<{
    id: 'block' | 'events' | 'council' | 'profile';
    label: string;
    mobileLabel: string;
    icon: typeof Calendar;
  }> = [
    { id: 'block', label: 'Calendar', mobileLabel: 'Calendar', icon: Calendar },
    { id: 'events', label: 'Events', mobileLabel: 'Events', icon: Flag },
    { id: 'council', label: 'Council', mobileLabel: 'Council', icon: MessageSquare },
    { id: 'profile', label: 'Profile', mobileLabel: 'Profile', icon: User },
  ];

  return (
    <div className="min-h-dvh bg-[#F2F4F7] text-[#1B2733]">
      {/* TrainingPeaks Deep Navy Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#1E3352] bg-[#132238] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#0077C8] text-white">
              <Bike className="h-4 w-4 stroke-[2]" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-white">
                CHOW
              </span>
              <span className="ml-2 hidden font-mono text-[10px] font-medium tracking-wider text-[#94A3B8] uppercase sm:inline">
                Training Architecture
              </span>
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 rounded-md bg-[#1D314F] p-1 md:inline-flex"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded px-3.5 text-xs font-semibold tracking-wide transition ${
                    active
                      ? 'bg-[#0077C8] text-white shadow-xs'
                      : 'text-[#CBD5E1] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 stroke-[2]" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#1D314F] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#7DD3FC] tabular-nums md:hidden">
              <Zap className="h-3 w-3" />
              {ftpWatts}W
            </span>
            <form action={signOutAction}>
              <button
                type="submit"
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#2C456B] bg-[#1D314F] text-[#CBD5E1] transition hover:bg-[#274066] hover:text-white sm:h-8 sm:w-8"
              >
                <LogOut className="h-3.5 w-3.5 stroke-[2]" />
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3.5 pt-4 pb-24 sm:px-8 sm:py-7 md:pb-10">
        {activeTab === 'profile' ? (
          <ProfileView
            profile={profile}
            powerCurves={powerCurves}
            userEmail={userEmail}
          />
        ) : activeTab === 'council' ? (
          <CouncilChatView
            currentWeekStart={weekStart}
            ftpWatts={ftpWatts}
            messages={councilMessages}
            onMessagesChange={setCouncilMessages}
          />
        ) : activeTab === 'events' ? (
          <EventsCalendarView
            events={events}
            todayStr={todayStr}
            onAddEvent={() => setEventModalState({ open: true, event: null })}
            onEditEvent={(selectedEvent) =>
              setEventModalState({ open: true, event: selectedEvent })
            }
          />
        ) : (
          <>
            <EventCountdownBanner
              events={events}
              todayStr={todayStr}
              onOpenEvents={() => setActiveTab('events')}
            />

            {/* TrainingPeaks Weekly Summary & Controls Card */}
            <section className="mb-4 rounded-lg border border-[#E1E5EB] bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,0.06)] sm:mb-5 sm:p-5">
              {/* Top Row: Week Range + Navigator */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                    <span className="rounded bg-[#132238] px-2.5 py-1 font-semibold text-white uppercase">
                      {formatWeekRange(weekStart)}
                    </span>
                    <span className="hidden items-center gap-1 rounded bg-[#EFF6FF] px-2 py-1 font-semibold text-[#0077C8] tabular-nums md:inline-flex">
                      <Zap className="h-3 w-3" />
                      FTP {ftpWatts}W
                    </span>
                    {zoneSplit ? (
                      <span
                        title={`Weekly zone split — Z1-Z2: ${zoneSplit.lowPct}% · Z3-Z4: ${zoneSplit.moderatePct}% · Z5+: ${zoneSplit.highPct}%`}
                        className="inline-flex items-center gap-1.5"
                        aria-label={`Zone split: Z1-2 ${zoneSplit.lowPct}%, Z3-4 ${zoneSplit.moderatePct}%, Z5+ ${zoneSplit.highPct}%`}
                      >
                        <span className="inline-flex h-3 w-[68px] overflow-hidden rounded-full bg-[#E2E8F0]">
                          <span
                            style={{ width: `${zoneSplit.lowPct}%` }}
                            className="h-full shrink-0 bg-[#38BDF8] transition-[width]"
                          />
                          <span
                            style={{ width: `${zoneSplit.moderatePct}%` }}
                            className="h-full shrink-0 bg-[#F59E0B] transition-[width]"
                          />
                          <span
                            style={{ width: `${zoneSplit.highPct}%` }}
                            className="h-full shrink-0 bg-[#EF4444] transition-[width]"
                          />
                        </span>
                        <span className="font-mono text-[10px] font-semibold text-[#64748B] tabular-nums">
                          {zoneSplit.lowPct}/{zoneSplit.moderatePct}/{zoneSplit.highPct}%
                        </span>
                      </span>
                    ) : null}
                  </div>

                  <h1 className="mt-2.5 text-base font-bold leading-snug tracking-tight text-[#1B2733] sm:text-xl">
                    {activeBlock
                      ? `${activeBlock.name} · Week ${week?.block_week ?? activeBlock.current_week} of ${activeBlock.total_weeks}${currentPhaseLabel ? ` · ${currentPhaseLabel}` : ''}`
                      : week?.title ?? 'No Active Training Block'}
                  </h1>

                  {week?.focus ? (
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                      {week.focus}
                    </p>
                  ) : activeBlock?.goal ? (
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                      {activeBlock.goal}
                    </p>
                  ) : null}
                </div>

                {/* Week Navigator */}
                <div className="inline-flex w-full shrink-0 items-center overflow-hidden rounded-md border border-[#E1E5EB] bg-[#F8FAFC] sm:w-auto">
                  <Link
                    href={`/?week=${prevWeekStart}`}
                    aria-label="Previous week"
                    className="inline-flex h-10 flex-1 items-center justify-center border-r border-[#E1E5EB] text-[#1B2733] transition hover:bg-white sm:h-9 sm:w-9 sm:flex-none"
                  >
                    <ChevronLeft className="h-4 w-4 stroke-[2]" />
                  </Link>
                  {weekOffset === 0 ? (
                    <span className="inline-flex h-10 flex-[2] cursor-default items-center justify-center border-r border-[#E1E5EB] bg-white px-4 font-mono text-[11px] font-semibold text-[#64748B] uppercase select-none sm:h-9 sm:flex-none">
                      {weekLabel}
                    </span>
                  ) : (
                    <Link
                      href="/"
                      title="Return to current week"
                      className="inline-flex h-10 flex-[2] items-center justify-center border-r border-[#E1E5EB] bg-white px-4 font-mono text-[11px] font-semibold text-[#0077C8] uppercase transition hover:bg-[#EFF6FF] sm:h-9 sm:flex-none"
                    >
                      {weekLabel}
                    </Link>
                  )}
                  <Link
                    href={`/?week=${nextWeekStart}`}
                    aria-label="Next week"
                    className="inline-flex h-10 flex-1 items-center justify-center text-[#1B2733] transition hover:bg-white sm:h-9 sm:w-9 sm:flex-none"
                  >
                    <ChevronRight className="h-4 w-4 stroke-[2]" />
                  </Link>
                </div>
              </div>

              {/* TrainingPeaks Weekly Summary Strip */}
              <div className="mt-4 grid grid-cols-3 gap-2 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] p-2.5 sm:gap-4 sm:px-4 sm:py-3">
                <div>
                  <div className="font-mono text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
                    Completed
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-[#1F9D55] tabular-nums sm:text-base">
                    {formatDuration(actualMinutes)}
                  </div>
                  <div className="font-mono text-[10px] text-[#64748B]">
                    {completedRides.length > 0
                      ? `${completedRides.length} ride${completedRides.length === 1 ? '' : 's'} synced`
                      : 'Checked'}
                  </div>
                </div>

                <div className="border-l border-[#E1E5EB] pl-2.5 sm:pl-4">
                  <div className="font-mono text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
                    Planned
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-[#1B2733] tabular-nums sm:text-base">
                    {formatDuration(plannedMinutes)}
                  </div>
                  <div className="font-mono text-[10px] text-[#64748B]">
                    Weekly goal
                  </div>
                </div>

                <div className="border-l border-[#E1E5EB] pl-2.5 sm:pl-4">
                  <div className="font-mono text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
                    Weekly TSS
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-[#0077C8] tabular-nums sm:text-base">
                    {weeklyTss > 0 ? weeklyTss : '--'}
                  </div>
                  <div className="font-mono text-[10px] text-[#64748B]">
                    Intervals.icu
                  </div>
                </div>
              </div>

              {/* Action Buttons (Mobile-optimized layout) */}
              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                {canGenerateNextWeek ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setBlockModalMode('next-week')}
                      className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#0077C8] px-3.5 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0062A3] sm:h-9 sm:flex-none"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        Generate Next Week
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setBlockModalMode('start')}
                      title="Start a new training block"
                      aria-label="Start new training block"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#E1E5EB] bg-[#F8FAFC] text-[#64748B] transition hover:border-[#0077C8] hover:bg-white hover:text-[#1B2733] sm:h-9 sm:w-9"
                    >
                      <RotateCcw className="h-3.5 w-3.5 stroke-[2]" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setBlockModalMode('start')}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#0077C8] px-4 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0062A3] sm:h-9 sm:flex-none"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Start Training Block</span>
                  </button>
                )}

                {exportableCount > 0 ? (
                  <>
                    <button
                      type="button"
                      disabled={isPushingIntervals}
                      onClick={handlePushToIntervals}
                      title="Push active week to Intervals.icu calendar"
                      className="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#132238] bg-[#132238] px-3 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#1E3352] disabled:opacity-50 sm:h-9"
                    >
                      {isPushingIntervals ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3 w-3 stroke-[2]" />
                      )}
                      <span className="hidden sm:inline">Push to Intervals</span>
                      <span className="sm:hidden">Sync</span>
                    </button>

                    <button
                      type="button"
                      disabled={isExportingZip}
                      onClick={handleExportWeekZip}
                      title="Export Week (.ZIP of .FIT files)"
                      className="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3 font-mono text-[11px] font-semibold text-[#1B2733] uppercase transition hover:border-[#0077C8] hover:bg-white disabled:opacity-50 sm:h-9"
                    >
                      {isExportingZip ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileArchive className="h-3.5 w-3.5 text-[#0077C8] stroke-[2]" />
                      )}
                      <span>.ZIP</span>
                    </button>
                  </>
                ) : null}

                {workouts.length > 0 || activeBlock !== null ? (
                  <button
                    type="button"
                    onClick={() => {
                      setClearError(null);
                      setConfirmClearOpen(true);
                    }}
                    title="Clear all workouts"
                    aria-label="Clear all workouts"
                    className="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#E1E5EB] bg-[#F8FAFC] px-3 font-mono text-[11px] font-semibold text-[#64748B] uppercase transition hover:border-[#DC2626] hover:bg-[#FEF2F2] hover:text-[#DC2626] sm:h-9"
                  >
                    <Trash2 className="h-3.5 w-3.5 stroke-[2]" />
                    <span className="hidden sm:inline">Clear All</span>
                  </button>
                ) : null}
              </div>

              {pushFeedback ? (
                <div
                  className={`mt-3 rounded-md border px-3.5 py-2 font-mono text-[11px] font-semibold uppercase ${
                    pushFeedback.type === 'success'
                      ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                      : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  }`}
                >
                  {pushFeedback.message}
                </div>
              ) : null}
            </section>

            {/* Daily TrainingPeaks Cards (Mon-Sun) */}
            <section
              aria-label="Daily training timeline"
              className="grid grid-cols-1 gap-3.5 sm:gap-4 md:grid-cols-2"
            >
              {DAYS_OF_WEEK.map((d) => {
                const dateStr = addDays(weekStart, d.day - 1);
                const dayWorkouts = optimisticWorkouts.filter(
                  (w) => w.day_of_week === d.day
                );
                const dayRides = completedRides.filter(
                  (r) => r.date === dateStr
                );
                const canReorder = Boolean(week?.id) && optimisticWorkouts.length > 0;
                return (
                  <DayCard
                    key={d.day}
                    day={d.day}
                    shortName={d.short}
                    fullName={d.full}
                    dateStr={dateStr}
                    isToday={todayStr === dateStr}
                    workouts={dayWorkouts}
                    completedRides={dayRides}
                    ftpWatts={ftpWatts}
                    weekEnvironment={week?.environment ?? 'outdoor'}
                    canReorder={canReorder}
                    isDragging={draggedDay === d.day}
                    isDropTarget={
                      draggedDay !== null &&
                      draggedDay !== d.day &&
                      dropTargetDay === d.day
                    }
                    onDragStartDay={(day) => {
                      setDraggedDay(day);
                      setDropTargetDay(null);
                    }}
                    onDragEndDay={() => {
                      setDraggedDay(null);
                      setDropTargetDay(null);
                    }}
                    onDragOverDay={(day) => {
                      if (draggedDay !== null && draggedDay !== day) {
                        setDropTargetDay(day);
                      }
                    }}
                    onDropOnDay={(toDay) => {
                      if (draggedDay !== null && draggedDay !== toDay) {
                        handleSwapDays(draggedDay, toDay);
                      }
                      setDraggedDay(null);
                      setDropTargetDay(null);
                    }}
                    onRequestMoveDay={(day) => setMoveSourceDay(day)}
                  />
                );
              })}
            </section>
          </>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (iPhone / Android PWA optimized) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E1E5EB] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="grid grid-cols-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition ${
                  active ? 'text-[#0077C8]' : 'text-[#64748B]'
                }`}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-0.5 w-10 rounded-full bg-[#0077C8]"
                  />
                ) : null}
                <Icon className="h-5 w-5 stroke-[2]" />
                <span>{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {blockModalMode ? (
        <GenerateBlockModal
          mode={blockModalMode}
          currentWeekStart={weekStart}
          activeBlock={activeBlock}
          onGenerated={(targetWk) => {
            setBlockModalMode(null);
            if (targetWk !== weekStart) {
              router.push(`/?week=${targetWk}`);
            }
            router.refresh();
          }}
          onClose={() => setBlockModalMode(null)}
        />
      ) : null}

      {eventModalState.open ? (
        <EventModal
          event={eventModalState.event}
          onClose={() => setEventModalState({ open: false, event: null })}
        />
      ) : null}

      {moveSourceDay !== null ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Move or swap day"
        >
          <div className="w-full max-w-md rounded-t-xl border border-[#E1E5EB] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-lg sm:p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[#E1E5EB] pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#EFF6FF] text-[#0077C8]">
                  <ArrowLeftRight className="h-4 w-4 stroke-[2]" />
                </div>
                <div>
                  <h2 className="text-base font-bold tracking-tight text-[#1B2733]">
                    Swap{' '}
                    {DAYS_OF_WEEK.find((d) => d.day === moveSourceDay)?.full ??
                      'Day'}
                  </h2>
                  <p className="font-mono text-[11px] text-[#64748B]">
                    Tap a target day to swap sessions
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoveSourceDay(null)}
                aria-label="Close move day picker"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E1E5EB] bg-[#F8FAFC] text-[#64748B] hover:text-[#1B2733]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {DAYS_OF_WEEK.map((d) => {
                const isSource = d.day === moveSourceDay;
                const targetWorkouts = optimisticWorkouts.filter(
                  (w) => w.day_of_week === d.day
                );
                const summary =
                  targetWorkouts.length > 0
                    ? targetWorkouts
                        .map((w) =>
                          w.duration_minutes > 0
                            ? `${w.title} (${formatDuration(w.duration_minutes)})`
                            : w.title
                        )
                        .join(', ')
                    : 'No session scheduled';
                const targetDateStr = addDays(weekStart, d.day - 1);

                return (
                  <button
                    key={d.day}
                    type="button"
                    disabled={isSource}
                    onClick={() => handleSwapDays(moveSourceDay, d.day)}
                    className={`flex w-full items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-left transition ${
                      isSource
                        ? 'cursor-default border-[#0077C8] bg-[#EFF6FF] text-[#0077C8]'
                        : 'border-[#E1E5EB] bg-[#F8FAFC] text-[#1B2733] hover:border-[#0077C8] hover:bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold uppercase">
                          {d.short}
                        </span>
                        <span className="font-mono text-[11px] text-[#64748B]">
                          {formatShortDayDate(targetDateStr)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[#334155]">
                        {summary}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] font-semibold uppercase">
                      {isSource ? 'Selected' : 'Swap'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {confirmClearOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm clear all workouts"
        >
          <div className="w-full max-w-md rounded-t-xl border border-[#E1E5EB] bg-white p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-lg sm:pb-6">
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-[#E1E5EB] pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#FEF2F2] text-[#DC2626]">
                  <AlertTriangle className="h-4.5 w-4.5 stroke-[2]" />
                </div>
                <div>
                  <h2 className="text-base font-bold tracking-tight text-[#1B2733]">
                    Clear All Workouts?
                  </h2>
                  <p className="font-mono text-[11px] text-[#64748B] uppercase">
                    This action cannot be undone
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isClearingAll}
                onClick={() => setConfirmClearOpen(false)}
                aria-label="Close confirmation dialog"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E1E5EB] bg-[#F8FAFC] text-[#64748B] transition hover:text-[#1B2733] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-sm leading-relaxed text-[#334155]">
              Are you sure you want to delete all scheduled workouts across every
              week and reset your current training block? Your athlete profile,
              FTP, and target events will stay untouched.
            </p>

            {clearError ? (
              <div className="mt-4 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 font-mono text-xs font-medium text-[#991B1B]">
                {clearError}
              </div>
            ) : null}

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#E1E5EB] pt-4">
              <button
                type="button"
                disabled={isClearingAll}
                onClick={() => setConfirmClearOpen(false)}
                className="h-10 rounded-md border border-[#CBD5E1] bg-white px-4 font-mono text-[11px] font-semibold text-[#1B2733] uppercase transition hover:bg-[#F8FAFC] disabled:opacity-50 sm:h-9"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearingAll}
                onClick={handleConfirmClearAll}
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#DC2626] px-4 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#B91C1C] disabled:opacity-60 sm:h-9"
              >
                {isClearingAll ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Clearing…
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    Yes, Clear All
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
