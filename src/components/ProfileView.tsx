'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Save, Sparkles, User, Zap } from 'lucide-react';
import { saveAthleteProfileAction } from '@/app/actions/profile';
import { parseApiResponse } from '@/lib/http';
import {
  computeFractionalUtilization,
  selectReferencePeak5m,
  type IntervalsPowerCurveResult,
} from '@/lib/intervals/pdc';
import type { AthleteProfile, EstimatedPowerCurve } from '@/types/training';

interface ProfileViewProps {
  profile: AthleteProfile;
  powerCurves: IntervalsPowerCurveResult;
  userEmail: string;
}

export function ProfileView({
  profile,
  powerCurves,
  userEmail,
}: ProfileViewProps) {
  const router = useRouter();
  const [age, setAge] = useState<string>(
    profile.age !== null ? String(profile.age) : ''
  );
  const [weightKg, setWeightKg] = useState<string>(
    profile.weight_kg !== null ? String(profile.weight_kg) : ''
  );
  const [powerData, setPowerData] = useState<string>(
    profile.current_power_data ?? ''
  );
  const [ftp, setFtp] = useState<number>(profile.ai_estimated_ftp || 365);
  const [rationale, setRationale] = useState<string | null>(
    profile.ftp_rationale
  );
  const [estimatedCurve, setEstimatedCurve] =
    useState<EstimatedPowerCurve | null>(profile.estimated_power_curve ?? null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isEstimating, setIsEstimating] = useState(false);
  const [isSaving, startSaveTransition] = useTransition();

  const parsedWeight = Number(weightKg);
  const hasWeight = Number.isFinite(parsedWeight) && parsedWeight > 0;
  const wPerKg = hasWeight ? (ftp / parsedWeight).toFixed(2) : null;

  const pdc42 = powerCurves.last42Days;
  const ref5m = selectReferencePeak5m(powerCurves);
  const peak5sWatts = estimatedCurve?.watts_5s ?? pdc42?.peak5s.watts ?? null;
  const peak1mWatts = estimatedCurve?.watts_1m ?? pdc42?.peak1m.watts ?? null;
  const peak5mWatts = estimatedCurve?.watts_5m ?? ref5m?.watts ?? null;
  const peak20mWatts =
    estimatedCurve?.watts_20m ?? pdc42?.peak20m.watts ?? null;
  const peak60mWatts = estimatedCurve?.watts_60m ?? null;

  const fracUtil = computeFractionalUtilization(
    ftp,
    peak5mWatts,
    ref5m?.sourceCurve ?? '42d'
  );
  const formatPeak = (watts: number | null) =>
    watts !== null ? `${watts}W` : '--';
  const formatPeakWkg = (watts: number | null) =>
    watts !== null && hasWeight ? `${(watts / parsedWeight).toFixed(2)} W/kg` : '-- W/kg';

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);

    startSaveTransition(async () => {
      try {
        const saved = await saveAthleteProfileAction({
          age: age ? Number(age) : null,
          weightKg: weightKg ? Number(weightKg) : null,
          currentPowerData: powerData || null,
          aiEstimatedFtp: ftp,
        });
        setFtp(saved.ai_estimated_ftp);
        setStatusMsg('Profile saved.');
        router.refresh();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not save profile.'
        );
      }
    });
  }

  async function handleRecalculateFtp() {
    setStatusMsg(null);
    setErrorMsg(null);
    setIsEstimating(true);
    try {
      const res = await fetch('/api/estimate-ftp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          age: age ? Number(age) : null,
          weightKg: weightKg ? Number(weightKg) : null,
          currentPowerData: powerData || null,
          baselineFtp: ftp,
        }),
      });
      const payload = await parseApiResponse<{
        profile?: AthleteProfile;
      }>(res, 'Unable to estimate FTP');
      if (!payload.profile) {
        throw new Error('Unable to estimate FTP.');
      }
      setFtp(payload.profile.ai_estimated_ftp);
      setRationale(payload.profile.ftp_rationale);
      setEstimatedCurve(payload.profile.estimated_power_curve ?? null);
      setStatusMsg(`AI FTP & Power Curve updated (${payload.profile.ai_estimated_ftp} W).`);
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to estimate FTP.'
      );
    } finally {
      setIsEstimating(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {/* AI FTP Hero Block */}
      <section className="rounded-lg border border-[#1E3352] bg-[#132238] p-5 text-white shadow-[0_1px_3px_rgba(16,24,40,0.12)] sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-[#7DD3FC] uppercase">
              <Zap className="h-3.5 w-3.5" />
              AI-Estimated FTP Engine
            </div>
            <div className="mt-2.5 flex items-baseline gap-3">
              <span className="font-mono text-4xl font-bold tracking-tight tabular-nums">
                {ftp}W
              </span>
              {wPerKg ? (
                <span className="rounded bg-[#0077C8] px-2 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
                  {wPerKg} W/KG
                </span>
              ) : null}
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-[#CBD5E1]">
              {rationale ||
                'All generated training blocks and .FIT workout targets derive absolute Wattage directly from this FTP.'}
            </p>
          </div>

          <button
            type="button"
            disabled={isEstimating || isSaving}
            onClick={handleRecalculateFtp}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-md bg-white px-4 font-mono text-[11px] font-semibold text-[#132238] uppercase transition hover:bg-[#EFF6FF] disabled:opacity-60 sm:h-9"
          >
            {isEstimating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Analyzing…
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 text-[#0077C8]" />
                Recalculate AI FTP
              </>
            )}
          </button>
        </div>
      </section>

      {/* AI-Estimated Power Curve & Fractional Utilization Strip */}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#E1E5EB] bg-[#E1E5EB] font-mono shadow-[0_1px_2px_rgba(16,24,40,0.05)] sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: '5S PEAK',
            value: formatPeak(peak5sWatts),
            sub: formatPeakWkg(peak5sWatts),
          },
          {
            label: '1M PEAK',
            value: formatPeak(peak1mWatts),
            sub: formatPeakWkg(peak1mWatts),
          },
          {
            label: '5M PEAK',
            value: formatPeak(peak5mWatts),
            sub: formatPeakWkg(peak5mWatts),
          },
          {
            label: '20M PEAK',
            value: formatPeak(peak20mWatts),
            sub: formatPeakWkg(peak20mWatts),
          },
          {
            label: '60M PEAK',
            value: formatPeak(peak60mWatts),
            sub: formatPeakWkg(peak60mWatts),
          },
          {
            label: 'FRAC UTIL',
            value: fracUtil ? `${fracUtil.percentage}%` : '--',
            sub: peak5mWatts ? `${ftp}/${peak5mWatts}W` : 'FTP ÷ 5M',
          },
        ].map((cell, idx) => (
          <div
            key={cell.label}
            className={`px-3.5 py-3 ${idx === 5 ? 'bg-[#EFF6FF] text-[#1B2733]' : 'bg-white text-[#1B2733]'}`}
          >
            <div
              className={`text-[10px] font-semibold tracking-wider uppercase ${idx === 5 ? 'text-[#0077C8]' : 'text-[#64748B]'}`}
            >
              {cell.label}
            </div>
            <div className="mt-1 text-sm font-bold tabular-nums sm:text-base">
              {cell.value}
            </div>
            <div className="mt-0.5 text-[10px] font-normal text-[#64748B] tabular-nums">
              {cell.sub}
            </div>
          </div>
        ))}
      </section>

      {/* Athlete Profile Form */}
      <section className="rounded-lg border border-[#E1E5EB] bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.06)] sm:p-6">
        <div className="mb-5 flex items-center gap-3.5 border-b border-[#E1E5EB] pb-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#F8FAFC] text-[#0077C8] ring-1 ring-[#E1E5EB]">
            <User className="h-4 w-4 stroke-[2]" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-[#1B2733]">
              Athlete Profile
            </h1>
            <p className="font-mono text-xs text-[#64748B]">{userEmail}</p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {errorMsg ? (
            <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 font-mono text-xs font-medium text-[#991B1B]">
              {errorMsg}
            </div>
          ) : null}
          {statusMsg ? (
            <div className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 font-mono text-xs font-medium text-[#15803D]">
              {statusMsg}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-age"
                className="mb-1.5 block font-mono text-[11px] font-semibold tracking-wider text-[#64748B] uppercase"
              >
                Age
              </label>
              <input
                id="profile-age"
                type="number"
                min={14}
                max={95}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="26"
                className="w-full rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-base font-medium text-[#1B2733] placeholder:text-[#94A3B8] focus:border-[#0077C8] focus:bg-white focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="profile-weight"
                className="mb-1.5 block font-mono text-[11px] font-semibold tracking-wider text-[#64748B] uppercase"
              >
                Weight (kg)
              </label>
              <input
                id="profile-weight"
                type="number"
                min={40}
                max={140}
                step={0.1}
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="68.0"
                className="w-full rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-base font-medium text-[#1B2733] placeholder:text-[#94A3B8] focus:border-[#0077C8] focus:bg-white focus:outline-none sm:text-sm"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-power-data"
              className="mb-1.5 block font-mono text-[11px] font-semibold tracking-wider text-[#64748B] uppercase"
            >
              Current Power Data &amp; Best Efforts
            </label>
            <textarea
              id="profile-power-data"
              rows={4}
              value={powerData}
              onChange={(e) => setPowerData(e.target.value)}
              placeholder="1m: 620W · 5m: 440W · 8m uphill max: 405W · 20m: 385W · Recent 4x8m avg 390W"
              className="w-full rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-base leading-relaxed text-[#1B2733] placeholder:text-[#94A3B8] focus:border-[#0077C8] focus:bg-white focus:outline-none sm:text-xs"
            />
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={isSaving || isEstimating}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-[#0077C8] px-4 font-mono text-[11px] font-semibold text-white uppercase transition hover:bg-[#0062A3] disabled:opacity-60 sm:h-9 sm:w-auto"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  Save Profile
                </>
              )}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
