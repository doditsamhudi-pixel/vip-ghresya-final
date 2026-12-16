import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Flame,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { fetchScheduleWib } from '../services/espnApi';
import type { AutoBillMode, GeneratedAutoBill, MatchItem } from '../types/app';
import { formatAutoBillForCopy, generateAutoBill } from '../utils/autoBillEngine';
import { getWibDateString } from '../utils/wib';
import { CountryFlagBadge } from './CountryFlagBadge';

interface AutoBillViewProps {
  todayMatches: MatchItem[];
}

export function AutoBillView({ todayMatches }: AutoBillViewProps) {
  const [poolMatches, setPoolMatches] = useState<MatchItem[]>(todayMatches);
  const [loadingPool, setLoadingPool] = useState(false);
  const [activeBill, setActiveBill] = useState<GeneratedAutoBill | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Sinkronkan pool jadwal Hari Ini + Besok WIB agar Auto Bill selalu punya pilihan cukup
  const ensurePoolMatches = async (forceFresh = false): Promise<MatchItem[]> => {
    const existingPre = poolMatches.filter((m) => m.status.state === 'pre');
    if (!forceFresh && existingPre.length >= 6) return poolMatches;

    setLoadingPool(true);
    try {
      const [today, tomorrow] = await Promise.all([
        fetchScheduleWib(getWibDateString(0), forceFresh),
        fetchScheduleWib(getWibDateString(1), forceFresh),
      ]);
      const merged = new Map<string, MatchItem>();
      for (const m of today) merged.set(m.id, m);
      for (const m of tomorrow) {
        if (!merged.has(m.id)) merged.set(m.id, m);
      }
      const list = Array.from(merged.values());
      setPoolMatches(list);
      return list;
    } catch {
      return poolMatches;
    } finally {
      setLoadingPool(false);
    }
  };

  useEffect(() => {
    if (todayMatches.length > 0 && poolMatches.length === 0) {
      setPoolMatches(todayMatches);
    }
  }, [todayMatches, poolMatches.length]);

  // Countdown 1 menit (01:00 -> 00:00) dan hapus otomatis tepat di 00:00
  useEffect(() => {
    if (!activeBill) {
      setSecondsLeft(0);
      return;
    }

    const tick = () => {
      const rem = Math.max(0, Math.ceil((activeBill.expiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem <= 0) {
        setActiveBill(null);
      }
    };

    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [activeBill]);

  const handleGenerate = async (mode: AutoBillMode) => {
    setErrorMsg(null);
    setCopied(false);
    const list = await ensurePoolMatches(false);
    const res = generateAutoBill(list, mode);
    if (!res.bill) {
      setErrorMsg(res.error || 'Gagal meracik Auto Bill saat ini.');
      return;
    }
    setActiveBill(res.bill);
  };

  const handleCopy = async () => {
    if (!activeBill) return;
    try {
      await navigator.clipboard.writeText(formatAutoBillForCopy(activeBill));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const formattedCountdown = `00:${String(secondsLeft).padStart(2, '0')}`;
  const progressPct = activeBill ? Math.round((secondsLeft / 60) * 100) : 0;

  return (
    <section className="w-full pb-20">
      {/* Header Auto Bill */}
      <div className="bg-[#0B0F14] border-b border-[#1E2631] px-3 sm:px-5 py-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-base sm:text-lg font-extrabold text-[#F4F5F6] flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#10B981]" />
              <span>Generator Auto Bill Parlay</span>
            </h1>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Racik parlay 1xBet otomatis dari jadwal valid WIB. Anti-duplikat sesi &amp; hapus otomatis dalam 1 menit.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void ensurePoolMatches(true)}
            disabled={loadingPool}
            aria-label="Muat ulang pool pertandingan"
            className="h-9 w-9 rounded-lg bg-[#11161D] border border-[#1E2631] flex items-center justify-center text-[#9CA3AF] hover:text-[#10B981] cursor-pointer shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${loadingPool ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Dua Tombol Mode: SAVE & BRUTAL */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleGenerate('SAVE')}
            disabled={loadingPool}
            className="min-h-[52px] px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120B] flex items-center justify-between gap-3 cursor-pointer transition-colors disabled:opacity-60"
          >
            <div className="flex items-center gap-2.5 text-left">
              <ShieldCheck className="h-5 w-5 shrink-0" />
              <div>
                <span className="block font-display text-sm font-extrabold">
                  Mode SAVE (Aman &amp; Variatif)
                </span>
                <span className="block text-[10px] font-semibold opacity-80">
                  Kombinasi AH, Total Asia, Corner, BTTS &amp; Team Total
                </span>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleGenerate('BRUTAL')}
            disabled={loadingPool}
            className="min-h-[52px] px-4 py-2.5 rounded-xl bg-[#131A23] hover:bg-[#1A2330] border border-[#F59E0B]/50 text-[#F4F5F6] flex items-center justify-between gap-3 cursor-pointer transition-colors disabled:opacity-60"
          >
            <div className="flex items-center gap-2.5 text-left">
              <Flame className="h-5 w-5 text-[#F59E0B] shrink-0" />
              <div>
                <span className="block font-display text-sm font-extrabold text-[#F59E0B]">
                  Mode BRUTAL (Berani &amp; Tajam)
                </span>
                <span className="block text-[10px] text-[#D1D5DB]">
                  Garis tinggi sesuai statistik (Over 3.0+, 11.5 Corner, Combo)
                </span>
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Hasil Racikan Bill & Timer 1 Menit */}
      <div className="px-3 sm:px-5 pt-4 space-y-4">
        {errorMsg && (
          <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/35 p-3.5 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        {activeBill ? (
          <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] overflow-hidden">
            {/* Bar Countdown 01:00 -> 00:00 */}
            <div className="px-4 py-3 bg-[#0B0F14] border-b border-[#1E2631] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded font-mono text-[10px] font-extrabold ${
                      activeBill.mode === 'SAVE'
                        ? 'bg-[#10B981] text-[#04120B]'
                        : 'bg-[#F59E0B] text-[#1A1202]'
                    }`}
                  >
                    AUTO BILL {activeBill.mode}
                  </span>
                  <span className="font-mono text-xs text-[#9CA3AF]">
                    {activeBill.legs.length} Partai
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 font-mono text-xs font-extrabold text-[#EF4444] tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    <span>{formattedCountdown}</span>
                  </span>

                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="h-8 px-3 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#04120B] font-display text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Tersalin' : 'Salin Bill'}</span>
                  </button>
                </div>
              </div>

              {/* Progress bar mundur */}
              <div className="h-1.5 w-full rounded-full bg-[#131A23] overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    secondsLeft <= 15 ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Daftar Leg Parlay */}
            <div className="divide-y divide-[#1E2631]">
              {activeBill.legs.map((leg, index) => (
                <div key={leg.matchId} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-5 w-5 rounded bg-[#131A23] border border-[#1E2631] font-mono text-[10px] font-bold text-[#10B981] flex items-center justify-center shrink-0">
                        {index + 1}
                      </span>
                      <CountryFlagBadge country={leg.country} />
                      <span className="text-[#9CA3AF] truncate">{leg.leagueName}</span>
                    </div>
                    <span className="font-mono text-[#10B981] font-bold">
                      {leg.kickoffWib} WIB
                    </span>
                  </div>

                  <p className="font-display text-sm sm:text-base font-extrabold text-[#F4F5F6]">
                    {leg.homeName} vs {leg.awayName}
                  </p>

                  <div className="rounded-xl bg-[#07090C] border border-[#1E2631] p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="block font-mono text-[10px] uppercase text-[#9CA3AF]">
                        {leg.marketCategory}
                      </span>
                      <span className="font-display text-sm font-extrabold text-[#10B981]">
                        {leg.pickLabel}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded bg-[#10B981]/15 text-[#10B981]">
                      {leg.confidence}% Conf
                    </span>
                  </div>

                  <p className="text-xs text-[#D1D5DB] leading-relaxed">{leg.reason}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-8 text-center space-y-2">
            <Sparkles className="h-8 w-8 text-[#10B981] mx-auto" />
            <h2 className="font-display text-sm sm:text-base font-extrabold text-[#F4F5F6]">
              Siap Meracik Auto Bill Eksklusif
            </h2>
            <p className="text-xs text-[#9CA3AF] max-w-md mx-auto leading-relaxed">
              Pilih <span className="text-[#10B981] font-semibold">Mode SAVE</span> atau{' '}
              <span className="text-[#F59E0B] font-semibold">Mode BRUTAL</span> di atas. Setiap bill baru tidak akan mengulang kombinasi sebelumnya dalam sesi yang sama dan otomatis hilang tepat 60 detik setelah dibuat.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
