import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { persistGeneratedWeek, updateEstimatedFtp } from '@/lib/ai/blockHelpers';
import { formatGeminiError } from '@/lib/ai/gemini';
import {
  generateBlockStartWeek,
  loadWikiCoachingContext,
} from '@/lib/ai/generator';
import { getMondayOfWeek } from '@/lib/dates';
import { isAllowedEmail } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import type { BlockPhaseStep, TrainingBlock } from '@/types/training';

export const maxDuration = 60;

interface StartBlockBody {
  startWeek?: string;
  totalWeeks?: number;
  availableHours?: number;
  unavailableDays?: number[];
  blockGoal?: string;
  environment?: 'indoor' | 'outdoor';
  thinkingMode?: 'low' | 'high';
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
    const totalWeeks = Math.max(
      2,
      Math.min(8, Math.round(Number(body.totalWeeks) || 4))
    );
    const availableHours = Math.max(
      2,
      Math.min(35, Number(body.availableHours) || 16)
    );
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
      totalWeeks,
      availableHours,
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
    const outline: BlockPhaseStep[] = Array.from(
      { length: totalWeeks },
      (_, idx) => {
        const wkNum = idx + 1;
        const found =
          generated.phase_outline?.find((p) => p.week === wkNum) ??
          generated.phase_outline?.[idx];
        return {
          week: wkNum,
          phase:
            found?.phase?.trim() ||
            (wkNum === totalWeeks ? 'Recovery' : wkNum === 1 ? 'Build' : 'Overload'),
          focus:
            found?.focus?.trim() ||
            blockGoal ||
            'Progressive aerobic & threshold development',
        };
      }
    );

    // Mark any prior active block as completed
    await supabase
      .from('training_blocks')
      .update({ status: 'completed' })
      .eq('user_id', user.id)
      .eq('status', 'active');

    const { data: createdBlock, error: blockErr } = await supabase
      .from('training_blocks')
      .insert({
        user_id: user.id,
        name: blockName,
        goal: blockGoal || outline[0]?.focus || null,
        start_week: startWeek,
        total_weeks: totalWeeks,
        current_week: 1,
        phase_outline: outline,
        default_hours: availableHours,
        unavailable_days: unavailableArr,
        status: 'active',
      })
      .select('*')
      .single();

    if (blockErr) {
      throw new Error(blockErr.message);
    }

    const block = createdBlock as TrainingBlock;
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
