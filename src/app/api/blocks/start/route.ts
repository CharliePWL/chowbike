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
  generateBlockStartWeek,
  loadWikiCoachingContext,
} from '@/lib/ai/generator';
import { getMondayOfWeek } from '@/lib/dates';
import { isAllowedEmail } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';

export const maxDuration = 60;

interface StartBlockBody {
  startWeek?: string;
  totalWeeks?: number | null;
  availableHours?: number | null;
  unavailableDays?: number[];
  blockGoal?: string;
  environment?: 'indoor' | 'outdoor';
  thinkingMode?: 'low' | 'high';
}

function parseOptionalHours(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  return Math.max(2, Math.min(35, num));
}

function parseOptionalTotalWeeks(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return normalizeBlockTotalWeeks(num, 4);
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

    const body = (await request.json()) as StartBlockBody;
    const startWeek = getMondayOfWeek(body.startWeek);
    const requestedTotalWeeks = parseOptionalTotalWeeks(body.totalWeeks);
    const availableHoursCap = parseOptionalHours(body.availableHours);
    const unavailableArr = [
      ...new Set(
        (Array.isArray(body.unavailableDays) ? body.unavailableDays : [])
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
      ),
    ].sort((a, b) => a - b);
    const unavailableSet = new Set(unavailableArr);
    const blockGoal = (body.blockGoal ?? '').trim();
    const environment = body.environment === 'indoor' ? 'indoor' : 'outdoor';
    const thinkingMode = body.thinkingMode === 'high' ? 'high' : 'low';

    const ctx = await loadWikiCoachingContext({
      supabase,
      userId: user.id,
      referenceWeekStart: startWeek,
    });

    const generated = await generateBlockStartWeek({
      apiKey,
      ctx,
      startWeek,
      totalWeeks: requestedTotalWeeks,
      availableHours: availableHoursCap,
      unavailableSet,
      blockGoal,
      environment,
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

    const blockName = generated.block_name?.trim() || 'Training Block';
    const totalWeeks = requestedTotalWeeks ?? normalizeBlockTotalWeeks(generated.total_weeks, 4);
    const outline = normalizePhaseOutline(
      generated.phase_outline,
      totalWeeks,
      blockGoal || undefined
    );
    const effectiveHours = resolveWeeklyHours({
      availableHoursCap,
      recommendedWeeklyHours: generated.recommended_weekly_hours,
      days: generated.week_1_days ?? [],
      fallbackHours: Number(ctx.activeBlock?.default_hours) || 12,
    });

    const block = await createActiveTrainingBlock({
      supabase,
      userId: user.id,
      name: blockName,
      goal: blockGoal || outline[0]?.focus || null,
      startWeek,
      totalWeeks,
      phaseOutline: outline,
      defaultHours: effectiveHours,
      unavailableDays: unavailableArr,
    });

    const wk1Phase = outline[0]?.phase || 'Build';
    const wk1Focus =
      generated.week_focus?.trim() || outline[0]?.focus || blockGoal || wk1Phase;

    const { week, workouts } = await persistGeneratedWeek({
      supabase,
      weekStart: startWeek,
      title: `${blockName} · Week 1 of ${totalWeeks} (${wk1Phase})`,
      focus: wk1Focus,
      notes: generated.week_notes?.trim() || null,
      blockId: block.id,
      blockName,
      blockWeek: 1,
      blockTotalWeeks: totalWeeks,
      blockPhase: wk1Phase,
      environment,
      days: generated.week_1_days ?? [],
      unavailableSet,
    });

    revalidatePath('/');
    return NextResponse.json({
      block,
      week,
      workouts,
      startWeek,
    });
  } catch (err) {
    console.error('Error starting training block:', err);
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
