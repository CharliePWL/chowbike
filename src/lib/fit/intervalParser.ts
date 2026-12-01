import type { Workout } from '@/types/training';

export type StepIntensity =
  | 'warmup'
  | 'active'
  | 'recovery'
  | 'rest'
  | 'cooldown'
  | 'interval';

export interface PowerTarget {
  lowWatts: number;
  highWatts: number;
  zone: number;
}

export interface FitStep {
  type: 'step';
  name: string;
  durationSeconds: number;
  intensity: StepIntensity;
  power: PowerTarget;
}

export interface FitRepeatBlock {
  type: 'repeat';
  repeatCount: number;
  items: FitPlanItem[];
}

export type FitPlanItem = FitStep | FitRepeatBlock;

export interface PreviewBlock {
  startSec: number;
  durationSec: number;
  watts: number;
  lowWatts: number;
  highWatts: number;
  intensity: StepIntensity;
  label: string;
}

const ZONE_PCT_BANDS: Record<number, { lowPct: number; highPct: number }> = {
  1: { lowPct: 0.45, highPct: 0.55 },
  2: { lowPct: 0.58, highPct: 0.72 },
  3: { lowPct: 0.78, highPct: 0.89 },
  4: { lowPct: 0.92, highPct: 1.04 },
  5: { lowPct: 1.07, highPct: 1.2 },
  6: { lowPct: 1.25, highPct: 1.5 },
};

export function isExportableWorkout(workout: Workout): boolean {
  return (
    workout.duration_minutes > 0 &&
    workout.zone.trim().toLowerCase() !== 'rest'
  );
}

export function getZoneNumberFromName(zoneName: string): number {
  const lower = zoneName.trim().toLowerCase();
  if (lower.includes('sweet spot') || lower.includes('sst')) return 3;
  if (lower.includes('z1') || lower.includes('recovery')) return 1;
  if (lower.includes('z2') || lower.includes('endurance')) return 2;
  if (lower.includes('z3') || lower.includes('tempo')) return 3;
  if (lower.includes('z4') || lower.includes('threshold') || lower.includes('ftp')) return 4;
  if (lower.includes('z5') || lower.includes('vo2')) return 5;
  if (lower.includes('z6') || lower.includes('anaerobic') || lower.includes('sprint')) return 6;
  return 2;
}

function zoneToWatts(zone: number, ftpWatts: number): PowerTarget {
  const band = ZONE_PCT_BANDS[zone] ?? ZONE_PCT_BANDS[2];
  return {
    zone,
    lowWatts: Math.round(ftpWatts * band.lowPct),
    highWatts: Math.round(ftpWatts * band.highPct),
  };
}

function inferZoneFromWatts(avgWatts: number, ftpWatts: number): number {
  const ratio = avgWatts / Math.max(100, ftpWatts);
  if (ratio <= 0.56) return 1;
  if (ratio <= 0.75) return 2;
  if (ratio <= 0.9) return 3;
  if (ratio <= 1.05) return 4;
  if (ratio <= 1.2) return 5;
  return 6;
}

/**
 * Parses duration expressions into seconds:
 * "3h", "2h30", "2h 30m", "15min", "20'", "2m", "30s", "3m15s".
 */
export function parseDurationSeconds(text: string): number | null {
  const normalized = text
    .replace(/–|—/g, '-')
    .replace(/(\d+)\s*'/g, '$1m')
    .replace(/(\d+)\s*"/g, '$1s')
    .toLowerCase();

  const hmMatch = normalized.match(
    /\b(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?\b/
  );
  if (hmMatch) {
    const hours = Number(hmMatch[1]);
    const mins = hmMatch[2] ? Number(hmMatch[2]) : 0;
    const total = Math.round(hours * 3600 + mins * 60);
    if (total > 0) return total;
  }

  const msMatch = normalized.match(
    /\b(\d+)\s*m(?:in(?:ute)?s?)?\s*(\d+)\s*s(?:ec(?:ond)?s?)?\b/
  );
  if (msMatch) {
    const total = Number(msMatch[1]) * 60 + Number(msMatch[2]);
    if (total > 0) return total;
  }

  const minRangeMatch = normalized.match(
    /\b(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?\b/
  );
  if (minRangeMatch) {
    const avg = (Number(minRangeMatch[1]) + Number(minRangeMatch[2])) / 2;
    const total = Math.round(avg * 60);
    if (total > 0) return total;
  }

  const minMatch = normalized.match(/\b(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?\b/);
  if (minMatch) {
    const total = Math.round(Number(minMatch[1]) * 60);
    if (total > 0) return total;
  }

  const secRangeMatch = normalized.match(
    /\b(\d+)\s*-\s*(\d+)\s*s(?:ec(?:ond)?s?)?\b/
  );
  if (secRangeMatch) {
    const total = Math.round(
      (Number(secRangeMatch[1]) + Number(secRangeMatch[2])) / 2
    );
    if (total > 0) return total;
  }

  const secMatch = normalized.match(/\b(\d+)\s*s(?:ec(?:ond)?s?)?\b/);
  if (secMatch) {
    const total = Math.round(Number(secMatch[1]));
    if (total > 0) return total;
  }

  return null;
}

/**
 * Resolves absolute Watt power targets from text (watts, % FTP, or zone cues).
 */
export function parsePowerWatts(
  text: string,
  fallbackZone: string,
  ftpWatts: number
): PowerTarget {
  const normalized = text.replace(/–|—/g, '-');

  // 1. Absolute watt range: "320-340W" or "320-340 W"
  const wattRangeMatch = normalized.match(/(\d{2,4})\s*-\s*(\d{2,4})\s*w\b/i);
  if (wattRangeMatch) {
    const low = Math.round(Number(wattRangeMatch[1]));
    const high = Math.round(Number(wattRangeMatch[2]));
    const minW = Math.min(low, high);
    const maxW = Math.max(low, high);
    return {
      lowWatts: minW,
      highWatts: maxW,
      zone: inferZoneFromWatts((minW + maxW) / 2, ftpWatts),
    };
  }

  // 2. Less-than watts: "<200W"
  const ltWattMatch = normalized.match(/<\s*(\d{2,4})\s*w\b/i);
  if (ltWattMatch) {
    const high = Math.round(Number(ltWattMatch[1]));
    const low = Math.max(100, Math.round(high * 0.78));
    return {
      lowWatts: low,
      highWatts: high,
      zone: inferZoneFromWatts((low + high) / 2, ftpWatts),
    };
  }

  // 3. Single watts: "320W" or "500 W"
  const singleWattMatch = normalized.match(/(\d{2,4})\s*w\b/i);
  if (singleWattMatch) {
    const w = Math.round(Number(singleWattMatch[1]));
    return {
      lowWatts: w,
      highWatts: w,
      zone: inferZoneFromWatts(w, ftpWatts),
    };
  }

  // 4. Legacy % FTP ranges if present
  const pctRangeMatch = normalized.match(/(\d{2,3})\s*-\s*(\d{2,3})\s*%/);
  if (pctRangeMatch) {
    const low = Math.round((Number(pctRangeMatch[1]) / 100) * ftpWatts);
    const high = Math.round((Number(pctRangeMatch[2]) / 100) * ftpWatts);
    return {
      lowWatts: Math.min(low, high),
      highWatts: Math.max(low, high),
      zone: inferZoneFromWatts((low + high) / 2, ftpWatts),
    };
  }

  const singlePctMatch = normalized.match(/(\d{2,3})\s*%/);
  if (singlePctMatch) {
    const w = Math.round((Number(singlePctMatch[1]) / 100) * ftpWatts);
    return {
      lowWatts: w,
      highWatts: w,
      zone: inferZoneFromWatts(w, ftpWatts),
    };
  }

  // 5. Zone references ("Z1", "Z2", "Z4", "maximum")
  const zoneMatch = normalized.match(/\b(?:z|zone\s*)([1-6])\b/i);
  if (zoneMatch) {
    return zoneToWatts(Number(zoneMatch[1]), ftpWatts);
  }

  const lower = normalized.toLowerCase();
  if (/\b(max|maximum|all[\s-]?out|full gas|sprint)\b/.test(lower)) {
    return zoneToWatts(5, ftpWatts);
  }
  if (/\b(easy|recovery|rest|rbi|off|spin)\b/.test(lower)) {
    return zoneToWatts(1, ftpWatts);
  }
  if (/\b(endurance|z2|steady|base|warmup|warm-up|cooldown|cool-down)\b/.test(lower)) {
    return zoneToWatts(2, ftpWatts);
  }
  if (/\b(sweet spot|sst)\b/.test(lower)) {
    return {
      zone: 3,
      lowWatts: Math.round(ftpWatts * 0.88),
      highWatts: Math.round(ftpWatts * 0.94),
    };
  }

  return zoneToWatts(getZoneNumberFromName(fallbackZone), ftpWatts);
}

function inferIntensity(text: string, fallback: StepIntensity): StepIntensity {
  const lower = text.toLowerCase();
  if (/\b(warmup|warm-up|warm up|wu)\b/.test(lower)) return 'warmup';
  if (/\b(cooldown|cool-down|cool down|cd)\b/.test(lower)) return 'cooldown';
  if (/\b(recovery|rest|rbi|easy|off)\b/.test(lower)) return 'recovery';
  return fallback;
}

function getRepeatDurationSeconds(item: FitPlanItem): number {
  if (item.type === 'step') return item.durationSeconds;
  const inner = item.items.reduce((s, c) => s + getRepeatDurationSeconds(c), 0);
  return inner * item.repeatCount;
}

/**
 * Parses natural coach-style single-line descriptions like:
 * - "3h with 2x20' 320-340W, 15min rest"
 * - "2 sets of 3x2min at 500-520W with 3min rest"
 * - "2h30 endurance ride with 1x8min uphill maximum"
 */
function parseCoachStyleSentence(
  text: string,
  workout: Workout,
  ftpWatts: number
): FitPlanItem[] | null {
  const cleaned = text.replace(/–|—/g, '-').trim();

  // Check for "with <main interval>" or "sets of <reps>" patterns
  // Pattern A: "N sets of RxD at W [with R rest]"
  const setsOfMatch = cleaned.match(
    /(\d+)\s*sets?\s+of\s+(\d+)\s*[x×]\s*([^,]+?)(?:\s+(?:with|,)\s+([^,;]+?)\s*(?:rest|rec|recovery|easy))?$/i
  );
  if (setsOfMatch) {
    const sets = Number(setsOfMatch[1]);
    const reps = Number(setsOfMatch[2]);
    const workChunk = setsOfMatch[3];
    const recChunk = setsOfMatch[4] ?? '';

    const workSec = parseDurationSeconds(workChunk);
    if (sets > 0 && reps > 0 && workSec && workSec > 0) {
      const workPower = parsePowerWatts(workChunk, workout.zone, ftpWatts);
      const recSec = parseDurationSeconds(recChunk) ?? Math.min(300, workSec);
      const recPower = parsePowerWatts(recChunk || 'easy', 'Recovery', ftpWatts);

      const repBlock: FitRepeatBlock = {
        type: 'repeat',
        repeatCount: reps,
        items: [
          {
            type: 'step',
            name: 'Work',
            durationSeconds: workSec,
            intensity: 'active',
            power: workPower,
          },
          {
            type: 'step',
            name: 'Recovery',
            durationSeconds: recSec,
            intensity: 'recovery',
            power: recPower,
          },
        ],
      };

      const mainItems: FitPlanItem[] =
        sets > 1
          ? [
              {
                type: 'repeat',
                repeatCount: sets,
                items: [
                  repBlock,
                  {
                    type: 'step',
                    name: 'Set Rest',
                    durationSeconds: 600,
                    intensity: 'recovery',
                    power: zoneToWatts(2, ftpWatts),
                  },
                ],
              },
            ]
          : [repBlock];

      return wrapWithEnduranceFill(mainItems, workout, ftpWatts);
    }
  }

  // Pattern B: "... with/do NxD ... [, R rest/recovery/easy]"
  const withRepeatMatch = cleaned.match(
    /\b(?:with|do)\s+(\d+)\s*[x×]\s*([^,;]+?)(?:(?:[,;]|\s+with)\s+(.+))?$/i
  );
  if (withRepeatMatch) {
    const reps = Number(withRepeatMatch[1]);
    const workChunk = withRepeatMatch[2];
    const trailing = withRepeatMatch[3] ?? '';
    const workSec = parseDurationSeconds(workChunk);

    if (reps > 0 && workSec && workSec > 0) {
      const workPower = parsePowerWatts(workChunk, workout.zone, ftpWatts);
      const recSec = parseDurationSeconds(trailing);
      const steps: FitStep[] = [
        {
          type: 'step',
          name: 'Work',
          durationSeconds: workSec,
          intensity: 'active',
          power: workPower,
        },
      ];

      if (reps > 1) {
        steps.push({
          type: 'step',
          name: 'Recovery',
          durationSeconds: recSec ?? Math.min(300, Math.round(workSec * 0.5)),
          intensity: 'recovery',
          power: parsePowerWatts(trailing || 'easy', 'Recovery', ftpWatts),
        });
      }

      const mainItems: FitPlanItem[] =
        reps === 1
          ? steps
          : [{ type: 'repeat', repeatCount: reps, items: steps }];

      const isLateKjEffort = /\bkj\b/i.test(cleaned);
      return wrapWithEnduranceFill(mainItems, workout, ftpWatts, isLateKjEffort);
    }
  }

  return null;
}

/**
 * Pads a main interval set with Z2 warmup/endurance and cooldown to match workout.duration_minutes.
 */
function wrapWithEnduranceFill(
  mainItems: FitPlanItem[],
  workout: Workout,
  ftpWatts: number,
  lateSessionPlacement = false
): FitPlanItem[] {
  const totalSec = Math.max(0, Math.round((workout.duration_minutes || 0) * 60));
  const mainSec = mainItems.reduce((s, i) => s + getRepeatDurationSeconds(i), 0);
  const remaining = totalSec - mainSec;

  if (remaining < 10 * 60) {
    return mainItems;
  }

  const warmupRatio = lateSessionPlacement ? 0.8 : 0.45;
  const warmupSec = Math.round(remaining * warmupRatio);
  const cooldownSec = remaining - warmupSec;

  return [
    {
      type: 'step',
      name: 'Endurance / Warmup',
      durationSeconds: warmupSec,
      intensity: 'warmup',
      power: zoneToWatts(2, ftpWatts),
    },
    ...mainItems,
    {
      type: 'step',
      name: 'Endurance / Cooldown',
      durationSeconds: cooldownSec,
      intensity: 'cooldown',
      power: zoneToWatts(2, ftpWatts),
    },
  ];
}

/**
 * Expands N repetitions with an optional recovery step strictly BETWEEN sets (1..N-1).
 */
function buildSetsWithBetweenRest(
  setCount: number,
  workItems: FitPlanItem[],
  betweenStep: FitStep | null
): FitPlanItem[] {
  if (setCount <= 1 || !betweenStep) {
    return setCount <= 1
      ? workItems
      : [{ type: 'repeat', repeatCount: setCount, items: workItems }];
  }
  const result: FitPlanItem[] = [];
  for (let s = 0; s < setCount; s++) {
    result.push(...workItems);
    if (s < setCount - 1) {
      result.push(betweenStep);
    }
  }
  return result;
}

function parseInnerCycleParts(
  innerBody: string,
  fallbackZone: string,
  ftpWatts: number
): FitStep[] {
  const innerParts = innerBody.split(/\s*(?:\/|\+|into)\s*/i);
  const steps: FitStep[] = [];
  innerParts.forEach((part, idx) => {
    const sec = parseDurationSeconds(part);
    if (sec && sec > 0) {
      const power = parsePowerWatts(
        part,
        idx === 0 ? fallbackZone : 'Recovery',
        ftpWatts
      );
      const avgW = (power.lowWatts + power.highWatts) / 2;
      const isRecoveryStep =
        idx > 0 &&
        (/\b(rest|rec|recovery|easy|spin|off)\b/i.test(part) ||
          avgW < ftpWatts * 0.65);
      const intensity: StepIntensity = isRecoveryStep ? 'recovery' : 'active';
      steps.push({
        type: 'step',
        name: intensity === 'active' ? 'Work' : 'Recovery',
        durationSeconds: sec,
        intensity,
        power,
      });
    }
  });
  return steps;
}

/**
 * Parses warmup/cooldown phrases, including warmup clauses that contain embedded openers
 * like "15min warmup at 150-190W with 3x30s openers at 280W".
 */
function parseWarmupOrCooldownLine(
  line: string,
  ftpWatts: number
): FitPlanItem[] | null {
  const lower = line.toLowerCase();
  if (
    !/^\s*(?:easy|progressive)?\s*(?:\d|\b(?:warmup|warm-up|warm up|cooldown|cool-down|cool down)\b)/i.test(
      lower
    ) ||
    !/\b(warmup|warm-up|warm up|cooldown|cool-down|cool down)\b/i.test(lower)
  ) {
    return null;
  }

  const isCooldown = /\b(cooldown|cool-down|cool down)\b/i.test(lower);
  const splitIdx = line.search(/\b(?:with|including)\b/i);
  const baseClause = splitIdx > 0 ? line.slice(0, splitIdx).trim() : line;
  const tailClause =
    splitIdx > 0
      ? line.slice(splitIdx).replace(/^(?:with|including)\b\s*/i, '').trim()
      : '';

  const baseDuration =
    parseDurationSeconds(baseClause) ?? parseDurationSeconds(line);
  if (!baseDuration || baseDuration <= 0) return null;

  const basePower = parsePowerWatts(
    baseClause,
    isCooldown ? 'Recovery' : 'Z2',
    ftpWatts
  );

  // If warmup has openers/accelerations (e.g. "3x30s openers at 280W"), carve them out visibly
  if (!isCooldown && tailClause) {
    const openerMatch = tailClause.match(/^(\d+)\s*[x×]\s*(.+)$/i);
    if (openerMatch) {
      const reps = Number(openerMatch[1]);
      const openerBody = openerMatch[2];
      const workSec = parseDurationSeconds(openerBody);
      if (reps > 0 && workSec && workSec > 0) {
        const workPower = parsePowerWatts(openerBody, 'VO2max', ftpWatts);
        const recSec = Math.max(30, workSec);
        const openersTotalSec = reps * (workSec + recSec);
        const leadWarmupSec = Math.max(0, baseDuration - openersTotalSec);

        const result: FitPlanItem[] = [];
        if (leadWarmupSec >= 60) {
          result.push({
            type: 'step',
            name: 'Warmup',
            durationSeconds: leadWarmupSec,
            intensity: 'warmup',
            power: basePower,
          });
        }
        result.push({
          type: 'repeat',
          repeatCount: reps,
          items: [
            {
              type: 'step',
              name: 'Opener',
              durationSeconds: workSec,
              intensity: 'active',
              power: workPower,
            },
            {
              type: 'step',
              name: 'Opener Spin',
              durationSeconds: recSec,
              intensity: 'warmup',
              power: basePower,
            },
          ],
        });
        return result;
      }
    }
  }

  return [
    {
      type: 'step',
      name: isCooldown ? 'Cooldown' : 'Warmup',
      durationSeconds: baseDuration,
      intensity: isCooldown ? 'cooldown' : 'warmup',
      power: basePower,
    },
  ];
}

/**
 * Parses multi-set blocks such as:
 * - "2 sets of 3x3min at 250-260W with 3min rest at 140W between reps, and 10min Z2 spinning at 170W between sets"
 * - "2 sets of (3x3m at 330W with 3m rest at 150W), with 15m easy ERG spinning at 170W between sets"
 */
function parseMultiSetLine(
  line: string,
  fallbackZone: string,
  ftpWatts: number
): FitPlanItem[] | null {
  const multiSetMatch = line.match(/^(\d+)\s*sets?\s+of\s+(.+)$/i);
  if (!multiSetMatch) return null;

  const sets = Number(multiSetMatch[1]);
  if (!Number.isFinite(sets) || sets <= 0) return null;

  let innerSpec = multiSetMatch[2].trim();
  let betweenStep: FitStep | null = null;

  // Separate optional "... between sets" recovery clause at the tail
  const betweenSetsMatch = innerSpec.match(
    /^(.*?)(?:[,;]\s*(?:and\s+|with\s+)?|\s+(?:and|with)\s+)([^,;]*\bbetween\s+(?:the\s+)?sets\b.*)$/i
  );
  if (betweenSetsMatch) {
    innerSpec = betweenSetsMatch[1].trim();
    const betweenClause = betweenSetsMatch[2].trim();
    const betweenSec = parseDurationSeconds(betweenClause);
    if (betweenSec && betweenSec > 0) {
      betweenStep = {
        type: 'step',
        name: 'Set Rest',
        durationSeconds: betweenSec,
        intensity: 'recovery',
        power: parsePowerWatts(betweenClause, 'Recovery', ftpWatts),
      };
    }
  }

  // Strip outer matching parentheses around innerSpec like "(3x3m at 330W with 3m rest at 150W)"
  if (innerSpec.startsWith('(') && innerSpec.endsWith(')')) {
    innerSpec = innerSpec.slice(1, -1).trim();
  }

  const innerItems = parseLine(innerSpec, fallbackZone, ftpWatts);
  if (innerItems.length === 0) return null;

  if (sets > 1 && !betweenStep) {
    betweenStep = {
      type: 'step',
      name: 'Set Rest',
      durationSeconds: 300,
      intensity: 'recovery',
      power: zoneToWatts(1, ftpWatts),
    };
  }

  return buildSetsWithBetweenRest(sets, innerItems, betweenStep);
}

function parseLine(
  rawLine: string,
  fallbackZone: string,
  ftpWatts: number
): FitPlanItem[] {
  const line = rawLine
    .trim()
    .replace(/^[•\-*]\s*/, '')
    .replace(/^(?:main\s*set|warm-?up|cool-?down|set\s*\d+)\s*:\s*/i, '')
    .trim();
  if (!line) return [];

  // 1. Warmup / Cooldown (including warmup with embedded openers)
  const wuCd = parseWarmupOrCooldownLine(line, ftpWatts);
  if (wuCd && wuCd.length > 0) {
    return wuCd;
  }

  // 2. Multi-set blocks: "2 sets of 3x3min ... between reps, and 10min Z2 spinning ... between sets"
  const multiSetItems = parseMultiSetLine(line, fallbackZone, ftpWatts);
  if (multiSetItems && multiSetItems.length > 0) {
    return multiSetItems;
  }

  // 3. Compound reps without parens, e.g.:
  // "4x4min hard-start VO2 intervals consisting of 45s at 380W into 3min15s holding 330W, with 4min easy recovery at 150W between reps"
  const compoundRepeatMatch = line.match(
    /^(\d+)\s*[x×]\s*[^,;]*?\b(?:consisting\s+of|structured\s+as|as)\s+(.+)$/i
  );
  if (compoundRepeatMatch && !/cycles?\s+of/i.test(line)) {
    const reps = Number(compoundRepeatMatch[1]);
    let specBody = compoundRepeatMatch[2]
      .replace(/\s*\bbetween\s+(?:reps|intervals|efforts)\b\s*$/i, '')
      .trim();
    let recClause = '';
    const recSplit = specBody.match(
      /^(.*?)(?:[,;]\s*(?:with\s+)?|\s+with\s+)([^,;]*(?:rest|rec|recovery|easy)[^,;]*)$/i
    );
    if (recSplit) {
      specBody = recSplit[1].trim();
      recClause = recSplit[2].trim();
    }

    const workParts = parseInnerCycleParts(specBody, fallbackZone, ftpWatts);
    if (reps > 0 && workParts.length > 0) {
      const recSec = recClause ? parseDurationSeconds(recClause) : null;
      const betweenStep: FitStep | null =
        recSec && recSec > 0
          ? {
              type: 'step',
              name: 'Recovery',
              durationSeconds: recSec,
              intensity: 'recovery',
              power: parsePowerWatts(recClause, 'Recovery', ftpWatts),
            }
          : null;
      return buildSetsWithBetweenRest(reps, workParts, betweenStep);
    }
  }

  // Nested sets with cycles/reps:
  // e.g. "3x12min over-unders structured as 4 cycles of (2min at 320W / 1min at 260W) with 5min recovery at 150W between sets"
  // or "3x10m as 5x(1m @ 400W / 1m @ 250W) with 5m recovery"
  const structuredCycleMatch = line.match(
    /^(\d+)\s*[x×]\s*[^()]*?(?:as|of)\s+(\d+)\s*(?:cycles?|reps?|intervals?|sets?)?\s*(?:of\s*)?[x×]?\s*\(([^)]+)\)(.*)$/i
  );
  if (structuredCycleMatch) {
    const sets = Number(structuredCycleMatch[1]);
    const cycles = Number(structuredCycleMatch[2]);
    const innerBody = structuredCycleMatch[3];
    const trailing = structuredCycleMatch[4] ?? '';
    const repSteps = parseInnerCycleParts(innerBody, fallbackZone, ftpWatts);

    if (sets > 0 && cycles > 0 && repSteps.length > 0) {
      const innerRepeat: FitRepeatBlock = {
        type: 'repeat',
        repeatCount: cycles,
        items: repSteps,
      };
      const betweenSec = parseDurationSeconds(trailing);
      const betweenStep: FitStep | null =
        betweenSec && betweenSec > 0
          ? {
              type: 'step',
              name: 'Set Recovery',
              durationSeconds: betweenSec,
              intensity: 'recovery',
              power: parsePowerWatts(trailing, 'Recovery', ftpWatts),
            }
          : null;
      return buildSetsWithBetweenRest(sets, [innerRepeat], betweenStep);
    }
  }

  // Nested sets: "3x13x(30s @ 430-470W / 15s @ 185W) 4m @ 200W"
  const nestedMatch = line.match(
    /^(\d+)\s*[x×]\s*(\d+)\s*[x×]\s*\(([^)]+)\)(.*)$/i
  );
  if (nestedMatch) {
    const sets = Number(nestedMatch[1]);
    const reps = Number(nestedMatch[2]);
    const innerBody = nestedMatch[3];
    const trailing = nestedMatch[4] ?? '';
    const repSteps = parseInnerCycleParts(innerBody, fallbackZone, ftpWatts);

    if (sets > 0 && reps > 0 && repSteps.length > 0) {
      const innerRepeat: FitRepeatBlock = {
        type: 'repeat',
        repeatCount: reps,
        items: repSteps,
      };
      const betweenSec = parseDurationSeconds(trailing);
      const betweenStep: FitStep | null =
        betweenSec && betweenSec > 0
          ? {
              type: 'step',
              name: 'Set Recovery',
              durationSeconds: betweenSec,
              intensity: 'recovery',
              power: parsePowerWatts(trailing, 'Recovery', ftpWatts),
            }
          : null;
      return buildSetsWithBetweenRest(sets, [innerRepeat], betweenStep);
    }
  }

  // Top-level " + " separated blocks (outside parentheses), e.g. "1x5m @ 390W + 2x1m @ 470W + 3x8s sprints"
  if (/\s\+\s/.test(line) && !/^\([^)]+\)$/.test(line)) {
    const plusParts = line.split(/\s+\+\s+/);
    if (plusParts.length > 1) {
      const combined: FitPlanItem[] = [];
      for (const part of plusParts) {
        combined.push(...parseLine(part, fallbackZone, ftpWatts));
      }
      if (combined.length > 0) return combined;
    }
  }

  // Standard repeat: "2x20' 320-340W (15m rest)" or "3x8m at 380W with 4m recovery between reps"
  const repeatMatch = line.match(/^(\d+)\s*[x×]\s*(.+)$/i);
  if (repeatMatch) {
    const repeatCount = Number(repeatMatch[1]);
    const body = repeatMatch[2]
      .replace(/\s*\bbetween\s+(?:reps|intervals|efforts|each)\b\s*$/i, '')
      .trim();
    if (repeatCount > 0) {
      let mainText = body;
      let recoveryText: string | null = null;

      // Check parenthesized recovery or cycling alternation like "4x12m (2m @ 320W / 1m @ 260W)"
      const parenMatches = [...body.matchAll(/\(([^)]+)\)/g)];
      for (let i = parenMatches.length - 1; i >= 0; i--) {
        const candidate = parenMatches[i][1];
        if (/\s*(?:\/|\+|into)\s*/i.test(candidate)) {
          const cycleSteps = parseInnerCycleParts(candidate, fallbackZone, ftpWatts);
          if (cycleSteps.length >= 2) {
            const idx = parenMatches[i].index ?? body.length;
            const trailing = body.slice(idx + parenMatches[i][0].length).trim();
            const betweenSec = parseDurationSeconds(trailing);
            const betweenStep: FitStep | null =
              betweenSec && betweenSec > 0
                ? {
                    type: 'step',
                    name: 'Set Recovery',
                    durationSeconds: betweenSec,
                    intensity: 'recovery',
                    power: parsePowerWatts(trailing, 'Recovery', ftpWatts),
                  }
                : null;
            return buildSetsWithBetweenRest(repeatCount, cycleSteps, betweenStep);
          }
        }
        if (parseDurationSeconds(candidate)) {
          recoveryText = candidate;
          const idx = parenMatches[i].index ?? body.length;
          mainText = (
            body.slice(0, idx) + body.slice(idx + parenMatches[i][0].length)
          ).trim();
          break;
        }
      }

      if (!recoveryText && /\s+(?:with|w\/)\s+/i.test(mainText)) {
        const [workPart, recPart] = mainText.split(/\s+(?:with|w\/)\s+/i, 2);
        if (parseDurationSeconds(workPart) && parseDurationSeconds(recPart)) {
          mainText = workPart.trim();
          recoveryText = recPart.trim();
        }
      }

      if (!recoveryText && /,/.test(mainText)) {
        const [workPart, recPart] = mainText.split(/,/, 2);
        if (parseDurationSeconds(workPart) && parseDurationSeconds(recPart)) {
          mainText = workPart.trim();
          recoveryText = recPart.trim();
        }
      }

      if (!recoveryText && /\s\/\s/.test(mainText)) {
        const [workPart, recPart] = mainText.split(/\s+\/\s+/, 2);
        if (parseDurationSeconds(workPart) && parseDurationSeconds(recPart)) {
          mainText = workPart.trim();
          recoveryText = recPart.trim();
        }
      }

      const workSec = parseDurationSeconds(mainText);
      const stepList: FitStep[] = [];
      if (workSec && workSec > 0) {
        stepList.push({
          type: 'step',
          name: 'Work',
          durationSeconds: workSec,
          intensity: 'active',
          power: parsePowerWatts(mainText, fallbackZone, ftpWatts),
        });
      }
      if (recoveryText) {
        const recSec = parseDurationSeconds(recoveryText);
        if (recSec && recSec > 0) {
          const recStep: FitStep = {
            type: 'step',
            name: 'Recovery',
            durationSeconds: recSec,
            intensity: 'recovery',
            power: parsePowerWatts(recoveryText, 'Recovery', ftpWatts),
          };
          if (stepList.length > 0 && repeatCount > 1) {
            return buildSetsWithBetweenRest(repeatCount, stepList, recStep);
          }
          stepList.push(recStep);
        }
      }

      if (stepList.length > 0) {
        return repeatCount === 1
          ? stepList
          : [{ type: 'repeat', repeatCount, items: stepList }];
      }
    }
  }

  // Single steady step
  const singleSec = parseDurationSeconds(line);
  if (singleSec && singleSec > 0) {
    const intensity = inferIntensity(line, 'active');
    return [
      {
        type: 'step',
        name:
          intensity === 'warmup'
            ? 'Warmup'
            : intensity === 'cooldown'
              ? 'Cooldown'
              : intensity === 'recovery'
                ? 'Recovery'
                : 'Ride',
        durationSeconds: singleSec,
        intensity,
        power: parsePowerWatts(line, fallbackZone, ftpWatts),
      },
    ];
  }

  return [];
}

/**
 * Converts a Workout into structured FIT steps & repeat blocks using absolute Watts.
 */
export function parseWorkoutToFitPlan(
  workout: Workout,
  ftpWatts = 365
): FitPlanItem[] {
  const rawText = (workout.intervals ?? '').trim();

  if (rawText.length > 0) {
    // Split on newlines, semicolons, sentence periods, or comma before main set / cooldown
    const lines = rawText
      .split(
        /\r?\n|;|(?<!\d)\.\s+|\.(?=$)|,\s*(?=(?:main\s*set\s*:|\d+\s*(?:m|min|minutes?|h)\s+(?:cool-?down|cooldown)))/i
      )
      .map((l) => l.trim())
      .filter(Boolean);

    // Try single-clause coach-style sentence parsing first (including kJ durability rides)
    if (lines.length === 1 || (!rawText.includes('\n') && /\bkj\b/i.test(rawText))) {
      const coachTarget = lines.length === 1 ? lines[0] : rawText;
      const coachItems = parseCoachStyleSentence(coachTarget, workout, ftpWatts);
      if (coachItems && coachItems.length > 0) {
        return coachItems;
      }
    }

    const items: FitPlanItem[] = [];
    for (const line of lines) {
      items.push(...parseLine(line, workout.zone, ftpWatts));
    }

    if (items.length > 0) {
      const parsedDuration = items.reduce(
        (s, item) => s + getRepeatDurationSeconds(item),
        0
      );
      const targetDuration = (workout.duration_minutes || 0) * 60;
      // If parsed intervals represent only the main set (much shorter than total ride), pad with Z2
      if (targetDuration > 0 && parsedDuration < targetDuration * 0.65) {
        return wrapWithEnduranceFill(items, workout, ftpWatts);
      }
      return items;
    }
  }

  // Fallback synthesis from duration_minutes and zone
  const totalSeconds = Math.max(
    60,
    Math.round((workout.duration_minutes || 60) * 60)
  );
  const zoneNum = getZoneNumberFromName(workout.zone);

  if (zoneNum <= 2 || totalSeconds < 30 * 60) {
    return [
      {
        type: 'step',
        name: workout.title.slice(0, 24) || 'Endurance',
        durationSeconds: totalSeconds,
        intensity: 'active',
        power: zoneToWatts(zoneNum, ftpWatts),
      },
    ];
  }

  const warmupSec = Math.min(15 * 60, Math.round(totalSeconds * 0.2));
  const cooldownSec = Math.min(10 * 60, Math.round(totalSeconds * 0.15));
  const mainSec = Math.max(60, totalSeconds - warmupSec - cooldownSec);

  return [
    {
      type: 'step',
      name: 'Warmup',
      durationSeconds: warmupSec,
      intensity: 'warmup',
      power: zoneToWatts(2, ftpWatts),
    },
    {
      type: 'step',
      name: 'Main Set',
      durationSeconds: mainSec,
      intensity: 'active',
      power: zoneToWatts(zoneNum, ftpWatts),
    },
    {
      type: 'step',
      name: 'Cooldown',
      durationSeconds: cooldownSec,
      intensity: 'cooldown',
      power: zoneToWatts(1, ftpWatts),
    },
  ];
}

/**
 * Expands FitPlanItem repeats into a flat timeline of power blocks for the mini preview chart.
 */
export function buildPowerPreviewBlocks(
  workout: Workout,
  ftpWatts = 365
): PreviewBlock[] {
  if (!isExportableWorkout(workout)) return [];

  const plan = parseWorkoutToFitPlan(workout, ftpWatts);
  const blocks: PreviewBlock[] = [];
  let cursor = 0;

  function expand(items: FitPlanItem[]) {
    for (const item of items) {
      if (item.type === 'step') {
        const avgWatts = Math.round(
          (item.power.lowWatts + item.power.highWatts) / 2
        );
        blocks.push({
          startSec: cursor,
          durationSec: item.durationSeconds,
          watts: avgWatts,
          lowWatts: item.power.lowWatts,
          highWatts: item.power.highWatts,
          intensity: item.intensity,
          label: item.name,
        });
        cursor += item.durationSeconds;
      } else {
        for (let r = 0; r < item.repeatCount; r++) {
          expand(item.items);
        }
      }
    }
  }

  expand(plan);
  return blocks;
}

export interface WeeklyZoneSplit {
  lowPct: number;
  moderatePct: number;
  highPct: number;
  totalMinutes: number;
}

/**
 * Computes the 3-zone pyramidal distribution (Z1-Z2 | Z3-Z4 | Z5+) from a week's workouts.
 */
export function computeWeeklyZoneSplit(
  workouts: Workout[],
  ftpWatts = 365
): WeeklyZoneSplit | null {
  let lowSec = 0;
  let modSec = 0;
  let highSec = 0;

  for (const w of workouts) {
    if (!isExportableWorkout(w)) continue;
    const blocks = buildPowerPreviewBlocks(w, ftpWatts);
    for (const b of blocks) {
      if (b.watts <= ftpWatts * 0.75) {
        lowSec += b.durationSec;
      } else if (b.watts <= ftpWatts * 1.05) {
        modSec += b.durationSec;
      } else {
        highSec += b.durationSec;
      }
    }
  }

  const totalSec = lowSec + modSec + highSec;
  if (totalSec <= 0) return null;

  const lowPct = Math.round((lowSec / totalSec) * 100);
  const moderatePct = Math.round((modSec / totalSec) * 100);
  const highPct = Math.max(0, 100 - lowPct - moderatePct);

  return {
    lowPct,
    moderatePct,
    highPct,
    totalMinutes: Math.round(totalSec / 60),
  };
}
