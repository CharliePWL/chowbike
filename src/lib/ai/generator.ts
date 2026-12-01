import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DAY_ITEM_SCHEMA,
  ESTIMATED_POWER_CURVE_SCHEMA,
  formatEstimatedPowerCurvePromptSection,
  formatUnavailableDays,
  type GeneratedDayItem,
} from '@/lib/ai/blockHelpers';
import { generateStructuredJson, type AiThinkingMode } from '@/lib/ai/gemini';
import { addDays } from '@/lib/dates';
import {
  fetchIntervalsPowerCurves,
  fetchRecentIntervalsRides,
  fetchRecentIntervalsWellness,
  formatIntervalsPowerCurveSection,
  formatIntervalsPromptSection,
  formatIntervalsWellnessSection,
} from '@/lib/intervals/client';
import {
  DAYS_OF_WEEK,
  type AthleteProfile,
  type BlockPhaseStep,
  type EstimatedPowerCurve,
  type TargetEvent,
  type TrainingBlock,
  type TrainingWeek,
  type Workout,
  type WorkoutEnvironment,
} from '@/types/training';

export interface WikiPagePromptRow {
  slug: string;
  folder: string;
  title: string;
  doc_type: string;
  content: string;
}

export interface RecentWeekContextItem {
  week_start: string;
  title: string;
  focus: string | null;
  notes: string | null;
  block_id: string | null;
  block_name: string | null;
  block_week: number | null;
  block_total_weeks: number | null;
  block_phase: string | null;
  environment: WorkoutEnvironment | null;
  workouts: Array<{
    day_of_week: number;
    sort_order: number;
    title: string;
    duration_minutes: number;
    zone: string;
    intervals: string | null;
    completed: boolean;
    notes: string | null;
    environment: WorkoutEnvironment | null;
  }>;
}

export interface WikiCoachingContext {
  wikiPages: WikiPagePromptRow[];
  coachingBrainMarkdown: string;
  profileRow: AthleteProfile | null;
  currentFtp: number;
  activeBlock: TrainingBlock | null;
  upcomingEvents: Pick<
    TargetEvent,
    'name' | 'event_date' | 'priority' | 'event_type' | 'notes'
  >[];
  recentWeeks: RecentWeekContextItem[];
  intervalsResult: Awaited<ReturnType<typeof fetchRecentIntervalsRides>>;
  wellnessResult: Awaited<ReturnType<typeof fetchRecentIntervalsWellness>>;
  powerCurvesResult: Awaited<ReturnType<typeof fetchIntervalsPowerCurves>>;
}

export interface StartBlockGenerationResult {
  estimated_ftp_watts: number;
  ftp_rationale: string;
  estimated_power_curve: Partial<EstimatedPowerCurve>;
  block_name: string;
  total_weeks: number;
  recommended_weekly_hours: number;
  phase_outline: BlockPhaseStep[];
  week_focus: string;
  week_notes: string;
  week_1_days: GeneratedDayItem[];
}

export interface NextWeekGenerationResult {
  estimated_ftp_watts: number;
  ftp_rationale: string;
  estimated_power_curve: Partial<EstimatedPowerCurve>;
  recommended_weekly_hours: number;
  week_phase: string;
  should_start_new_block: boolean;
  new_block_name?: string;
  new_block_total_weeks?: number;
  new_block_phase_outline?: BlockPhaseStep[];
  adapted_focus: string;
  week_notes: string;
  days: GeneratedDayItem[];
}

export interface CouncilChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface CouncilChatReply {
  answer: string;
  coaches_consulted: string[];
  wiki_pages_used: string[];
  suggested_followups: string[];
}

const PHASE_OUTLINE_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    week: { type: Type.INTEGER },
    phase: {
      type: Type.STRING,
      description:
        'Single-word phase label: Base, Build, Overload, Peak, Taper, or Recovery.',
    },
    focus: {
      type: Type.STRING,
      description: 'Brief 1-line focus for this week.',
    },
  },
  required: ['week', 'phase', 'focus'],
};

const START_BLOCK_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    estimated_ftp_watts: {
      type: Type.INTEGER,
      description: 'Updated AI-estimated FTP in Watts derived from live telemetry.',
    },
    ftp_rationale: {
      type: Type.STRING,
      description: 'Short 1-sentence rationale for the estimated FTP in Watts.',
    },
    estimated_power_curve: ESTIMATED_POWER_CURVE_SCHEMA,
    block_name: {
      type: Type.STRING,
      description:
        'Short descriptive block name reflecting the wiki-selected focus, e.g. "Build Block" or "Classics Durability Block".',
    },
    total_weeks: {
      type: Type.INTEGER,
      description:
        'Total number of weeks in this block (integer 2 to 6) decided from Chow Brain periodization, race timeline, and athlete readiness.',
    },
    recommended_weekly_hours: {
      type: Type.NUMBER,
      description:
        'Target weekly training hours decided from Chow Brain wiki & readiness (or matching the time-crunch cap when provided).',
    },
    phase_outline: {
      type: Type.ARRAY,
      description: 'High-level phase outline for each week in the block (length must equal total_weeks).',
      items: PHASE_OUTLINE_ITEM_SCHEMA,
    },
    week_focus: {
      type: Type.STRING,
      description: 'Concise 1-line physiological & execution focus for Week 1.',
    },
    week_notes: {
      type: Type.STRING,
      description:
        'Concise 1-2 sentence Roundtable coach attribution & rationale for Week 1 (#1 Craig, #2 Nathan, and Tier 3 specialists used).',
    },
    week_1_days: {
      type: Type.ARRAY,
      description: 'Exactly 7 daily workouts for Week 1 (Monday=1 through Sunday=7).',
      items: DAY_ITEM_SCHEMA,
    },
  },
  required: [
    'estimated_ftp_watts',
    'ftp_rationale',
    'estimated_power_curve',
    'block_name',
    'total_weeks',
    'recommended_weekly_hours',
    'phase_outline',
    'week_focus',
    'week_notes',
    'week_1_days',
  ],
};

const NEXT_WEEK_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    estimated_ftp_watts: {
      type: Type.INTEGER,
      description: 'Updated AI-estimated FTP in Watts.',
    },
    ftp_rationale: {
      type: Type.STRING,
      description: 'Short 1-sentence rationale for the updated FTP estimate.',
    },
    estimated_power_curve: ESTIMATED_POWER_CURVE_SCHEMA,
    recommended_weekly_hours: {
      type: Type.NUMBER,
      description:
        'Target weekly training hours evaluated fresh from Chow Brain for this week (or <= manual time-crunch cap if set).',
    },
    week_phase: {
      type: Type.STRING,
      description:
        'Single-word phase label chosen fresh for this week from wiki + live readiness: Base, Build, Overload, Peak, Taper, or Recovery.',
    },
    should_start_new_block: {
      type: Type.BOOLEAN,
      description:
        'Set true if Chow Brain determines from fresh wiki + live data that a new training block should start this week (e.g. phase shift, race pivot, or recovery reset) instead of continuing the prior wave.',
    },
    new_block_name: {
      type: Type.STRING,
      description: 'Required when should_start_new_block is true: short name for the new block.',
    },
    new_block_total_weeks: {
      type: Type.INTEGER,
      description: 'Required when should_start_new_block is true: integer 2 to 6 weeks.',
    },
    new_block_phase_outline: {
      type: Type.ARRAY,
      description: 'Required when should_start_new_block is true: outline entries matching new_block_total_weeks.',
      items: PHASE_OUTLINE_ITEM_SCHEMA,
    },
    adapted_focus: {
      type: Type.STRING,
      description:
        'Concise 1-line focus describing what this week targets based on fresh wiki + live data.',
    },
    week_notes: {
      type: Type.STRING,
      description:
        'Concise 1-2 sentence Roundtable coach attribution & rationale explaining how #1 Craig, #2 Nathan, and Tier 3 specialists designed this week.',
    },
    days: {
      type: Type.ARRAY,
      description: 'Exactly 7 daily workouts (Monday=1 through Sunday=7).',
      items: DAY_ITEM_SCHEMA,
    },
  },
  required: [
    'estimated_ftp_watts',
    'ftp_rationale',
    'estimated_power_curve',
    'recommended_weekly_hours',
    'week_phase',
    'should_start_new_block',
    'adapted_focus',
    'week_notes',
    'days',
  ],
};

function buildEnvironmentInstruction(
  environment: WorkoutEnvironment,
  singleSession = false
): string {
  if (environment === 'indoor') {
    return singleSession
      ? 'INDOOR ERG MODE OVERRIDE: Cap duration appropriately for an indoor trainer (typically 45-90m), strip outdoor climb/terrain/group cues, and write steady ERG-friendly target Watts and clear rest blocks.'
      : 'INDOOR ERG MODE OVERRIDE: Scale trainer session durations realistically (typically 45-90m per ride, fitting within weekly available hours or lower if prudent), strip all outdoor/uphill/terrain cues, and format every ride cleanly for ERG mode with explicit Watt targets and rest blocks.';
  }
  return singleSession
    ? 'OUTDOOR EXECUTION: Keep outdoor road/gravel pacing and duration natural to the block phase, applying solo key-interval discipline (#1 Craig) or group craft (#2 Nathan) as appropriate.'
    : 'OUTDOOR EXECUTION & DURABILITY: Keep outdoor road/gravel cues natural (#2 Nathan 80/20 -> 70/30 gravel/road balance where fitting). On longer Build, Overload, or Peak endurance rides (>= 2h30), selectively include kilojoule-anchored durability work (e.g. "3h30 endurance at 230-255W, after 2,000 kJ do 2x15\' at 330-350W with 5m rest") when recovery budget allows.';
}

function buildRoundtableGovernanceSection(): string {
  return `=== CHOW BRAIN ROUNDTABLE GOVERNANCE & LIVE DATA GROUND TRUTH ===
1. COACHING HIERARCHY (from syntheses/Coaching Hierarchy & Framework and Stages 1-4 of syntheses/Multi-Coach Workout Generation Plan):
   - #1 CORE / HEAD COACH — CRAIG UPTON (Highest Priority): Sets macro weekly boundaries, Digestible Training Load ceiling, Diagnostics-First power calibration, phase progression (durability/threshold before heavy anaerobic repeatability unless race demands sharpening), solo execution on key overload/threshold/VO2 sessions, and glycogen/sleep resets after heavy multi-day blocks.
   - #2 DEPUTY PRIORITY (under Craig) — NATHAN HAAS: Outranks Tier 3 specialists on sustainability ("Cup of Water"), life/travel stress modulation, no guilt-stacking missed intervals, 80/20 -> 70/30 gravel/road surface balance outdoors, 50% initial heat-session intensity caps + sodium/hydration awareness, and structured group/paceline/skill craft on non-interval slots.
   - EQUAL TIER 3 SPECIALISTS — LARS SKJØNNHAUG HOLM (#3) & MICHEL GEERINCK (#4), PLUS NON-COACH REFERENCE LIBRARY (syntheses/Pro Cycling Reference Workouts):
     * #3 Lars: Norwegian Lavterskel (2.0-2.5 mmol/L sub-threshold), 97-98% VO2max repeatability, -3-5% HR-drift/watts auto-regulation, 90-150 g/h carb gut training on heavy race-prep days, >39.0C heat blocks only when budgeted.
     * #4 Michel: INSCYD metabolic balance (VO2max vs VLa_max & FatMax), low-cadence Z3 Torque-Tempo (55-65rpm), 1m/3m lactate shuttle over-unders, Classics 30/15s or 40/20s, aero-posture threshold (W/CdA), max 2 consecutive Z4/Z5 days, gentler 38.5-38.8C CORE heat.
     * Pro Cycling Reference Workouts: Unattributed %FTP interval templates ONLY—vet every selected template through #1 Craig and #2 Nathan and translate 100% into live calibrated absolute Watts.
2. LIVE CHOWBIKE DATA IS GROUND TRUTH OVER HISTORICAL LOGS:
   - Static watt numbers or volume blocks inside historical wiki files (including 2025/2026 logs) MUST NEVER override live Supabase data.
   - Always treat live athlete_profile (ai_estimated_ftp, estimated_power_curve, weight_kg, current_power_data), live target_events, recent training_weeks/workouts (completion, load, notes), and Intervals.icu telemetry (rides, CTL/ATL/TSB/ramp rate, 42d/season PDC) as authoritative truth, evaluated fresh every generation against the compiled wiki.
   - Never lock weekly hours or phase selection to stale Week-1 presets; always respect the current request's unavailable days (MUST be Rest: duration_minutes=0, zone="Rest", intervals="Rest day · off the bike") and optional hours cap if given.
3. POWER CALIBRATION & INTERVAL FORMATTING:
   - Calibrate 5s/1m anaerobic efforts, 5m VO2max efforts, and 20m/60m/FTP efforts directly from live estimated_ftp_watts + estimated_power_curve + Intervals.icu PDC peaks and fractional utilization (if FTP/5m >= 80-82%, prioritize VO2max ceiling; if < 78%, prioritize Threshold/Sweet Spot durability).
   - NEVER write "%FTP" or "% FTP" anywhere. Express every session in clean, parser-friendly ABSOLUTE WATTS coach text in the "intervals" field (e.g. "20m warmup. Main set: 3x12m over-unders (2m at 320W / 1m at 260W) with 5m rest at 150W. 15m cooldown.", "3h endurance at 230-255W", or "Rest day · off the bike").
4. CONCISE COACH ATTRIBUTION IN "notes":
   - Every week's "week_notes" and every workout's "notes" MUST briefly cite the contributing coaches and physiological/execution rationale (e.g., "[Craig + Michel] Solo 1m/3m shuttles; protect easy Z2 tomorrow; fuel 75g/h." or "[Nathan] Cup-of-Water load trim after high fatigue; group coffee spin.").`;
}

function formatRecentWeeksPromptSection(
  recentWeeks: RecentWeekContextItem[]
): string {
  if (recentWeeks.length === 0) {
    return 'No recent weeks stored in chowbike yet.';
  }
  return JSON.stringify(recentWeeks, null, 2);
}

/**
 * Loads the compiled coaching brain from public.wiki_pages alongside live
 * chowbike tables and Intervals.icu telemetry on the server.
 */
export async function loadWikiCoachingContext(params: {
  supabase: SupabaseClient;
  userId: string;
  referenceWeekStart: string;
  activeBlockId?: string | null;
}): Promise<WikiCoachingContext> {
  const { supabase, userId, referenceWeekStart, activeBlockId } = params;

  const blockQuery = activeBlockId
    ? supabase
        .from('training_blocks')
        .select(
          'id, user_id, name, goal, start_week, total_weeks, current_week, phase_outline, default_hours, unavailable_days, status, created_at, updated_at'
        )
        .eq('user_id', userId)
        .eq('id', activeBlockId)
        .maybeSingle()
    : supabase
        .from('training_blocks')
        .select(
          'id, user_id, name, goal, start_week, total_weeks, current_week, phase_outline, default_hours, unavailable_days, status, created_at, updated_at'
        )
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

  const [
    wikiRes,
    profileRes,
    blockRes,
    eventsRes,
    recentWeeksRes,
    intervalsResult,
    wellnessResult,
    powerCurvesResult,
  ] = await Promise.all([
    supabase
      .from('wiki_pages')
      .select('slug, folder, title, doc_type, content')
      .eq('include_in_prompt', true)
      .order('folder', { ascending: true })
      .order('slug', { ascending: true }),
    supabase
      .from('athlete_profile')
      .select(
        'user_id, age, weight_kg, current_power_data, ai_estimated_ftp, ftp_rationale, estimated_power_curve, ftp_updated_at, created_at, updated_at'
      )
      .eq('user_id', userId)
      .maybeSingle(),
    blockQuery,
    supabase
      .from('target_events')
      .select('name, event_date, priority, event_type, notes')
      .gte('event_date', addDays(referenceWeekStart, -7))
      .order('event_date', { ascending: true })
      .limit(12),
    supabase
      .from('training_weeks')
      .select(
        'id, week_start, title, focus, notes, block_id, block_name, block_week, block_total_weeks, block_phase, environment'
      )
      .gte('week_start', addDays(referenceWeekStart, -28))
      .lte('week_start', addDays(referenceWeekStart, 7))
      .order('week_start', { ascending: true }),
    fetchRecentIntervalsRides(14),
    fetchRecentIntervalsWellness(14),
    fetchIntervalsPowerCurves(),
  ]);

  if (wikiRes.error) {
    throw new Error(
      `Failed to load compiled coaching wiki from Supabase: ${wikiRes.error.message}`
    );
  }

  const wikiPages = (wikiRes.data ?? []) as WikiPagePromptRow[];
  if (wikiPages.length === 0) {
    throw new Error(
      'No compiled wiki pages found in public.wiki_pages (include_in_prompt = true).'
    );
  }

  const coachingBrainMarkdown = wikiPages
    .map((p) => `<!-- PAGE: ${p.slug} (${p.doc_type}) -->\n${p.content}`)
    .join('\n\n---\n\n');

  const rawWeeks = (recentWeeksRes.data ?? []) as TrainingWeek[];
  let recentWeeks: RecentWeekContextItem[] = [];

  if (rawWeeks.length > 0) {
    const weekIds = rawWeeks.map((w) => w.id);
    const { data: recentWorkouts, error: workoutsErr } = await supabase
      .from('workouts')
      .select(
        'week_id, day_of_week, sort_order, title, duration_minutes, zone, intervals, completed, notes, environment'
      )
      .in('week_id', weekIds)
      .order('day_of_week', { ascending: true })
      .order('sort_order', { ascending: true });

    if (workoutsErr) {
      throw new Error(
        `Failed to load recent workouts context: ${workoutsErr.message}`
      );
    }

    const groupedWorkouts = new Map<string, RecentWeekContextItem['workouts']>();
    for (const row of (recentWorkouts ?? []) as Array<
      Workout & { week_id: string }
    >) {
      const bucket = groupedWorkouts.get(row.week_id) ?? [];
      bucket.push({
        day_of_week: row.day_of_week,
        sort_order: row.sort_order,
        title: row.title,
        duration_minutes: row.duration_minutes,
        zone: row.zone,
        intervals: row.intervals,
        completed: row.completed,
        notes: row.notes,
        environment: row.environment ?? null,
      });
      groupedWorkouts.set(row.week_id, bucket);
    }

    recentWeeks = rawWeeks.map((wk) => ({
      week_start: wk.week_start,
      title: wk.title,
      focus: wk.focus,
      notes: wk.notes ?? null,
      block_id: wk.block_id ?? null,
      block_name: wk.block_name ?? null,
      block_week: wk.block_week ?? null,
      block_total_weeks: wk.block_total_weeks ?? null,
      block_phase: wk.block_phase ?? null,
      environment: wk.environment ?? null,
      workouts: groupedWorkouts.get(wk.id) ?? [],
    }));
  }

  const profileRow = (profileRes.data as AthleteProfile | null) ?? null;
  const currentFtp = profileRow?.ai_estimated_ftp ?? 365;
  const activeBlock = (blockRes.data as TrainingBlock | null) ?? null;
  const upcomingEvents = (eventsRes.data ?? []) as WikiCoachingContext['upcomingEvents'];

  return {
    wikiPages,
    coachingBrainMarkdown,
    profileRow,
    currentFtp,
    activeBlock,
    upcomingEvents,
    recentWeeks,
    intervalsResult,
    wellnessResult,
    powerCurvesResult,
  };
}

function buildLiveAthleteTelemetrySection(
  ctx: WikiCoachingContext,
  overrideBlock?: TrainingBlock | null
): string {
  const effectiveBlock = overrideBlock ?? ctx.activeBlock;

  return `=== LIVE ATHLETE_PROFILE (GROUND TRUTH) ===
- Age: ${ctx.profileRow?.age ?? 'Not specified'}
- Weight: ${ctx.profileRow?.weight_kg ? `${ctx.profileRow.weight_kg} kg` : 'Not specified'}
- Current Power Data: ${ctx.profileRow?.current_power_data || 'Use baseline FTP and recent sessions'}
- Previous AI-Estimated FTP: ${ctx.currentFtp} W
- Previous FTP Rationale: ${ctx.profileRow?.ftp_rationale || 'None stored'}

=== STORED AI-ESTIMATED POWER CURVE ===
${formatEstimatedPowerCurvePromptSection(ctx.profileRow?.estimated_power_curve, ctx.currentFtp, ctx.profileRow?.weight_kg)}

=== RECENT BLOCK CONTEXT (NON-BINDING HISTORY ONLY) ===
${
  effectiveBlock
    ? JSON.stringify(
        {
          name: effectiveBlock.name,
          goal: effectiveBlock.goal,
          start_week: effectiveBlock.start_week,
          current_week: effectiveBlock.current_week,
          status: effectiveBlock.status,
        },
        null,
        2
      )
    : 'No active training block yet.'
}

=== LIVE TARGET_EVENTS CALENDAR ===
${ctx.upcomingEvents.length > 0 ? JSON.stringify(ctx.upcomingEvents, null, 2) : 'No upcoming target events scheduled.'}

=== RECENT TRAINING_WEEKS & WORKOUTS (COMPLETION + NOTES) ===
${formatRecentWeeksPromptSection(ctx.recentWeeks)}

=== INTERVALS.ICU ACTUAL RIDES (LAST 14 DAYS) ===
${formatIntervalsPromptSection(ctx.intervalsResult)}

=== INTERVALS.ICU WELLNESS METRICS (CTL / ATL / TSB / RAMP RATE) ===
${formatIntervalsWellnessSection(ctx.wellnessResult)}

=== INTERVALS.ICU POWER CURVE & FRACTIONAL UTILIZATION ===
${formatIntervalsPowerCurveSection(ctx.powerCurvesResult, ctx.currentFtp, ctx.profileRow?.weight_kg)}`;
}

function buildHoursInstruction(availableHours?: number | null): string {
  if (availableHours != null && Number.isFinite(availableHours)) {
    return `- Available Hours Cap (TIME CRUNCH STRICT MAX): At most ${availableHours}h (~${Math.round(availableHours * 60)} min). Do NOT exceed ${availableHours}h total; reduce further if Recovery/Deload/Taper or fatigue demands. Set "recommended_weekly_hours" to your planned weekly total.`;
  }
  return `- Weekly Hours Mode: WIKI RECOMMENDED (AUTO) — No fixed hour cap was provided. Determine the optimal total weekly hours directly from the Chow Brain wiki (#1 Craig Digestible Training Load, #2 Nathan Cup-of-Water sustainability, phase wave progression), live athlete_profile (including recent training consistency/detraining), recent completion history, and Intervals.icu CTL/ATL/TSB/ramp rate. Return that target in "recommended_weekly_hours" (rounded to 0.5h) and match the 7 scheduled days to it.`;
}

/**
 * Generates a new multi-week block blueprint + Week 1 sessions via Chow Brain.
 */
export async function generateBlockStartWeek(params: {
  apiKey: string;
  ctx: WikiCoachingContext;
  startWeek: string;
  totalWeeks?: number | null;
  availableHours?: number | null;
  unavailableSet: Set<number>;
  blockGoal?: string;
  environment: WorkoutEnvironment;
  thinkingMode?: AiThinkingMode;
}): Promise<StartBlockGenerationResult> {
  const {
    apiKey,
    ctx,
    startWeek,
    totalWeeks = null,
    availableHours = null,
    unavailableSet,
    blockGoal = '',
    environment,
    thinkingMode = 'low',
  } = params;

  const lengthDirective =
    totalWeeks != null && Number.isFinite(totalWeeks)
      ? `- Block Length: ${totalWeeks} weeks (output ${totalWeeks} entries in "phase_outline" and set "total_weeks" = ${totalWeeks}).`
      : `- Block Length & Type: DECIDED BY CHOW BRAIN WIKI — Choose the ideal block type/theme ("block_name") AND optimal block duration ("total_weeks", integer 2 to 6 weeks, typically 3–4 weeks per #1 Craig & #3 Lars wave cycles or aligned to upcoming A/B target_events) and output exact matching entries in "phase_outline".`;

  const prompt = `You are designing a cycling training block blueprint starting Monday ${startWeek} AND ONLY Week 1's 7 daily sessions, running Chow Brain's 4-Stage Coaching Roundtable.

=== COMPILED CHOW BRAIN WIKI (public.wiki_pages, include_in_prompt=true) ===
${ctx.coachingBrainMarkdown}

${buildRoundtableGovernanceSection()}

${buildLiveAthleteTelemetrySection(ctx)}

=== NEW BLOCK PARAMETERS (GROUND TRUTH FOR THIS REQUEST) ===
- Start Monday: ${startWeek}
${lengthDirective}
- Ride Environment Default: ${environment.toUpperCase()}
${buildHoursInstruction(availableHours)}
- Days Athlete CANNOT Ride (MUST be Rest: duration_minutes=0, zone="Rest"): ${formatUnavailableDays(unavailableSet)}
- Athlete Check-in Notes / Constraints: ${blockGoal || 'None — let the Chow Brain wiki, profile limiters, and target events set the block focus automatically.'}

=== BLOCK START & WEEK 1 OUTPUT REQUIREMENTS ===
1. Execute Stages 1-4 silently: assess readiness, power curve limiters, CTL/ATL/TSB, race timeline, and candidate coach sessions (#1 Craig, #2 Nathan, Equal Tier 3 #3 Lars & #4 Michel, vetted Pro Reference Templates), resolve conflicts strictly via Craig (#1) -> Nathan (#2) -> Tier 3, then output strict JSON.
2. Compute updated "estimated_ftp_watts" (integer W), "ftp_rationale", and full "estimated_power_curve" (5s, 1m, 5m, 20m, 60m in integer W).
3. Decide "block_name", "total_weeks" (2-6), "recommended_weekly_hours", and matching "phase_outline" (week 1..total_weeks) aligned to target_events (4-6w Build, 7-14d Taper 30-50% volume cut, 1-2d openers, or C-race handling).
4. Generate "week_1_days" with EXACTLY 7 items (day_of_week 1..7), matching your weekly hours budget and strictly keeping unavailable days as Rest.
5. ${buildEnvironmentInstruction(environment, false)}
6. Populate "week_focus" (1 concise line), "week_notes" (1-2 sentence Week 1 Roundtable attribution/rationale), and each day's "notes" (1-sentence coach attribution + execution/fueling/sleep cue). NEVER write "%FTP" or "% FTP" anywhere.`;

  return generateStructuredJson<StartBlockGenerationResult>(
    apiKey,
    prompt,
    START_BLOCK_SCHEMA,
    0.35,
    thinkingMode
  );
}

/**
 * Adaptively generates the next week of an active training block via Chow Brain.
 */
export async function generateBlockNextWeek(params: {
  apiKey: string;
  ctx: WikiCoachingContext;
  block: TrainingBlock;
  nextWeekNumber: number;
  nextWeekStart: string;
  availableHours?: number | null;
  unavailableSet: Set<number>;
  checkInNotes: string;
  environment: WorkoutEnvironment;
  blockExecutionHistory: Array<Record<string, unknown>>;
  thinkingMode?: AiThinkingMode;
}): Promise<NextWeekGenerationResult> {
  const {
    apiKey,
    ctx,
    block,
    nextWeekStart,
    availableHours = null,
    unavailableSet,
    checkInNotes,
    environment,
    blockExecutionHistory,
    thinkingMode = 'low',
  } = params;

  const prompt = `You are designing this training week starting Monday ${nextWeekStart}, evaluating fresh from the Chow Brain wiki and live athlete/Intervals data.

=== COMPILED CHOW BRAIN WIKI (public.wiki_pages, include_in_prompt=true) ===
${ctx.coachingBrainMarkdown}

${buildRoundtableGovernanceSection()}

${buildLiveAthleteTelemetrySection(ctx, block)}

=== PRIOR EXECUTION INSIDE THIS ACTIVE BLOCK ===
${blockExecutionHistory.length > 0 ? JSON.stringify(blockExecutionHistory, null, 2) : 'No prior sessions recorded in this block yet.'}

=== THIS WEEK CHECK-IN & TARGETS (FRESH EVALUATION) ===
- Target Week Starting: Monday ${nextWeekStart} (prior block is "${block.name}", currently at week ${block.current_week})
- Ride Environment Default: ${environment.toUpperCase()}
${buildHoursInstruction(availableHours)}
- Days Athlete CANNOT Ride (MUST be Rest: duration_minutes=0, zone="Rest"): ${formatUnavailableDays(unavailableSet)}
- Athlete Check-in Notes: ${checkInNotes || 'None'}

=== FRESH WIKI EVALUATION & OUTPUT REQUIREMENTS ===
1. Do NOT anchor to any prior fixed weekly hours or pre-planned Week-1 outline. Evaluate fresh from the Chow Brain wiki, live athlete_profile, recent completion/notes, target_events, and Intervals.icu rides & CTL/ATL/TSB/Ramp Rate. Under #1 Craig and #2 Nathan ("Cup of Water"), NEVER guilt-stack skipped intervals; scale intensity and load cleanly to current readiness.
2. BLOCK DECISION: Decide freely whether this week continues the current block ("should_start_new_block": false, setting "week_phase" and "adapted_focus" freshly for right now) OR transitions into a brand-new block ("should_start_new_block": true, populating "new_block_name", "new_block_total_weeks" 2-6, and "new_block_phase_outline").
3. Progress or repeat key physiological overload archetypes appropriately when loading, or shift cleanly to Recovery/Taper/Base when readiness or events require it.
4. Re-evaluate and return updated "estimated_ftp_watts", "ftp_rationale", and "estimated_power_curve" (5s, 1m, 5m, 20m, 60m integer W).
5. Return "days" with EXACTLY 7 items (day_of_week 1..7) strictly respecting unavailable days and weekly hours.
6. ${buildEnvironmentInstruction(environment, false)}
7. Populate "week_phase", "adapted_focus" (1 concise line), "week_notes" (1-2 sentence Roundtable attribution/rationale explaining how the coaches built this week), and each day's "notes" (1-sentence coach attribution + execution/fueling cue). NEVER write "%FTP" or "% FTP" anywhere.`;

  return generateStructuredJson<NextWeekGenerationResult>(
    apiKey,
    prompt,
    NEXT_WEEK_SCHEMA,
    0.35,
    thinkingMode
  );
}

/**
 * Generates a replacement single-day workout coherent with the surrounding week.
 */
export async function generateAdjustedWorkout(params: {
  apiKey: string;
  ctx: WikiCoachingContext;
  weekData: Partial<TrainingWeek> | null;
  weekWorkouts: Workout[];
  targetWorkout: Workout;
  instruction: string;
  environment: WorkoutEnvironment;
  thinkingMode?: AiThinkingMode;
}): Promise<GeneratedDayItem> {
  const {
    apiKey,
    ctx,
    weekData,
    weekWorkouts,
    targetWorkout,
    instruction,
    environment,
    thinkingMode = 'low',
  } = params;

  const targetDayMeta = DAYS_OF_WEEK.find(
    (d) => d.day === targetWorkout.day_of_week
  );

  const weekSchedule = weekWorkouts.map((w) => {
    const dayLabel =
      DAYS_OF_WEEK.find((d) => d.day === w.day_of_week)?.short ??
      `Day ${w.day_of_week}`;
    return {
      is_target_day: w.id === targetWorkout.id,
      day: `${dayLabel} (${w.day_of_week})`,
      title: w.title,
      duration_minutes: w.duration_minutes,
      zone: w.zone,
      intervals: w.intervals,
      environment: w.environment ?? 'outdoor',
      completed: w.completed,
      notes: w.notes,
    };
  });

  const prompt = `You are adjusting ONLY ONE day's workout using Chow Brain's 4-Stage Coaching Roundtable, keeping it physiological and schedule-coherent with the surrounding week.

=== COMPILED CHOW BRAIN WIKI (public.wiki_pages, include_in_prompt=true) ===
${ctx.coachingBrainMarkdown}

${buildRoundtableGovernanceSection()}

${buildLiveAthleteTelemetrySection(ctx)}

=== CURRENT WEEK CONTEXT ===
- Week Start: ${weekData?.week_start ?? 'Unknown'}
- Week Title: ${weekData?.title ?? 'Training Week'}
- Week Focus: ${weekData?.focus ?? 'Not specified'}
- Week Rationale Notes: ${weekData?.notes ?? 'None'}
- Full Week Schedule:
${JSON.stringify(weekSchedule, null, 2)}

=== TARGET WORKOUT TO REPLACE ===
- Day: ${targetDayMeta?.full ?? `Day ${targetWorkout.day_of_week}`} (day_of_week = ${targetWorkout.day_of_week})
- Original Title: ${targetWorkout.title}
- Original Duration: ${targetWorkout.duration_minutes} minutes
- Original Zone: ${targetWorkout.zone}
- Original Intervals: ${targetWorkout.intervals ?? 'None'}
- Original Notes: ${targetWorkout.notes ?? 'None'}

=== ATHLETE ADJUSTMENT REQUEST ===
- Target Environment: ${environment.toUpperCase()}
- Instruction: "${instruction}"

=== SINGLE-SESSION OUTPUT REQUIREMENTS ===
1. Return a single JSON object matching the schema for day_of_week = ${targetWorkout.day_of_week}.
2. Honor the athlete's instruction strictly (duration cap, fatigue/recovery swap, indoor/outdoor conversion, or rest day) while obeying #1 Craig's recovery spacing and #2 Nathan's Cup-of-Water sustainability rules against adjacent hard days in the week schedule.
3. ${buildEnvironmentInstruction(environment, true)}
4. Write clean coach-style ABSOLUTE WATTS in "intervals" (calibrated to live estimated FTP & power curve, NEVER "%FTP") and put concise 1-sentence coach attribution + execution/fueling cue in "notes".`;

  return generateStructuredJson<GeneratedDayItem>(
    apiKey,
    prompt,
    DAY_ITEM_SCHEMA,
    0.3,
    thinkingMode
  );
}

const COUNCIL_CHAT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Well-structured, concise markdown response representing the Council of Coaches (#1 Craig Upton, #2 Nathan Haas, Tier 3 #3 Lars Skjønnhaug Holm & #4 Michel Geerinck) grounded in live Chowbike & Intervals data.',
    },
    coaches_consulted: {
      type: Type.ARRAY,
      description:
        'List of coach voices contributing to this answer, e.g. ["Craig Upton (#1)", "Nathan Haas (#2)", "Michel Geerinck (#4)"].',
      items: { type: Type.STRING },
    },
    wiki_pages_used: {
      type: Type.ARRAY,
      description:
        'Short list of relevant wiki page titles referenced in this response (e.g. ["Coaching Hierarchy & Framework", "Digestible Training Load"]).',
      items: { type: Type.STRING },
    },
    suggested_followups: {
      type: Type.ARRAY,
      description:
        '2 or 3 short natural follow-up questions the athlete could tap next.',
      items: { type: Type.STRING },
    },
  },
  required: [
    'answer',
    'coaches_consulted',
    'wiki_pages_used',
    'suggested_followups',
  ],
};

/**
 * Answers an athlete question using the Chow Brain wiki Council of Coaches + live telemetry.
 */
export async function generateCouncilChatReply(params: {
  apiKey: string;
  ctx: WikiCoachingContext;
  messages: CouncilChatTurn[];
  thinkingMode?: AiThinkingMode;
}): Promise<CouncilChatReply> {
  const { apiKey, ctx, messages, thinkingMode = 'low' } = params;

  const recentTurns = messages.slice(-12);
  const transcript = recentTurns
    .map((m) => `${m.role === 'user' ? 'ATHLETE (Charlie)' : 'COUNCIL OF COACHES'}: ${m.content}`)
    .join('\n\n');

  const prompt = `You are Charlie's Council of Cycling Coaches powered by his compiled Chow Brain wiki and live training/telemetry data. Answer Charlie's latest question collaboratively, concisely, and specifically for him right now.

=== COMPILED CHOW BRAIN WIKI (public.wiki_pages, include_in_prompt=true) ===
${ctx.coachingBrainMarkdown}

${buildRoundtableGovernanceSection()}

${buildLiveAthleteTelemetrySection(ctx)}

=== CONVERSATION TRANSCRIPT ===
${transcript}

=== COUNCIL CHAT RESPONSE RULES ===
1. Answer as the **Council of Coaches** applying Coaching Hierarchy & Framework (#1 Core Head Coach Craig Upton -> #2 Deputy Nathan Haas -> Equal Tier 3 Specialists #3 Lars Skjønnhaug Holm & #4 Michel Geerinck, plus Pro Cycling Reference Workouts when interval structures apply).
2. Structure "answer" cleanly with compact markdown:
   - Start with **Council Consensus** (2-3 crisp sentences giving the clear verdict led by #1 Craig and #2 Nathan).
   - Add short bullet points for each relevant coach's perspective (**Craig Upton (#1)**, **Nathan Haas (#2)**, **Lars Skjønnhaug Holm (#3)**, **Michel Geerinck (#4)** — include the coaches who add genuine insight to this question, noting tradeoffs or agreements clearly).
   - End with a short **Actionable Takeaway for You** referencing Charlie's live numbers right now (live mFTP ${ctx.currentFtp}W, live power curve, CTL/ATL/TSB, recent rides, current week schedule, or target events).
3. LIVE TRUTH OVER STALE WIKI NUMBERS: Always translate any watt recommendations or training zones to Charlie's current live FTP/power curve — NEVER cite stale 2025/2026 historical watts as current targets, and NEVER write "%FTP" or "% FTP". Use absolute Watts.
4. Keep the tone direct, insightful, grounded strictly in what is actually in the wiki and live telemetry, and easy to scan on a phone screen.`;

  return generateStructuredJson<CouncilChatReply>(
    apiKey,
    prompt,
    COUNCIL_CHAT_SCHEMA,
    0.4,
    thinkingMode
  );
}
