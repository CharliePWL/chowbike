import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { normalizeZone } from '@/lib/ai/blockHelpers';
import { formatGeminiError } from '@/lib/ai/gemini';
import {
  generateAdjustedWorkout,
  loadWikiCoachingContext,
} from '@/lib/ai/generator';
import { isAllowedEmail } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import type { TrainingWeek, Workout } from '@/types/training';

export const maxDuration = 60;

interface AdjustWorkoutBody {
  workoutId?: string;
  instruction?: string;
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

    const body = (await request.json()) as AdjustWorkoutBody;
    const workoutId = body.workoutId?.trim();
    const environment = body.environment === 'indoor' ? 'indoor' : 'outdoor';
    const thinkingMode = body.thinkingMode === 'high' ? 'high' : 'low';
    const rawInstruction = body.instruction?.trim() ?? '';

    if (!workoutId) {
      return NextResponse.json(
        { error: 'workoutId is required.' },
        { status: 400 }
      );
    }

    const { data: targetData, error: targetErr } = await supabase
      .from('workouts')
      .select('*')
      .eq('id', workoutId)
      .single();

    if (targetErr || !targetData) {
      return NextResponse.json(
        { error: 'Workout not found.' },
        { status: 404 }
      );
    }
    const targetWorkout = targetData as Workout;
    const currentWorkoutEnv = targetWorkout.environment ?? 'outdoor';
    const instruction =
      rawInstruction ||
      (environment === 'indoor'
        ? 'Convert this session to an indoor ERG trainer workout.'
        : currentWorkoutEnv === 'indoor'
          ? 'Convert this indoor session into an outdoor road workout matching the block phase and coach style.'
          : '');

    if (!instruction) {
      return NextResponse.json(
        { error: 'Please enter how you want to adjust this workout.' },
        { status: 400 }
      );
    }

    const [{ data: weekData }, { data: weekWorkouts }] = await Promise.all([
      supabase
        .from('training_weeks')
        .select('*')
        .eq('id', targetWorkout.week_id)
        .maybeSingle(),
      supabase
        .from('workouts')
        .select('*')
        .eq('week_id', targetWorkout.week_id)
        .order('day_of_week', { ascending: true })
        .order('sort_order', { ascending: true }),
    ]);

    const referenceWeekStart =
      (weekData as TrainingWeek | null)?.week_start ??
      new Date().toISOString().slice(0, 10);

    const ctx = await loadWikiCoachingContext({
      supabase,
      userId: user.id,
      referenceWeekStart,
      activeBlockId: (weekData as TrainingWeek | null)?.block_id ?? null,
    });

    const adjusted = await generateAdjustedWorkout({
      apiKey,
      ctx,
      weekData: (weekData as Partial<TrainingWeek> | null) ?? null,
      weekWorkouts: (weekWorkouts as Workout[] | null) ?? [],
      targetWorkout,
      instruction,
      environment,
      thinkingMode,
    });

    const durationMinutes = Math.max(
      0,
      Math.min(720, Math.round(Number(adjusted.duration_minutes) || 0))
    );
    const zone = normalizeZone(adjusted.zone ?? 'Z2', durationMinutes);
    const cleanTitle =
      adjusted.title?.trim() ||
      (zone === 'Rest' ? 'Rest Day' : targetWorkout.title);
    const cleanIntervals =
      adjusted.intervals?.trim() ||
      adjusted.coach_description?.trim() ||
      (zone === 'Rest' ? 'Rest day · off the bike' : null);
    const cleanNotes = adjusted.notes?.trim() || null;

    const { data: updated, error: updateErr } = await supabase
      .from('workouts')
      .update({
        title: cleanTitle,
        duration_minutes: zone === 'Rest' ? 0 : durationMinutes,
        zone,
        intervals: cleanIntervals,
        notes: cleanNotes,
        environment,
      })
      .eq('id', targetWorkout.id)
      .select('*')
      .single();

    if (updateErr) {
      throw new Error(updateErr.message);
    }

    revalidatePath('/');
    return NextResponse.json({ workout: updated as Workout });
  } catch (err) {
    console.error('Error adjusting workout with AI:', err);
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
