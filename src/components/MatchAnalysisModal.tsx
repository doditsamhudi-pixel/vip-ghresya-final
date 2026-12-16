import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpRight,
  CheckCircle2,
  CornerDownRight,
  Flame,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { fetchMatchSummary } from '../services/espnApi';
import type {
  LineupPlayer,
  MatchItem,
  MatchLiveStats,
  MatchSummaryData,
} from '../types/app';
import { buildFullMatchAnalysis } from '../utils/analysisEngine';
import {
  formatWibShortDate,
  formatWibShortDateYear,
  formatWibTime,
  isActiveLiveMatch,
  isFinishedMatch,
} from '../utils/wib';
import { ClubCrest } from './ClubCrest';
import { CountryFlagBadge } from './CountryFlagBadge';
import { PitchFormationView } from './PitchFormationView';

interface MatchAnalysisModalProps {
  match: MatchItem | null;
  onClose: () => void;
}

type ModalSubTab = 'analysis' | 'stats' | 'lineup' | 'history_h2h' | 'standings';
type StatsPeriod = 'full' | 'firstHalf' | 'secondHalf';

function StatComparisonBar({
  label,
  homeVal,
  awayVal,
  homeDisplay,
  awayDisplay,
  suffix = '',
}: {
  label: string;
  homeVal: number;
  awayVal: number;
  homeDisplay?: string;
  awayDisplay?: string;
  suffix?: string;
}) {
  const total = Math.max(0.0001, homeVal + awayVal);
  const homePct = homeVal === 0 && awayVal === 0 ? 50 : Math.round((homeVal / total) * 100);
  const awayPct = 100 - homePct;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between font-mono text-xs gap-2">
        <span className="font-bold text-[#10B981] tabular-nums">
          {homeDisplay ?? `${homeVal}${suffix}`}
        </span>
        <span className="text-[11px] font-sans text-[#D1D5DB] text-center">{label}</span>
        <span className="font-bold text-[#3B82F6] tabular-nums">
          {awayDisplay ?? `${awayVal}${suffix}`}
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-[#131A23] overflow-hidden flex gap-0.5">
        <div className="h-full bg-[#10B981] transition-all" style={{ width: `${homePct}%` }} />
        <div className="h-full bg-[#3B82F6] transition-all" style={{ width: `${awayPct}%` }} />
      </div>
    </div>
  );
}

function PlayerSquadRow({ player }: { player: LineupPlayer }) {
  const [imgErr, setImgErr] = useState(false);

  return (
    <div className="py-2 flex items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-mono text-[11px] font-bold text-[#6B7280] w-5 text-right shrink-0">
          {player.number ?? '-'}
        </span>

        <div className="h-6 w-6 rounded-full bg-[#131A23] border border-[#243040] overflow-hidden flex items-center justify-center shrink-0">
          {player.photo && !imgErr ? (
            <img
              src={player.photo}
              alt={player.name}
              referrerPolicy="no-referrer"
              onError={() => setImgErr(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="font-mono text-[9px] font-bold text-[#9CA3AF]">
              {player.pos}
            </span>
          )}
        </div>

        {player.flag && (
          <CountryFlagBadge country={player.flag} size="sm" />
        )}

        <span className="text-[#F4F5F6] font-medium truncate">
          {player.name}
          {player.isCaptain && (
            <span className="ml-1 font-mono text-[10px] font-extrabold text-[#F59E0B]">
              (C)
            </span>
          )}
          {player.pos === 'GK' && (
            <span className="ml-1 font-mono text-[10px] font-bold text-[#3B82F6]">
              (G)
            </span>
          )}
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {(player.goals ?? 0) > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] font-mono text-[10px] font-bold">
            ⚽{player.goals && player.goals > 1 ? ` ${player.goals}` : ''}
          </span>
        )}
        {(player.assists ?? 0) > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/15 text-[#3B82F6] font-mono text-[10px] font-bold">
            A{player.assists && player.assists > 1 ? player.assists : ''}
          </span>
        )}
        {(player.yellowCards ?? 0) > 0 && (
          <span
            title="Kartu Kuning"
            className="inline-block h-3 w-2 rounded-[2px] bg-[#FACC15]"
          />
        )}
        {(player.redCards ?? 0) > 0 && (
          <span
            title="Kartu Merah"
            className="inline-block h-3 w-2 rounded-[2px] bg-[#EF4444]"
          />
        )}
        {player.subbedOut && (
          <ArrowDownRight className="h-3.5 w-3.5 text-[#EF4444]" />
        )}
        {player.subbedIn && (
          <ArrowUpRight className="h-3.5 w-3.5 text-[#10B981]" />
        )}
        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#131A23] text-[#9CA3AF] w-8 text-center">
          {player.pos}
        </span>
      </div>
    </div>
  );
}

export function MatchAnalysisModal({ match, onClose }: MatchAnalysisModalProps) {
  const [subTab, setSubTab] = useState<ModalSubTab>('analysis');
  const [statsPeriod, setStatsPeriod] = useState<StatsPeriod>('full');
  const [summary, setSummary] = useState<MatchSummaryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = async (target: MatchItem, forceFresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMatchSummary(target, forceFresh);
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat detail pertandingan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!match) return;
    const finished = isFinishedMatch(match);
    setSubTab(finished ? 'stats' : 'analysis');
    setStatsPeriod('full');
    setSummary(null);
    void loadSummary(match, false);
  }, [match]);

  const analysis = useMemo(
    () => (match ? buildFullMatchAnalysis(match, summary) : null),
    [match, summary]
  );

  if (!match || !analysis) return null;

  const live = isActiveLiveMatch(match);
  const finished = isFinishedMatch(match);

  // Aturan mutlak: Laga selesai (FT/AET/PEN) menyembunyikan tab "Analisis 1xBet"
  const availableTabs: { id: ModalSubTab; label: string }[] = finished
    ? [
        { id: 'stats', label: 'Statistik' },
        { id: 'lineup', label: 'Lineup' },
        { id: 'history_h2h', label: '5 Laga & H2H' },
        { id: 'standings', label: 'Klasemen' },
      ]
    : [
        { id: 'analysis', label: 'Analisis 1xBet' },
        { id: 'stats', label: 'Statistik' },
        { id: 'lineup', label: 'Lineup' },
        { id: 'history_h2h', label: '5 Laga & H2H' },
        { id: 'standings', label: 'Klasemen' },
      ];

  const activeSubTab: ModalSubTab =
    finished && subTab === 'analysis' ? 'stats' : subTab;

  const fullStats = summary?.statsByPeriod?.full ?? summary?.matchStats ?? match.liveStats;
  const periodStats: MatchLiveStats | null =
    statsPeriod === 'firstHalf'
      ? summary?.statsByPeriod?.firstHalf ?? null
      : statsPeriod === 'secondHalf'
        ? summary?.statsByPeriod?.secondHalf ?? null
        : fullStats;

  const goalEvents = (summary?.keyEvents ?? match.events ?? []).filter(
    (e) => e.type === 'goal' || e.type === 'penalty' || e.type === 'own_goal'
  );
  const homeGoalsEvents = goalEvents.filter((e) => e.side === 'home');
  const awayGoalsEvents = goalEvents.filter((e) => e.side === 'away');

  const hasLineupData =
    (summary?.homeLineup.starters.length ?? 0) > 0 ||
    (summary?.awayLineup.starters.length ?? 0) > 0;

  const homeCoachDisplay =
    summary?.homeLineup.coachName || analysis.coachAndInternal.homeCoach;
  const awayCoachDisplay =
    summary?.awayLineup.coachName || analysis.coachAndInternal.awayCoach;

  const homeSubsEvents = (summary?.substitutions ?? []).filter((s) => s.side === 'home');
  const awaySubsEvents = (summary?.substitutions ?? []).filter((s) => s.side === 'away');

  const homeInjuries = (summary?.injuries ?? []).filter((i) => i.side === 'home');
  const awayInjuries = (summary?.injuries ?? []).filter((i) => i.side === 'away');

  return (
    <div
      className="fixed inset-0 z-40 bg-[#07090C] text-[#F4F5F6] flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail ${match.home.name} vs ${match.away.name}`}
    >
      {/* Top Bar Modal Full-Screen */}
      <header className="w-full h-14 px-3 sm:px-5 border-b border-[#1E2631] bg-[#0B0F14] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] px-3 rounded-xl bg-[#11161D] hover:bg-[#19212B] border border-[#1E2631] flex items-center gap-1.5 text-xs font-bold text-[#F4F5F6] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 text-[#10B981]" />
          <span>Kembali</span>
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <CountryFlagBadge country={match.league.country} />
          <span className="font-display text-xs font-bold text-[#D1D5DB] truncate">
            {match.league.name}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void loadSummary(match, true)}
          disabled={loading}
          aria-label="Muat ulang data detail"
          className="min-h-[40px] min-w-[40px] rounded-xl bg-[#11161D] border border-[#1E2631] flex items-center justify-center text-[#9CA3AF] hover:text-[#10B981] cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </header>

      {/* Scrollable Workspace */}
      <div className="flex-1 overflow-y-auto">
        {/* Header Pertandingan Ala Flashscore */}
        <div className="bg-[#0B0F14] border-b border-[#1E2631] px-4 py-4">
          <div className="max-w-4xl mx-auto grid grid-cols-3 items-center gap-2">
            <div className="flex flex-col items-center text-center gap-2">
              <ClubCrest name={match.home.name} logo={match.home.logo} size="lg" />
              <span className="font-display text-xs sm:text-sm font-bold text-[#F4F5F6] leading-tight">
                {match.home.name}
              </span>
              {analysis.homeStats.rank && (
                <span className="font-mono text-[10px] text-[#9CA3AF]">
                  Peringkat #{analysis.homeStats.rank}
                </span>
              )}
            </div>

            <div className="flex flex-col items-center text-center">
              <span
                className={`px-2.5 py-0.5 rounded font-mono text-[11px] font-extrabold mb-1.5 ${
                  live
                    ? 'bg-[#EF4444]/15 text-[#EF4444]'
                    : finished
                      ? 'bg-[#131A23] text-[#E5E7EB]'
                      : 'bg-[#10B981]/15 text-[#10B981]'
                }`}
              >
                {live
                  ? match.status.short === 'HT'
                    ? 'PARUH WAKTU (HT)'
                    : `LIVE ${match.status.elapsed ?? 1}'`
                  : finished
                    ? `${match.status.short || 'FT'} · SELESAI`
                    : `${formatWibTime(match.dateIso)} WIB`}
              </span>

              <div className="font-mono text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums text-[#F4F5F6]">
                {match.goals.home !== null && match.goals.away !== null
                  ? `${match.goals.home} : ${match.goals.away}`
                  : 'VS'}
              </div>

              <span className="mt-1 font-mono text-[10px] text-[#9CA3AF]">
                {finished
                  ? formatWibShortDate(match.dateIso)
                  : `${formatWibShortDate(match.dateIso)} · Proyeksi ${analysis.projectedHomeGoals} - ${analysis.projectedAwayGoals}`}
              </span>
            </div>

            <div className="flex flex-col items-center text-center gap-2">
              <ClubCrest name={match.away.name} logo={match.away.logo} size="lg" />
              <span className="font-display text-xs sm:text-sm font-bold text-[#F4F5F6] leading-tight">
                {match.away.name}
              </span>
              {analysis.awayStats.rank && (
                <span className="font-mono text-[10px] text-[#9CA3AF]">
                  Peringkat #{analysis.awayStats.rank}
                </span>
              )}
            </div>
          </div>

          {/* Pencetak Gol & Menit Kejadian (Muncul pada laga LIVE & FT) */}
          {(finished || live) && goalEvents.length > 0 && (
            <div className="max-w-4xl mx-auto mt-3 pt-3 border-t border-[#1E2631] grid grid-cols-2 gap-3 text-[11px]">
              <div className="space-y-1 text-right pr-2 border-r border-[#1E2631]">
                {homeGoalsEvents.map((ev, idx) => (
                  <div
                    key={`hg_${ev.minute}_${idx}`}
                    className="flex items-center justify-end gap-1.5 text-[#D1D5DB]"
                  >
                    <span className="truncate font-medium">
                      {ev.playerName || match.home.shortName}
                      {ev.type === 'penalty'
                        ? ' (Pen.)'
                        : ev.type === 'own_goal'
                          ? ' (OG)'
                          : ''}
                    </span>
                    <span className="font-mono font-bold text-[#10B981] shrink-0">
                      {ev.minute}&apos; ⚽
                    </span>
                  </div>
                ))}
              </div>
              <div className="space-y-1 text-left pl-2">
                {awayGoalsEvents.map((ev, idx) => (
                  <div
                    key={`ag_${ev.minute}_${idx}`}
                    className="flex items-center justify-start gap-1.5 text-[#D1D5DB]"
                  >
                    <span className="font-mono font-bold text-[#3B82F6] shrink-0">
                      ⚽ {ev.minute}&apos;
                    </span>
                    <span className="truncate font-medium">
                      {ev.playerName || match.away.shortName}
                      {ev.type === 'penalty'
                        ? ' (Pen.)'
                        : ev.type === 'own_goal'
                          ? ' (OG)'
                          : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sub-Navigasi Modal */}
        <div className="sticky top-0 z-20 bg-[#0D1218] border-b border-[#1E2631] px-3 sm:px-5">
          <div className="max-w-4xl mx-auto flex gap-1.5 overflow-x-auto no-scrollbar py-2">
            {availableTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3.5 h-9 rounded-lg font-display text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  activeSubTab === tab.id
                    ? 'bg-[#10B981] text-[#04120B]'
                    : 'bg-[#11161D] text-[#9CA3AF] hover:text-[#F4F5F6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Isi Tab Modal */}
        <div className="max-w-4xl mx-auto p-3.5 sm:p-5 space-y-4 pb-10">
          {loading && !summary && (
            <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-3.5 text-xs text-[#9CA3AF] flex items-center gap-2">
              <RefreshCw className="h-3.5 w-3.5 text-[#10B981] animate-spin" />
              <span>
                Menggabungkan data ESPN, API-Football &amp; TheSportsDB (statistik, pelatih, formasi, 5 laga &amp; H2H)...
              </span>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/35 p-3 text-xs text-red-200">
              {error}
            </div>
          )}

          {/* TAB 1 (KHUSUS PRE-MATCH / BELUM SELESAI): ANALISIS 1XBET */}
          {activeSubTab === 'analysis' && !finished && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl bg-[#0D1218] border border-[#10B981]/40 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[#10B981]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span className="font-mono text-[10px] font-extrabold uppercase tracking-wider">
                      Pilihan Sangat Pantas
                    </span>
                  </div>
                  <p className="font-display text-base font-extrabold text-[#F4F5F6]">
                    {analysis.bestPick.market}
                  </p>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    {analysis.bestPick.reason}
                  </p>
                </div>

                <div className="rounded-2xl bg-[#0D1218] border border-[#EF4444]/40 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[#EF4444]">
                    <XCircle className="h-4 w-4 shrink-0" />
                    <span className="font-mono text-[10px] font-extrabold uppercase tracking-wider">
                      Pilihan Sangat Tidak Disarankan
                    </span>
                  </div>
                  <p className="font-display text-base font-extrabold text-[#F4F5F6]">
                    {analysis.avoidPick.market}
                  </p>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    {analysis.avoidPick.reason}
                  </p>
                </div>

                <div className="rounded-2xl bg-[#0D1218] border border-[#F59E0B]/40 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[#F59E0B]">
                    <Flame className="h-4 w-4 shrink-0" />
                    <span className="font-mono text-[10px] font-extrabold uppercase tracking-wider">
                      Bahayanya {analysis.dangerSide.team}
                    </span>
                  </div>
                  <p className="font-display text-sm font-extrabold text-[#F4F5F6]">
                    Waspada {analysis.dangerSide.teamName}
                  </p>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    {analysis.dangerSide.reason}
                  </p>
                </div>

                <div className="rounded-2xl bg-[#0D1218] border border-[#3B82F6]/40 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[#3B82F6]">
                    <Users className="h-4 w-4 shrink-0" />
                    <span className="font-mono text-[10px] font-extrabold uppercase tracking-wider">
                      Pelatih, Taktik &amp; Internal Tim
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-[#E5E7EB] space-y-0.5">
                    <p>
                      Pelatih Home:{' '}
                      <span className="text-[#10B981]">{homeCoachDisplay}</span>
                    </p>
                    <p>
                      Pelatih Away:{' '}
                      <span className="text-[#3B82F6]">{awayCoachDisplay}</span>
                    </p>
                  </div>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    {analysis.coachAndInternal.tacticalSummary}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                    {analysis.coachAndInternal.absenceImpact}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-extrabold text-[#F4F5F6]">
                    Rekomendasi Lengkap Pasar 1xBet
                  </h3>
                  <span className="font-mono text-[10px] text-[#9CA3AF]">
                    1 {analysis.homeWinProb}% · X {analysis.drawProb}% · 2 {analysis.awayWinProb}%
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {analysis.markets1xBet.map((m) => (
                    <div
                      key={m.category}
                      className="rounded-xl bg-[#07090C] border border-[#1E2631] p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#9CA3AF]">
                          {m.category}
                        </span>
                        <span className="font-mono text-[11px] font-extrabold text-[#10B981]">
                          {m.confidence}%
                        </span>
                      </div>
                      <p className="font-display text-xs sm:text-sm font-bold text-[#F4F5F6]">
                        {m.market}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF] leading-snug">
                        {m.rationale}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-[#F4F5F6] flex items-center gap-1.5">
                      <CornerDownRight className="h-4 w-4 text-[#10B981]" />
                      <span>Analisis Mendalam Corner</span>
                    </h3>
                    <span className="font-mono text-xs font-bold text-[#10B981]">
                      HT {analysis.projectedHtCorners} · FT {analysis.projectedFtCorners}
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs text-[#D1D5DB] leading-relaxed">
                    <p>{analysis.cornerDeepAnalysis.htOutlook}</p>
                    <p>{analysis.cornerDeepAnalysis.ftOutlook}</p>
                    <p className="text-[#9CA3AF]">
                      {analysis.cornerDeepAnalysis.wingerAndSetPieceFactor}
                    </p>
                    <p className="text-[#9CA3AF]">
                      {analysis.cornerDeepAnalysis.tacticalAndEarlyGoalEffect}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-[#F4F5F6] flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-[#F59E0B]" />
                      <span>Analisis Mendalam BTTS</span>
                    </h3>
                    <span className="font-mono text-xs font-bold text-[#F59E0B]">
                      {analysis.bttsProb}% Ya
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs text-[#D1D5DB] leading-relaxed">
                    <p>{analysis.bttsDeepAnalysis.attackVsDefenseSummary}</p>
                    <p className="text-[#9CA3AF]">
                      {analysis.bttsDeepAnalysis.sosCalibrationNote}
                    </p>
                    <p className="font-semibold text-[#10B981]">
                      {analysis.bttsDeepAnalysis.verdict}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#1E2631] flex items-center justify-between">
                  <h3 className="font-display text-sm font-extrabold text-[#F4F5F6]">
                    Perbandingan Statistik Home vs Away (FootyStats)
                  </h3>
                  <span className="font-mono text-[10px] text-[#9CA3AF]">
                    Basis {Math.max(analysis.homeStats.matchesCount, analysis.awayStats.matchesCount)} laga
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#07090C] border-b border-[#1E2631] text-[#9CA3AF] font-mono">
                      <tr>
                        <th className="py-2.5 px-4 text-left">{match.home.shortName}</th>
                        <th className="py-2.5 px-2 text-center">Metrik</th>
                        <th className="py-2.5 px-4 text-right">{match.away.shortName}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2631] font-mono">
                      {[
                        {
                          label: 'Avg Gol Cetak',
                          h: analysis.homeStats.avgScored.toFixed(2),
                          a: analysis.awayStats.avgScored.toFixed(2),
                        },
                        {
                          label: 'Avg Kebobolan',
                          h: analysis.homeStats.avgConceded.toFixed(2),
                          a: analysis.awayStats.avgConceded.toFixed(2),
                        },
                        {
                          label: 'Avg Total Gol',
                          h: analysis.homeStats.avgTotalGoals.toFixed(2),
                          a: analysis.awayStats.avgTotalGoals.toFixed(2),
                        },
                        {
                          label: 'BTTS Rate',
                          h: `${analysis.homeStats.bttsRate}%`,
                          a: `${analysis.awayStats.bttsRate}%`,
                        },
                        {
                          label: 'Over 2.5 Rate',
                          h: `${analysis.homeStats.over25Rate}%`,
                          a: `${analysis.awayStats.over25Rate}%`,
                        },
                        {
                          label: 'Estimasi Corner',
                          h: `${analysis.homeStats.estAvgCorners}`,
                          a: `${analysis.awayStats.estAvgCorners}`,
                        },
                        {
                          label: 'Estimasi Kartu',
                          h: `${analysis.homeStats.estAvgCards}`,
                          a: `${analysis.awayStats.estAvgCards}`,
                        },
                        {
                          label: 'Form 5 Laga',
                          h: analysis.homeStats.formString,
                          a: analysis.awayStats.formString,
                        },
                        {
                          label: 'Bobot Lawan (SoS)',
                          h: `${analysis.homeStats.sosFactor}x`,
                          a: `${analysis.awayStats.sosFactor}x`,
                        },
                      ].map((row) => (
                        <tr key={row.label} className="hover:bg-[#11161D]">
                          <td className="py-2.5 px-4 text-left font-bold text-[#10B981]">
                            {row.h}
                          </td>
                          <td className="py-2.5 px-2 text-center font-sans text-[#9CA3AF]">
                            {row.label}
                          </td>
                          <td className="py-2.5 px-4 text-right font-bold text-[#3B82F6]">
                            {row.a}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: STATISTIK ALA FLASHSCORE ([PERTANDINGAN] [PARUH PERTAMA] [PARUH KEDUA]) */}
          {activeSubTab === 'stats' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-4">
                {/* Tombol Filter Periode Statistik */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-extrabold text-[#F4F5F6]">
                    Statistik Pertandingan
                  </h3>

                  <div className="inline-flex rounded-xl bg-[#07090C] border border-[#1E2631] p-1 gap-1">
                    {(
                      [
                        { id: 'full', label: 'PERTANDINGAN' },
                        { id: 'firstHalf', label: 'PARUH PERTAMA' },
                        { id: 'secondHalf', label: 'PARUH KEDUA' },
                      ] as { id: StatsPeriod; label: string }[]
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setStatsPeriod(p.id)}
                        className={`px-2.5 py-1.5 rounded-lg font-mono text-[10px] font-extrabold tracking-wide cursor-pointer transition-colors ${
                          statsPeriod === p.id
                            ? 'bg-[#10B981] text-[#04120B]'
                            : 'text-[#9CA3AF] hover:text-[#F4F5F6]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {periodStats ? (
                  <div className="space-y-3.5">
                    {periodStats.xgHome !== null &&
                      periodStats.xgHome !== undefined &&
                      periodStats.xgAway !== null &&
                      periodStats.xgAway !== undefined && (
                        <StatComparisonBar
                          label="Gol yang Diekspektasikan (xG)"
                          homeVal={periodStats.xgHome}
                          awayVal={periodStats.xgAway}
                          homeDisplay={periodStats.xgHome.toFixed(2)}
                          awayDisplay={periodStats.xgAway.toFixed(2)}
                        />
                      )}

                    <StatComparisonBar
                      label="Penguasaan Bola"
                      homeVal={periodStats.possessionHome}
                      awayVal={periodStats.possessionAway}
                      suffix="%"
                    />

                    <StatComparisonBar
                      label="Total Tembakan"
                      homeVal={periodStats.shotsHome}
                      awayVal={periodStats.shotsAway}
                    />

                    <StatComparisonBar
                      label="Tembakan ke Arah Gawang"
                      homeVal={periodStats.sotHome}
                      awayVal={periodStats.sotAway}
                    />

                    {periodStats.bigChancesHome !== null &&
                      periodStats.bigChancesHome !== undefined &&
                      periodStats.bigChancesAway !== null &&
                      periodStats.bigChancesAway !== undefined && (
                        <StatComparisonBar
                          label="Kesempatan Besar (Area Penalti)"
                          homeVal={periodStats.bigChancesHome}
                          awayVal={periodStats.bigChancesAway}
                        />
                      )}

                    <StatComparisonBar
                      label="Tendangan Sudut (Corners)"
                      homeVal={periodStats.cornersHome}
                      awayVal={periodStats.cornersAway}
                    />

                    {periodStats.passesTotalHome !== null &&
                      periodStats.passesTotalHome !== undefined &&
                      periodStats.passesTotalAway !== null &&
                      periodStats.passesTotalAway !== undefined && (
                        <StatComparisonBar
                          label="Operan"
                          homeVal={periodStats.passesTotalHome}
                          awayVal={periodStats.passesTotalAway}
                          homeDisplay={
                            periodStats.passesPctHome !== null &&
                            periodStats.passesPctHome !== undefined &&
                            periodStats.passesAccHome !== null &&
                            periodStats.passesAccHome !== undefined
                              ? `${periodStats.passesPctHome}% (${periodStats.passesAccHome}/${periodStats.passesTotalHome})`
                              : `${periodStats.passesTotalHome}`
                          }
                          awayDisplay={
                            periodStats.passesPctAway !== null &&
                            periodStats.passesPctAway !== undefined &&
                            periodStats.passesAccAway !== null &&
                            periodStats.passesAccAway !== undefined
                              ? `(${periodStats.passesAccAway}/${periodStats.passesTotalAway}) ${periodStats.passesPctAway}%`
                              : `${periodStats.passesTotalAway}`
                          }
                        />
                      )}

                    {periodStats.savesHome !== null &&
                      periodStats.savesHome !== undefined &&
                      periodStats.savesAway !== null &&
                      periodStats.savesAway !== undefined && (
                        <StatComparisonBar
                          label="Penyelamatan Kiper"
                          homeVal={periodStats.savesHome}
                          awayVal={periodStats.savesAway}
                        />
                      )}

                    <StatComparisonBar
                      label="Pelanggaran"
                      homeVal={periodStats.foulsHome}
                      awayVal={periodStats.foulsAway}
                    />

                    {periodStats.offsidesHome !== null &&
                      periodStats.offsidesHome !== undefined &&
                      periodStats.offsidesAway !== null &&
                      periodStats.offsidesAway !== undefined && (
                        <StatComparisonBar
                          label="Offside"
                          homeVal={periodStats.offsidesHome}
                          awayVal={periodStats.offsidesAway}
                        />
                      )}

                    <StatComparisonBar
                      label="Kartu Kuning"
                      homeVal={periodStats.yellowHome}
                      awayVal={periodStats.yellowAway}
                    />

                    <StatComparisonBar
                      label="Kartu Merah"
                      homeVal={periodStats.redHome}
                      awayVal={periodStats.redAway}
                    />
                  </div>
                ) : (
                  <p className="text-xs text-[#9CA3AF]">
                    {statsPeriod === 'full'
                      ? 'Statistik detail muncul saat pertandingan berlangsung atau tersedia dari feed liga resmi.'
                      : 'Rincian statistik khusus paruh babak belum dipisahkan pada feed kompetisi ini; silakan lihat tab PERTANDINGAN.'}
                  </p>
                )}
              </div>

              {/* Kejadian Pertandingan Lengkap (Gol & Kartu) */}
              {(summary?.keyEvents.length ?? 0) > 0 && (
                <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-2.5">
                  <h3 className="font-display text-sm font-extrabold text-[#F4F5F6]">
                    Ringkasan Kejadian Pertandingan
                  </h3>
                  <div className="divide-y divide-[#1E2631]">
                    {summary!.keyEvents.map((ev, idx) => (
                      <div
                        key={`ev_${ev.minute}_${idx}`}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[11px] font-bold text-[#10B981] w-8 shrink-0">
                            {ev.minute}&apos;
                          </span>
                          <span className="shrink-0">
                            {ev.type === 'goal' || ev.type === 'penalty' || ev.type === 'own_goal'
                              ? '⚽'
                              : ev.type === 'yellow'
                                ? '🟨'
                                : ev.type === 'red'
                                  ? '🟥'
                                  : '•'}
                          </span>
                          <span className="text-[#F4F5F6] font-medium truncate">
                            {ev.playerName || ev.detail}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-[10px] font-bold shrink-0 ${
                            ev.side === 'home' ? 'text-[#10B981]' : 'text-[#3B82F6]'
                          }`}
                        >
                          {ev.side === 'home' ? match.home.shortName : match.away.shortName}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Odds Pasar Jika Ada & Laga Belum Selesai */}
              {!finished && (summary?.odds?.details || match.odds?.details) && (
                <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-display font-bold text-[#D1D5DB]">
                    Odds Pasar Tercatat
                  </span>
                  <span className="font-mono font-bold text-[#10B981]">
                    {summary?.odds?.details ?? match.odds?.details}
                    {(summary?.odds?.overUnder ?? match.odds?.overUnder)
                      ? ` · O/U ${summary?.odds?.overUnder ?? match.odds?.overUnder}`
                      : ''}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: LINEUP, PITCH VIEW, SUBSTITUSI, PEMAIN ABSEN & PELATIH */}
          {activeSubTab === 'lineup' && (
            <div className="space-y-4">
              {/* Pelatih Kedua Tim (Selalu tampil dengan data asli multi-sumber) */}
              <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-2.5">
                <h3 className="font-display text-sm font-extrabold text-[#F4F5F6] flex items-center gap-1.5">
                  <UserCheck className="h-4 w-4 text-[#10B981]" />
                  <span>Pelatih (Coach)</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-[#07090C] border border-[#1E2631] px-3 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ClubCrest name={match.home.name} logo={match.home.logo} size="xs" />
                      <span className="text-[#9CA3AF] truncate">{match.home.shortName}</span>
                    </div>
                    <span className="font-display font-bold text-[#10B981] text-right">
                      {homeCoachDisplay}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#07090C] border border-[#1E2631] px-3 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ClubCrest name={match.away.name} logo={match.away.logo} size="xs" />
                      <span className="text-[#9CA3AF] truncate">{match.away.shortName}</span>
                    </div>
                    <span className="font-display font-bold text-[#3B82F6] text-right">
                      {awayCoachDisplay}
                    </span>
                  </div>
                </div>
              </div>

              {/* 1. Peta Formasi Lapangan Visual (Pitch View) */}
              {hasLineupData && summary ? (
                <PitchFormationView
                  homeName={match.home.name}
                  awayName={match.away.name}
                  homeLineup={summary.homeLineup}
                  awayLineup={summary.awayLineup}
                />
              ) : (
                <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 text-xs text-[#9CA3AF]">
                  Susunan pemain awal akan diperbarui otomatis mendekati waktu kick-off (±60 menit sebelum laga) saat federasi merilis daftar starter resmi.
                </div>
              )}

              {/* 2. Pemain yang Digantikan (Substitutions) */}
              {(summary?.substitutions.length ?? 0) > 0 && (
                <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3">
                  <h3 className="font-display text-sm font-extrabold text-[#F4F5F6] flex items-center gap-1.5">
                    <ArrowRightLeft className="h-4 w-4 text-[#10B981]" />
                    <span>Pemain yang Digantikan</span>
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {[
                      {
                        team: match.home.name,
                        items: homeSubsEvents,
                        color: 'text-[#10B981]',
                      },
                      {
                        team: match.away.name,
                        items: awaySubsEvents,
                        color: 'text-[#3B82F6]',
                      },
                    ].map((side) => (
                      <div
                        key={side.team}
                        className="rounded-xl bg-[#07090C] border border-[#1E2631] p-3 space-y-2"
                      >
                        <p className={`font-display text-xs font-bold ${side.color}`}>
                          {side.team}
                        </p>
                        {side.items.length === 0 ? (
                          <p className="text-[11px] text-[#6B7280]">
                            Tidak ada pergantian pemain tercatat.
                          </p>
                        ) : (
                          <div className="divide-y divide-[#1E2631]">
                            {side.items.map((sub, idx) => (
                              <div
                                key={`${sub.minute}_${sub.playerIn}_${idx}`}
                                className="py-1.5 flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="font-mono text-[11px] font-bold text-[#9CA3AF] w-8 shrink-0">
                                  {sub.minute}&apos;
                                </span>
                                <div className="flex-1 min-w-0 space-y-0.5">
                                  <div className="flex items-center gap-1 text-[#10B981]">
                                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                                    <span className="font-semibold truncate">
                                      {sub.playerIn}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 text-[#EF4444]">
                                    <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate text-[#9CA3AF]">
                                      {sub.playerOut}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Daftar Lineup Awal & Bangku Cadangan Lengkap */}
              {hasLineupData && summary && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[
                    {
                      title: match.home.name,
                      lineup: summary.homeLineup,
                      accent: 'text-[#10B981]',
                    },
                    {
                      title: match.away.name,
                      lineup: summary.awayLineup,
                      accent: 'text-[#3B82F6]',
                    },
                  ].map((side) => (
                    <div
                      key={side.title}
                      className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-[#1E2631] pb-2">
                        <h4 className={`font-display text-sm font-extrabold ${side.accent}`}>
                          Lineup Awal · {side.title}
                        </h4>
                        {side.lineup.formation && (
                          <span className="font-mono text-xs font-bold text-[#F4F5F6] bg-[#131A23] px-2 py-0.5 rounded">
                            {side.lineup.formation}
                          </span>
                        )}
                      </div>

                      <div className="divide-y divide-[#1E2631]">
                        {side.lineup.starters.map((p) => (
                          <PlayerSquadRow key={`st_${p.id}_${p.name}`} player={p} />
                        ))}
                      </div>

                      {side.lineup.substitutes.length > 0 && (
                        <div className="pt-2 border-t border-[#1E2631] space-y-1.5">
                          <h5 className="font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#9CA3AF]">
                            Pergantian Pemain (Bangku Cadangan)
                          </h5>
                          <div className="divide-y divide-[#1E2631]">
                            {side.lineup.substitutes.map((p) => (
                              <PlayerSquadRow key={`sub_${p.id}_${p.name}`} player={p} />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* 4. Pemain Absen (Cedera / Skorsing) - Flashscore 2-Column: Home Kiri vs Away Kanan */}
              {(summary?.injuries.length ?? 0) > 0 && (
                <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3">
                  <h3 className="font-display text-sm font-extrabold text-[#F4F5F6] flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 text-[#EF4444]" />
                    <span>Pemain Absen / Cedera &amp; Skorsing</span>
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Home Absen */}
                    <div className="rounded-xl bg-[#07090C] border border-[#1E2631] p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <ClubCrest name={match.home.name} logo={match.home.logo} size="xs" />
                        <p className="font-display text-xs font-bold text-[#10B981]">
                          {match.home.name}
                        </p>
                      </div>
                      {homeInjuries.length === 0 ? (
                        <p className="text-[11px] text-[#6B7280]">
                          Tidak ada pemain absen tercatat.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#1E2631]">
                          {homeInjuries.map((inj, idx) => (
                            <div
                              key={`h_inj_${inj.playerName}_${idx}`}
                              className="py-1.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-[#F4F5F6] truncate">
                                  {inj.playerName}
                                </p>
                                <p className="text-[10px] text-[#9CA3AF] truncate">
                                  {inj.position}
                                </p>
                              </div>
                              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#EF4444]/15 text-[#EF4444] shrink-0">
                                {inj.reason || inj.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Away Absen */}
                    <div className="rounded-xl bg-[#07090C] border border-[#1E2631] p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <ClubCrest name={match.away.name} logo={match.away.logo} size="xs" />
                        <p className="font-display text-xs font-bold text-[#3B82F6]">
                          {match.away.name}
                        </p>
                      </div>
                      {awayInjuries.length === 0 ? (
                        <p className="text-[11px] text-[#6B7280]">
                          Tidak ada pemain absen tercatat.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#1E2631]">
                          {awayInjuries.map((inj, idx) => (
                            <div
                              key={`a_inj_${inj.playerName}_${idx}`}
                              className="py-1.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-[#F4F5F6] truncate">
                                  {inj.playerName}
                                </p>
                                <p className="text-[10px] text-[#9CA3AF] truncate">
                                  {inj.position}
                                </p>
                              </div>
                              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#EF4444]/15 text-[#EF4444] shrink-0">
                                {inj.reason || inj.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: 5 LAGA TERAKHIR & HEAD-TO-HEAD FORMAT 2-BARIS ALA FLASHSCORE */}
          {activeSubTab === 'history_h2h' && (
            <div className="space-y-4">
              {/* 5 Laga Terakhir Home & Away */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  { teamName: match.home.name, items: summary?.homeLast5 ?? [] },
                  { teamName: match.away.name, items: summary?.awayLast5 ?? [] },
                ].map((side) => (
                  <div
                    key={side.teamName}
                    className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-2.5"
                  >
                    <h3 className="font-display text-sm font-extrabold text-[#F4F5F6]">
                      5 Laga Terakhir · {side.teamName}
                    </h3>
                    {side.items.length === 0 ? (
                      <p className="text-xs text-[#9CA3AF]">
                        Riwayat 5 laga lintas kompetisi sedang disinkronkan.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#1E2631]">
                        {side.items.map((pm) => {
                          const homeWon = pm.homeGoals > pm.awayGoals;
                          const awayWon = pm.awayGoals > pm.homeGoals;
                          return (
                            <div
                              key={pm.id}
                              className="py-2.5 flex items-center justify-between gap-2.5 text-xs"
                            >
                              {/* Kolom Tanggal & Kompetisi */}
                              <div className="w-20 shrink-0">
                                <p className="font-mono text-[10px] font-bold text-[#9CA3AF]">
                                  {formatWibShortDateYear(pm.dateIso)}
                                </p>
                                <p className="font-mono text-[9px] text-[#6B7280] truncate">
                                  {pm.leagueName}
                                </p>
                              </div>

                              {/* Format 2 Baris Atas-Bawah (Home atas, Away bawah) */}
                              <div className="flex-1 min-w-0 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <ClubCrest
                                      name={pm.homeName}
                                      logo={pm.homeLogo}
                                      size="xs"
                                    />
                                    <span
                                      className={`truncate ${
                                        homeWon
                                          ? 'font-bold text-[#F4F5F6]'
                                          : 'text-[#D1D5DB]'
                                      }`}
                                    >
                                      {pm.homeName}
                                    </span>
                                  </div>
                                  <span
                                    className={`font-mono tabular-nums w-5 text-right ${
                                      homeWon
                                        ? 'font-extrabold text-[#F4F5F6]'
                                        : 'text-[#9CA3AF]'
                                    }`}
                                  >
                                    {pm.homeGoals}
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <ClubCrest
                                      name={pm.awayName}
                                      logo={pm.awayLogo}
                                      size="xs"
                                    />
                                    <span
                                      className={`truncate ${
                                        awayWon
                                          ? 'font-bold text-[#F4F5F6]'
                                          : 'text-[#D1D5DB]'
                                      }`}
                                    >
                                      {pm.awayName}
                                    </span>
                                  </div>
                                  <span
                                    className={`font-mono tabular-nums w-5 text-right ${
                                      awayWon
                                        ? 'font-extrabold text-[#F4F5F6]'
                                        : 'text-[#9CA3AF]'
                                    }`}
                                  >
                                    {pm.awayGoals}
                                  </span>
                                </div>
                              </div>

                              {/* Lencana W / D / L */}
                              <span
                                className={`h-6 w-6 rounded font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                                  pm.result === 'W'
                                    ? 'bg-[#10B981] text-[#04120B]'
                                    : pm.result === 'D'
                                      ? 'bg-[#F59E0B] text-[#1A1002]'
                                      : 'bg-[#EF4444] text-white'
                                }`}
                              >
                                {pm.result}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Head-to-Head (Format 2 Baris Atas-Bawah Ala Flashscore) */}
              <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-2.5">
                <h3 className="font-display text-sm font-extrabold text-[#F4F5F6]">
                  Pertemuan Head-to-Head (H2H)
                </h3>
                {(summary?.h2hMatches.length ?? 0) === 0 ? (
                  <p className="text-xs text-[#9CA3AF]">
                    Belum ada catatan pertemuan langsung pada musim-musim terbaru kedua klub.
                  </p>
                ) : (
                  <div className="divide-y divide-[#1E2631]">
                    {summary!.h2hMatches.map((h) => {
                      const homeWon = h.homeGoals > h.awayGoals;
                      const awayWon = h.awayGoals > h.homeGoals;
                      return (
                        <div
                          key={h.id}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="w-24 shrink-0">
                            <p className="font-mono text-[10px] font-bold text-[#9CA3AF]">
                              {formatWibShortDateYear(h.wibDate)}
                            </p>
                            <p className="font-mono text-[9px] text-[#6B7280] truncate">
                              {h.competition}
                            </p>
                          </div>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <ClubCrest
                                  name={h.homeName}
                                  logo={h.homeLogo}
                                  size="xs"
                                />
                                <span
                                  className={`truncate ${
                                    homeWon
                                      ? 'font-bold text-[#F4F5F6]'
                                      : 'text-[#D1D5DB]'
                                  }`}
                                >
                                  {h.homeName}
                                </span>
                              </div>
                              <span
                                className={`font-mono tabular-nums w-6 text-right ${
                                  homeWon
                                    ? 'font-extrabold text-[#10B981]'
                                    : 'text-[#9CA3AF]'
                                }`}
                              >
                                {h.homeGoals}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <ClubCrest
                                  name={h.awayName}
                                  logo={h.awayLogo}
                                  size="xs"
                                />
                                <span
                                  className={`truncate ${
                                    awayWon
                                      ? 'font-bold text-[#F4F5F6]'
                                      : 'text-[#D1D5DB]'
                                  }`}
                                >
                                  {h.awayName}
                                </span>
                              </div>
                              <span
                                className={`font-mono tabular-nums w-6 text-right ${
                                  awayWon
                                    ? 'font-extrabold text-[#3B82F6]'
                                    : 'text-[#9CA3AF]'
                                }`}
                              >
                                {h.awayGoals}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: KLASEMEN */}
          {activeSubTab === 'standings' && (
            <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1E2631]">
                <h3 className="font-display text-sm font-extrabold text-[#F4F5F6]">
                  Klasemen {match.league.name}
                </h3>
              </div>
              {(summary?.standings.length ?? 0) === 0 ? (
                <div className="p-5 text-xs text-[#9CA3AF]">
                  Tabel klasemen tidak tersedia untuk kompetisi sistem gugur / piala ini.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#07090C] border-b border-[#1E2631] font-mono text-[10px] text-[#9CA3AF]">
                      <tr>
                        <th className="py-2 px-3 text-left">#</th>
                        <th className="py-2 px-2 text-left">Klub</th>
                        <th className="py-2 px-2 text-center">M</th>
                        <th className="py-2 px-2 text-center">W</th>
                        <th className="py-2 px-2 text-center">D</th>
                        <th className="py-2 px-2 text-center">L</th>
                        <th className="py-2 px-2 text-center">Gol</th>
                        <th className="py-2 px-3 text-right">Poin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2631] font-mono">
                      {summary!.standings.map((row) => {
                        const isHomeRow =
                          row.teamId === match.home.id ||
                          row.teamName.toLowerCase() === match.home.name.toLowerCase();
                        const isAwayRow =
                          row.teamId === match.away.id ||
                          row.teamName.toLowerCase() === match.away.name.toLowerCase();
                        return (
                          <tr
                            key={`${row.rank}_${row.teamName}`}
                            className={
                              isHomeRow
                                ? 'bg-[#10B981]/10'
                                : isAwayRow
                                  ? 'bg-[#3B82F6]/10'
                                  : ''
                            }
                          >
                            <td className="py-2 px-3 font-bold text-[#9CA3AF]">{row.rank}</td>
                            <td className="py-2 px-2 font-sans">
                              <div className="flex items-center gap-2 min-w-0">
                                <ClubCrest name={row.teamName} logo={row.teamLogo} size="xs" />
                                <span
                                  className={`truncate ${
                                    isHomeRow || isAwayRow
                                      ? 'font-bold text-[#F4F5F6]'
                                      : 'text-[#D1D5DB]'
                                  }`}
                                >
                                  {row.teamName}
                                </span>
                              </div>
                            </td>
                            <td className="py-2 px-2 text-center text-[#9CA3AF]">{row.played}</td>
                            <td className="py-2 px-2 text-center text-[#D1D5DB]">{row.win}</td>
                            <td className="py-2 px-2 text-center text-[#D1D5DB]">{row.draw}</td>
                            <td className="py-2 px-2 text-center text-[#D1D5DB]">{row.lose}</td>
                            <td className="py-2 px-2 text-center text-[#9CA3AF]">
                              {row.gf}:{row.ga}
                            </td>
                            <td className="py-2 px-3 text-right font-extrabold text-[#10B981]">
                              {row.points}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
