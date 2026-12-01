import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import {
  createActiveTrainingBlock,
  normalizeBlockTotalWeeks,
  normalizePhaseOutline,
  persistGeneratedWeek,
  resolveWeeklyHours,
  updateEstimatedFtp,
} from '@/lib/ai/blockHelpers';
import { formatGeminiError } from '@/lib/ai/gemini';
import {
  generateBlockNextWeek,
  loadWikiCoachingContext,
} from '@/lib/ai/generator';
import { addDays } from '@/lib/dates';
import { isAllowedEmail } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import type { TrainingBlock } from '@/types/training';

export const maxDuration = 60;

interface NextWeekBody {
  blockId?: string;
  availableHours?: number | null;
  unavailableDays?: number[];
  checkInNotes?: string;
  environment?: 'indoor' | 'outdoor';
  thinkingMode?: 'low' | 'high';
}

function parseOptionalHours(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  return Math.max(2, Math.min(35, num));
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !isAllowedEmail(user.email)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured on the server.' },
        { status: 500 }
      );
    }

    const body = (await request.json()) as NextWeekBody;
    let blockQuery = supabase
      .from('training_blocks')
      .select('*')
      .eq('user_id', user.id);

    if (body.blockId) {
      blockQuery = blockQuery.eq('id', body.blockId);
    } else {
      blockQuery = blockQuery
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1);
    }

    const { data: blockData, error: blockLookupErr } =
      await blockQuery.maybeSingle();
    if (blockLookupErr) throw new Error(blockLookupErr.message);
    if (!blockData) {
      return NextResponse.json(
        { error: 'No active training block found. Start a new block first.' },
        { status: 404 }
      );
    }

    const block = blockData as TrainingBlock;
    const nextWeekNumber = block.current_week + 1;
    const nextWeekStart = addDays(block.start_week, (nextWeekNumber - 1) * 7);

    const availableHoursCap = parseOptionalHours(body.availableHours);
    const unavailableArr = (
      Array.isArray(body.unavailableDays)
        ? body.unavailableDays
        : block.unavailable_days ?? []
    )
      .map((d) => Number(d))
      .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
    const unavailableSet = new Set(unavailableArr);
    const checkInNotes = (body.checkInNotes ?? '').trim();
    const environment = body.environment === 'indoor' ? 'indoor' : 'outdoor';
    const thinkingMode = body.thinkingMode === 'high' ? 'high' : 'low';

    const [ctx, { data: blockWeeksRows }] = await Promise.all([
      loadWikiCoachingContext({
        supabase,
        userId: user.id,
        referenceWeekStart: nextWeekStart,
        activeBlockId: block.id,
      }),
      supabase
        .from('training_weeks')
        .select('id, week_start, title, focus, notes, block_week, block_phase')
        .eq('block_id', block.id)
        .order('week_start', { ascending: true }),
    ]);

    let blockExecutionHistory: Array<Record<string, unknown>> = [];
    if (blockWeeksRows && blockWeeksRows.length > 0) {
      const wkIds = blockWeeksRows.map((w) => w.id);
      const { data: wkWorkouts } = await supabase
        .from('workouts')
        .select(
          'week_id, day_of_week, title, duration_minutes, zone, intervals, completed, notes, environment'
        )
        .in('week_id', wkIds)
        .order('day_of_week', { ascending: true });

      const wkMap = new Map(blockWeeksRows.map((w) => [w.id, w]));
      blockExecutionHistory = (wkWorkouts ?? []).map((w) => {
        const wk = wkMap.get(w.week_id);
        return {
          block_week: wk?.block_week ?? null,
          week_start: wk?.week_start ?? null,
          phase: wk?.block_phase ?? null,
          day_of_week: w.day_of_week,
          title: w.title,
          duration_minutes: w.duration_minutes,
          zone: w.zone,
          intervals: w.intervals,
          environment: w.environment ?? 'outdoor',
          status: w.completed ? 'COMPLETED' : 'SKIPPED_OR_INCOMPLETE',
          notes: w.notes,
        };
      });
    }

    const plannedOutlineStep =
      block.phase_outline?.find((p) => p.week === nextWeekNumber) ??
      block.phase_outline?.[nextWeekNumber - 1];
    const targetPhase =
      plannedOutlineStep?.phase ||
      (nextWeekNumber === block.total_weeks ? 'Recovery' : 'Overload');
    const targetOutlineFocus =
      plannedOutlineStep?.focus || block.goal || targetPhase;

    const generated = await generateBlockNextWeek({
      apiKey,
      ctx,
      block,
      nextWeekNumber,
      nextWeekStart,
      availableHours: availableHoursCap,
      unavailableSet,
      checkInNotes,
      environment,
      blockExecutionHistory,
      thinkingMode,
    });

    await updateEstimatedFtp({
      supabase,
      userId: user.id,
      profileRow: ctx.profileRow,
      estimatedFtp: generated.estimated_ftp_watts,
      rationale: generated.ftp_rationale,
      estimatedPowerCurve: generated.estimated_power_curve,
    });

    const effectiveHours = resolveWeeklyHours({
      availableHoursCap,
      recommendedWeeklyHours: generated.recommended_weekly_hours,
      days: generated.days ?? [],
      fallbackHours: Number(block.default_hours) || 12,
    });

    // If Chow Brain decided to start a new block here, transition cleanly
    if (generated.should_start_new_block && generated.new_block_name?.trim()) {
      const newBlockName = generated.new_block_name.trim();
      const newTotalWeeks = normalizeBlockTotalWeeks(
        generated.new_block_total_weeks,
        4
      );
      const newOutline = normalizePhaseOutline(
        generated.new_block_phase_outline,
        newTotalWeeks,
        generated.adapted_focus?.trim() || targetOutlineFocus
      );

      const newBlock = await createActiveTrainingBlock({
        supabase,
        userId: user.id,
        name: newBlockName,
        goal:
          generated.adapted_focus?.trim() ||
          newOutline[0]?.focus ||
          block.goal ||
          null,
        startWeek: nextWeekStart,
        totalWeeks: newTotalWeeks,
        phaseOutline: newOutline,
        defaultHours: effectiveHours,
        unavailableDays: unavailableArr,
      });

      const wk1Phase = newOutline[0]?.phase || 'Build';
      const { week, workouts } = await persistGeneratedWeek({
        supabase,
        weekStart: nextWeekStart,
        title: `${newBlockName} · Week 1 of ${newTotalWeeks} (${wk1Phase})`,
        focus:
          generated.adapted_focus?.trim() ||
          newOutline[0]?.focus ||
          targetOutlineFocus,
        notes: generated.week_notes?.trim() || null,
        blockId: newBlock.id,
        blockName: newBlockName,
        blockWeek: 1,
        blockTotalWeeks: newTotalWeeks,
        blockPhase: wk1Phase,
        environment,
        days: generated.days ?? [],
        unavailableSet,
      });

      revalidatePath('/');
      return NextResponse.json({
        block: newBlock,
        week,
        workouts,
        weekStart: nextWeekStart,
        intervalsRidesCount: ctx.intervalsResult.rides.length,
      });
    }

    const freshPhase = generated.week_phase?.trim() || targetPhase;
    const effectiveTotalWeeks = Math.max(block.total_weeks, nextWeekNumber);

    const { week, workouts } = await persistGeneratedWeek({
      supabase,
      weekStart: nextWeekStart,
      title: `${block.name} · Week ${nextWeekNumber} of ${effectiveTotalWeeks} (${freshPhase})`,
      focus: generated.adapted_focus?.trim() || targetOutlineFocus,
      notes: generated.week_notes?.trim() || null,
      blockId: block.id,
      blockName: block.name,
      blockWeek: nextWeekNumber,
      blockTotalWeeks: effectiveTotalWeeks,
      blockPhase: freshPhase,
      environment,
      days: generated.days ?? [],
      unavailableSet,
    });

    const { data: updatedBlock, error: updBlockErr } = await supabase
      .from('training_blocks')
      .update({
        current_week: nextWeekNumber,
        total_weeks: effectiveTotalWeeks,
        default_hours: effectiveHours,
        unavailable_days: unavailableArr,
      })
      .eq('id', block.id)
      .select('*')
      .single();

    if (updBlockErr) throw new Error(updBlockErr.message);

    revalidatePath('/');
    return NextResponse.json({
      block: updatedBlock,
      week,
      workouts,
      weekStart: nextWeekStart,
      intervalsRidesCount: ctx.intervalsResult.rides.length,
    });
  } catch (err) {
    console.error('Error generating next block week:', err);
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
