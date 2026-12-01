export interface IntervalsPowerCurvePeak {
  watts: number | null;
  wPerKg: number | null;
}

export interface IntervalsPowerCurveWindow {
  curveId: '42d' | '90d' | 's0';
  label: string;
  weightKg: number | null;
  peak5s: IntervalsPowerCurvePeak;
  peak1m: IntervalsPowerCurvePeak;
  peak3m?: IntervalsPowerCurvePeak;
  peak5m: IntervalsPowerCurvePeak;
  peak12m?: IntervalsPowerCurvePeak;
  peak20m: IntervalsPowerCurvePeak;
  peak40m?: IntervalsPowerCurvePeak;
  peak60m?: IntervalsPowerCurvePeak;
}

export interface IntervalsMmpModel {
  criticalPower: number | null;
  wPrime: number | null;
  pMax: number | null;
  ftp: number | null;
}

export interface IntervalsPowerCurveResult {
  configured: boolean;
  last42Days: IntervalsPowerCurveWindow | null;
  last90Days?: IntervalsPowerCurveWindow | null;
  currentSeason: IntervalsPowerCurveWindow | null;
  intervalsModel?: IntervalsMmpModel | null;
  error: string | null;
}

export interface TrainingPeaksModelEstimate {
  modelFtpWatts: number;
  criticalPowerWatts: number;
  wPrimeJoules: number;
  pMaxWatts: number;
  modeledCurve: {
    watts_5s: number;
    watts_1m: number;
    watts_5m: number;
    watts_20m: number;
    watts_60m: number;
  };
  sourceWindow: '90d' | '42d' | 's0';
  basis: string;
}

export interface FractionalUtilizationMetrics {
  ftpWatts: number;
  peak5mWatts: number;
  ratio: number;
  percentage: number;
  sourceCurve: '42d' | '90d' | 's0';
  directive: 'raise_ceiling_vo2max' | 'balanced' | 'raise_ftp_threshold';
}

export function selectReferencePeak5m(
  pdc: IntervalsPowerCurveResult | null | undefined
): { watts: number; sourceCurve: '42d' | '90d' | 's0' } | null {
  const watts90d = pdc?.last90Days?.peak5m.watts ?? null;
  if (watts90d !== null && watts90d > 0) {
    return { watts: watts90d, sourceCurve: '90d' };
  }
  const watts42d = pdc?.last42Days?.peak5m.watts ?? null;
  if (watts42d !== null && watts42d > 0) {
    return { watts: watts42d, sourceCurve: '42d' };
  }
  const wattsSeason = pdc?.currentSeason?.peak5m.watts ?? null;
  if (wattsSeason !== null && wattsSeason > 0) {
    return { watts: wattsSeason, sourceCurve: 's0' };
  }
  return null;
}

/**
 * Computes a TrainingPeaks / WKO5-style Power-Duration mFTP estimate from the
 * 90-day rolling MMP upper envelope (Monod-Scherrer CP + W') and Intervals MMP model.
 */
export function computeTrainingPeaksModelEstimate(
  pdc: IntervalsPowerCurveResult | null | undefined
): TrainingPeaksModelEstimate | null {
  if (!pdc) return null;

  const primary = pdc.last90Days ?? pdc.last42Days ?? pdc.currentSeason;
  const sourceWindow: '90d' | '42d' | 's0' = pdc.last90Days
    ? '90d'
    : pdc.last42Days
      ? '42d'
      : 's0';
  if (!primary) return null;

  const maxPeak = (
    pick: (w: IntervalsPowerCurveWindow) => number | null | undefined
  ): number | null => {
    const candidates = [pdc.last90Days, pdc.last42Days]
      .map((w) => (w ? pick(w) : null))
      .filter((v): v is number => v !== null && v !== undefined && v > 0);
    if (candidates.length > 0) return Math.max(...candidates);
    const seasonVal = pdc.currentSeason ? pick(pdc.currentSeason) : null;
    return seasonVal && seasonVal > 0 ? seasonVal : null;
  };

  const w5s = maxPeak((w) => w.peak5s.watts);
  const w1m = maxPeak((w) => w.peak1m.watts);
  const w3m = maxPeak((w) => w.peak3m?.watts);
  const w5m = maxPeak((w) => w.peak5m.watts);
  const w12m = maxPeak((w) => w.peak12m?.watts);
  const w20m = maxPeak((w) => w.peak20m.watts);
  const w40m = maxPeak((w) => w.peak40m?.watts);
  const w60m = maxPeak((w) => w.peak60m?.watts);

  const aerobicPoints: Array<{ sec: number; watts: number }> = [
    { sec: 180, watts: w3m ?? 0 },
    { sec: 300, watts: w5m ?? 0 },
    { sec: 720, watts: w12m ?? 0 },
    { sec: 1200, watts: w20m ?? 0 },
    { sec: 2400, watts: w40m ?? 0 },
    { sec: 3600, watts: w60m ?? 0 },
  ].filter((p) => p.watts > 0);

  // Upper-envelope 2-parameter CP + W' fit across maximal points in 3m..60m
  let bestFit: { cp: number; wPrime: number; residual: number } | null = null;
  for (let i = 0; i < aerobicPoints.length; i++) {
    for (let j = i + 1; j < aerobicPoints.length; j++) {
      const p1 = aerobicPoints[i];
      const p2 = aerobicPoints[j];
      const invDiff = 1 / p1.sec - 1 / p2.sec;
      if (invDiff <= 0) continue;
      const wPrime = (p1.watts - p2.watts) / invDiff;
      const cp = p2.watts - wPrime / p2.sec;
      if (wPrime < 6_000 || wPrime > 45_000 || cp < 100 || cp > 550) continue;

      const coversEnvelope = aerobicPoints.every(
        (pt) => cp + wPrime / pt.sec >= pt.watts * 0.985
      );
      if (!coversEnvelope) continue;

      const residual = aerobicPoints.reduce(
        (sum, pt) => sum + Math.max(0, cp + wPrime / pt.sec - pt.watts),
        0
      );
      if (!bestFit || residual < bestFit.residual) {
        bestFit = { cp, wPrime, residual };
      }
    }
  }

  const icuModel = pdc.intervalsModel;
  const cpWatts = Math.round(
    icuModel?.criticalPower ??
      bestFit?.cp ??
      (w20m ? w20m * 0.94 : w12m ? w12m * 0.9 : w5m ? w5m * 0.8 : 280)
  );
  const wPrimeJ = Math.round(icuModel?.wPrime ?? bestFit?.wPrime ?? 18_000);
  const pMaxWatts = Math.round(
    icuModel?.pMax ?? w5s ?? Math.round(cpWatts * 2.5)
  );

  // TrainingPeaks/WKO5 mFTP corresponds to ~45-60m PD asymptote (CP + W'/3600..2700)
  const envelopeFtp = Math.round(cpWatts + wPrimeJ / 3200);
  const modelFtpWatts = Math.round(
    icuModel?.ftp && icuModel.ftp > 100
      ? icuModel.ftp
      : envelopeFtp
  );

  const modeled5m = Math.max(
    w5m ?? 0,
    Math.round(cpWatts + wPrimeJ / 300),
    Math.round(modelFtpWatts * 1.15)
  );
  const modeled20m = Math.max(
    w20m ?? 0,
    Math.round(cpWatts + wPrimeJ / 1200),
    Math.round(modelFtpWatts * 1.04)
  );
  const modeled60m = Math.min(
    modeled20m,
    Math.max(w60m ?? 0, Math.round(cpWatts + wPrimeJ / 3600), modelFtpWatts - 4)
  );
  const modeled1m = Math.max(w1m ?? 0, modeled5m, Math.round(modelFtpWatts * 1.6));
  const modeled5s = Math.max(w5s ?? 0, pMaxWatts, modeled1m);

  return {
    modelFtpWatts,
    criticalPowerWatts: cpWatts,
    wPrimeJoules: wPrimeJ,
    pMaxWatts,
    modeledCurve: {
      watts_5s: modeled5s,
      watts_1m: modeled1m,
      watts_5m: modeled5m,
      watts_20m: modeled20m,
      watts_60m: modeled60m,
    },
    sourceWindow,
    basis: `Rolling ${sourceWindow} MMP upper envelope (CP ${cpWatts}W, W' ${(wPrimeJ / 1000).toFixed(1)} kJ, Pmax ${pMaxWatts}W)`,
  };
}

export function computeFractionalUtilization(
  ftpWatts: number,
  peak5mWatts: number | null | undefined,
  sourceCurve: '42d' | '90d' | 's0' = '90d'
): FractionalUtilizationMetrics | null {
  if (
    !Number.isFinite(ftpWatts) ||
    ftpWatts <= 0 ||
    peak5mWatts === null ||
    peak5mWatts === undefined ||
    !Number.isFinite(peak5mWatts) ||
    peak5mWatts <= 0
  ) {
    return null;
  }

  const rawRatio = ftpWatts / peak5mWatts;
  const ratio = Math.round(rawRatio * 1000) / 1000;
  const percentage = Math.round(rawRatio * 1000) / 10;

  let directive: FractionalUtilizationMetrics['directive'] = 'balanced';
  if (percentage >= 80) {
    directive = 'raise_ceiling_vo2max';
  } else if (percentage < 78) {
    directive = 'raise_ftp_threshold';
  }

  return {
    ftpWatts: Math.round(ftpWatts),
    peak5mWatts: Math.round(peak5mWatts),
    ratio,
    percentage,
    sourceCurve,
    directive,
  };
}
