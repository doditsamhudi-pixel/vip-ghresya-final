import { useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Flame,
  History,
  Radio,
  RefreshCw,
  ShieldCheck,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  BojalDailyRecord,
  BojalSignalEvaluation,
  MatchItem,
} from '../types/app';
import { formatWibTime, getWibDateString } from '../utils/wib';
import { ClubCrest } from './ClubCrest';
import { CountryFlagBadge } from './CountryFlagBadge';

interface LiveRadarViewProps {
  liveMatches: MatchItem[];
  bojalSignals: BojalSignalEvaluation[];
  bojalHistory: BojalDailyRecord[];
  loading: boolean;
  lastUpdated: number | null;
  notifEnabled: boolean;
  bojalMaxMinute?: number;
  bojalHtMaxMinute?: number;
  onEnableNotifications: () => void;
  onRefresh: () => void;
  onSelectMatch: (match: MatchItem) => void;
}

type LiveSubTab = 'all_live' | 'bojal_signals';

export function LiveRadarView({
  liveMatches,
  bojalSignals,
  bojalHistory,
  loading,
  lastUpdated,
  notifEnabled,
  bojalMaxMinute = 78,
  bojalHtMaxMinute = 35,
  onEnableNotifications,
  onRefresh,
  onSelectMatch,
}: LiveRadarViewProps) {
  const [subTab, setSubTab] = useState<LiveSubTab>('all_live');

  const groupedLive = useMemo(() => {
    const map = new Map<
      string,
      { key: string; country: string; name: string; priority: number; matches: MatchItem[] }
    >();
    for (const m of liveMatches) {
      const key = `${m.league.country}::${m.league.name}`;
      let grp = map.get(key);
      if (!grp) {
        grp = {
          key,
          country: m.league.country,
          name: m.league.name,
          priority: m.league.priority,
          matches: [],
        };
        map.set(key, grp);
      }
      grp.matches.push(m);
    }

    return Array.from(map.values()).sort(
      (a, b) => a.priority - b.priority || a.name.localeCompare(b.name, 'id')
    );
  }, [liveMatches]);

  const winCount = useMemo(
    () => bojalHistory.filter((r) => r.status === 'WIN').length,
    [bojalHistory]
  );
  const loseCount = useMemo(
    () => bojalHistory.filter((r) => r.status === 'LOSE').length,
    [bojalHistory]
  );

  return (
    <section className="w-full pb-20">
      {/* Header Kontrol Live Radar */}
      <div className="bg-[#0B0F14] border-b border-[#1E2631] px-3 sm:px-5 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSubTab('all_live')}
              className={`px-3.5 h-9 rounded-lg font-display text-xs font-bold flex items-center gap-1.5 border cursor-pointer transition-colors ${
                subTab === 'all_live'
                  ? 'bg-[#EF4444] border-[#EF4444] text-white'
                  : 'bg-[#11161D] border-[#1E2631] text-[#D1D5DB]'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Semua Live ({liveMatches.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('bojal_signals')}
              className={`px-3.5 h-9 rounded-lg font-display text-xs font-bold flex items-center gap-1.5 border cursor-pointer transition-colors ${
                subTab === 'bojal_signals'
                  ? 'bg-[#10B981] border-[#10B981] text-[#04120B]'
                  : 'bg-[#11161D] border-[#1E2631] text-[#D1D5DB]'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Sinyal BOJAL ({bojalSignals.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onEnableNotifications}
              aria-label={notifEnabled ? 'Notifikasi Push Aktif' : 'Aktifkan Notifikasi Push'}
              title={notifEnabled ? 'Notifikasi Push Aktif' : 'Aktifkan Notifikasi Push & Suara'}
              className={`h-9 px-2.5 rounded-lg border flex items-center gap-1 text-[11px] font-bold cursor-pointer ${
                notifEnabled
                  ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                  : 'bg-[#11161D] border-[#1E2631] text-[#D1D5DB]'
              }`}
            >
              {notifEnabled ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{notifEnabled ? 'Notif Aktif' : 'Notif'}</span>
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Segarkan Live Radar"
              className="h-9 w-9 rounded-lg bg-[#11161D] border border-[#1E2631] flex items-center justify-center text-[#9CA3AF] hover:text-[#10B981] cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#9CA3AF]">
          <span>
            {subTab === 'all_live'
              ? 'Semua liga dunia yang sedang bertanding real-time'
              : `Filter ketat tempo tinggi · Blokir HT > ${bojalHtMaxMinute}' & FT > ${bojalMaxMinute}'`}
          </span>
          <span>
            {lastUpdated
              ? `Update ${formatWibTime(new Date(lastUpdated).toISOString())} WIB`
              : 'Memindai...'}
          </span>
        </div>
      </div>

      {/* Konten Sub-Tab */}
      <div className="px-3 sm:px-5 pt-3 space-y-4">
        {subTab === 'all_live' ? (
          loading && liveMatches.length === 0 ? (
            <div className="space-y-2.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-20 rounded-xl bg-[#0D1218] border border-[#1E2631] animate-pulse"
                />
              ))}
            </div>
          ) : groupedLive.length === 0 ? (
            <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-8 text-center space-y-2">
              <p className="font-display text-sm font-bold text-[#F4F5F6]">
                Belum Ada Pertandingan Berlangsung Saat Ini
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Radar otomatis memindai seluruh liga dunia setiap 25 detik.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {groupedLive.map((grp) => (
                <div
                  key={grp.key}
                  className="rounded-xl bg-[#0D1218] border border-[#1E2631] overflow-hidden"
                >
                  <div className="px-3.5 py-2 bg-[#0B0F14] border-b border-[#1E2631] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CountryFlagBadge country={grp.country} />
                      <span className="font-mono text-[10px] uppercase text-[#9CA3AF] shrink-0">
                        {grp.country}
                      </span>
                      <span className="font-display text-xs font-bold text-[#F4F5F6] truncate">
                        · {grp.name}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] font-bold text-[#EF4444]">
                      {grp.matches.length} LIVE
                    </span>
                  </div>

                  <div className="divide-y divide-[#1E2631]">
                    {grp.matches.map((m) => {
                      const minuteLabel =
                        m.status.short === 'HT'
                          ? 'HT'
                          : `${m.status.elapsed ?? 1}'`;
                      const st = m.liveStats;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onSelectMatch(m)}
                          className="w-full px-3.5 py-2.5 flex flex-col gap-1.5 text-left hover:bg-[#131A23] cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <span className="w-10 shrink-0 font-mono text-xs font-extrabold text-[#EF4444] text-center">
                              {minuteLabel}
                            </span>

                            <div className="flex-1 min-w-0 space-y-1 border-l border-[#1E2631] pl-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <ClubCrest name={m.home.name} logo={m.home.logo} size="xs" />
                                  <span className="text-xs sm:text-sm text-[#F4F5F6] truncate">
                                    {m.home.name}
                                  </span>
                                </div>
                                <span className="font-mono text-sm font-extrabold text-[#EF4444] tabular-nums">
                                  {m.goals.home ?? 0}
                                </span>
                              </div>

                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <ClubCrest name={m.away.name} logo={m.away.logo} size="xs" />
                                  <span className="text-xs sm:text-sm text-[#F4F5F6] truncate">
                                    {m.away.name}
                                  </span>
                                </div>
                                <span className="font-mono text-sm font-extrabold text-[#EF4444] tabular-nums">
                                  {m.goals.away ?? 0}
                                </span>
                              </div>
                            </div>
                          </div>

                          {st && (
                            <div className="pl-13 font-mono text-[10px] text-[#9CA3AF] flex flex-wrap gap-x-3 gap-y-0.5">
                              <span>
                                SOT {st.sotHome}-{st.sotAway}
                              </span>
                              <span>
                                Shots {st.shotsHome}-{st.shotsAway}
                              </span>
                              <span>
                                Corner {st.cornersHome}-{st.cornersAway}
                              </span>
                              <span>
                                Poss {st.possessionHome}%-{st.possessionAway}%
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          /* SUB-TAB SINYAL BOJAL + HISTORY HARIAN 00:00 WIB */
          <div className="space-y-4">
            {/* Sinyal Aktif */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-extrabold text-[#F4F5F6] flex items-center gap-1.5">
                  <Flame className="h-4 w-4 text-[#10B981]" />
                  <span>Radar Sinyal BOJAL Aktif</span>
                </h2>
                <span className="font-mono text-[10px] text-[#9CA3AF]">
                  MID BET &amp; BIG BET
                </span>
              </div>

              {bojalSignals.length === 0 ? (
                <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-6 text-center space-y-1.5">
                  <p className="font-display text-xs sm:text-sm font-bold text-[#F4F5F6]">
                    Belum Ada Laga Memenuhi Standar Ketat BOJAL
                  </p>
                  <p className="text-xs text-[#9CA3AF]">
                    Radar hanya merilis sinyal pada laga dengan tempo serangan tinggi (blokir otomatis HT &gt; {bojalHtMaxMinute}&apos; dan FT &gt; {bojalMaxMinute}&apos;).
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {bojalSignals.map((sig) => {
                    const isBig = sig.tier === 'BIG_BET';
                    return (
                      <div
                        key={sig.match.id}
                        className={`rounded-2xl bg-[#0D1218] border p-4 space-y-3 ${
                          isBig ? 'border-[#10B981]/60' : 'border-[#F59E0B]/45'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <CountryFlagBadge country={sig.match.league.country} />
                            <span className="text-[11px] text-[#9CA3AF] truncate">
                              {sig.match.league.name}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-extrabold shrink-0 ${
                              isBig
                                ? 'bg-[#10B981] text-[#04120B]'
                                : 'bg-[#F59E0B] text-[#1A1202]'
                            }`}
                          >
                            {isBig ? 'BIG BET' : 'MID BET'} · {sig.score}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectMatch(sig.match)}
                          className="w-full text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <ClubCrest
                                name={sig.match.home.name}
                                logo={sig.match.home.logo}
                                size="xs"
                              />
                              <span className="font-display text-sm font-bold text-[#F4F5F6] truncate">
                                {sig.match.home.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <ClubCrest
                                name={sig.match.away.name}
                                logo={sig.match.away.logo}
                                size="xs"
                              />
                              <span className="font-display text-sm font-bold text-[#F4F5F6] truncate">
                                {sig.match.away.name}
                              </span>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="block font-mono text-xs font-extrabold text-[#EF4444]">
                              {sig.match.status.elapsed ?? 1}&apos;
                            </span>
                            <span className="font-mono text-xl font-extrabold text-[#F4F5F6] tabular-nums">
                              {sig.match.goals.home ?? 0} - {sig.match.goals.away ?? 0}
                            </span>
                          </div>
                        </button>

                        <div className="rounded-xl bg-[#07090C] border border-[#1E2631] p-3 space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono">
                            <span className="text-[#10B981] font-bold uppercase">
                              {sig.marketCategory}
                            </span>
                            <span className="text-[#9CA3AF]">
                              Tekanan ~{sig.dangerousAttacksEst}
                            </span>
                          </div>
                          <p className="font-display text-sm font-extrabold text-[#F4F5F6]">
                            {sig.recommendation}
                          </p>
                          <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                            {sig.reason}
                          </p>
                        </div>

                        <p className="font-mono text-[10px] text-[#9CA3AF]">
                          {sig.statsText}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Panel History Harian (Reset setiap 00:00 WIB) */}
            <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] overflow-hidden">
              <div className="px-4 py-3 bg-[#0B0F14] border-b border-[#1E2631] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#10B981]" />
                  <div>
                    <h3 className="font-display text-sm font-extrabold text-[#F4F5F6]">
                      History Harian BOJAL ({getWibDateString(0)})
                    </h3>
                    <p className="text-[10px] text-[#9CA3AF]">
                      Reset otomatis setiap pergantian hari pukul 00:00 WIB
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 font-mono text-xs font-extrabold">
                  <span className="px-2.5 py-1 rounded-lg bg-[#10B981]/15 border border-[#10B981]/40 text-[#10B981]">
                    Win : {winCount}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#EF4444]">
                    Lose : {loseCount}
                  </span>
                </div>
              </div>

              {bojalHistory.length === 0 ? (
                <div className="p-5 text-center text-xs text-[#9CA3AF]">
                  Belum ada riwayat sinyal BOJAL tercatat hari ini.
                </div>
              ) : (
                <div className="divide-y divide-[#1E2631]">
                  {bojalHistory.map((rec) => (
                    <div
                      key={rec.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-mono text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                              rec.tier === 'BIG_BET'
                                ? 'bg-[#10B981]/20 text-[#10B981]'
                                : 'bg-[#F59E0B]/20 text-[#F59E0B]'
                            }`}
                          >
                            {rec.tier === 'BIG_BET' ? 'BIG' : 'MID'}
                          </span>
                          <span className="font-display font-bold text-[#F4F5F6] truncate">
                            {rec.homeName} vs {rec.awayName}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#D1D5DB] mt-0.5 truncate">
                          {rec.recommendation} · Masuk menit {rec.triggerMinute}&apos; · Skor {rec.lastScore}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {rec.status === 'WIN' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#10B981]/15 text-[#10B981] font-mono text-[11px] font-extrabold">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>WIN</span>
                          </span>
                        ) : rec.status === 'LOSE' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EF4444]/15 text-[#EF4444] font-mono text-[11px] font-extrabold">
                            <XCircle className="h-3.5 w-3.5" />
                            <span>LOSE</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#3B82F6]/15 text-[#3B82F6] font-mono text-[11px] font-bold">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>PROSES</span>
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
