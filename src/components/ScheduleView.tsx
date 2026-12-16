import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  RefreshCw,
  Search,
  Trophy,
} from 'lucide-react';
import { fetchScheduleWib } from '../services/espnApi';
import type { MatchItem } from '../types/app';
import {
  formatWibReadableDate,
  formatWibTime,
  getWibDateString,
  isActiveLiveMatch,
  isFinishedMatch,
} from '../utils/wib';
import { ClubCrest } from './ClubCrest';
import { CountryFlagBadge } from './CountryFlagBadge';

interface ScheduleViewProps {
  onSelectMatch: (match: MatchItem) => void;
  onScheduleLoaded?: (wibDate: string, matches: MatchItem[]) => void;
}

interface LeagueGroup {
  key: string;
  id: string;
  slug: string;
  name: string;
  country: string;
  priority: number;
  matches: MatchItem[];
  liveCount: number;
}

export function ScheduleView({
  onSelectMatch,
  onScheduleLoaded,
}: ScheduleViewProps) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getWibDateString(0));
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLeagueKey, setSelectedLeagueKey] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const quickDates = useMemo(
    () => [
      { label: 'Kemarin', ymd: getWibDateString(-1) },
      { label: 'Hari Ini', ymd: getWibDateString(0) },
      { label: 'Besok', ymd: getWibDateString(1) },
      { label: 'H+2', ymd: getWibDateString(2) },
      { label: 'H+3', ymd: getWibDateString(3) },
    ],
    []
  );

  const loadDate = async (ymd: string, forceFresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchScheduleWib(ymd, forceFresh);
      setMatches(list);
      onScheduleLoaded?.(ymd, list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat jadwal.');
      setMatches([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedLeagueKey(null);
    void loadDate(selectedDate, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  // Step 1: Kelompokkan murni Negara + Nama Liga (Top Eropa & Liga 1 di atas, sisanya A-Z)
  const leagueGroups = useMemo<LeagueGroup[]>(() => {
    const map = new Map<string, LeagueGroup>();
    for (const m of matches) {
      const key = `${m.league.country}::${m.league.name}`;
      let grp = map.get(key);
      if (!grp) {
        grp = {
          key,
          id: m.league.id,
          slug: m.league.slug,
          name: m.league.name,
          country: m.league.country,
          priority: m.league.priority,
          matches: [],
          liveCount: 0,
        };
        map.set(key, grp);
      }
      grp.matches.push(m);
      if (isActiveLiveMatch(m)) grp.liveCount += 1;
    }

    const list = Array.from(map.values()).map((grp) => ({
      ...grp,
      matches: [...grp.matches].sort((a, b) => a.timestamp - b.timestamp),
    }));

    list.sort((a, b) => {
      const aTop = a.priority < 50;
      const bTop = b.priority < 50;
      if (aTop && !bTop) return -1;
      if (!aTop && bTop) return 1;
      if (aTop && bTop && a.priority !== b.priority) return a.priority - b.priority;
      return (
        a.country.localeCompare(b.country, 'id') ||
        a.name.localeCompare(b.name, 'id')
      );
    });

    return list;
  }, [matches]);

  const filteredLeagues = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return leagueGroups;
    return leagueGroups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.country.toLowerCase().includes(q) ||
        g.matches.some(
          (m) =>
            m.home.name.toLowerCase().includes(q) ||
            m.away.name.toLowerCase().includes(q)
        )
    );
  }, [leagueGroups, searchTerm]);

  const activeLeague = useMemo(
    () => leagueGroups.find((g) => g.key === selectedLeagueKey) ?? null,
    [leagueGroups, selectedLeagueKey]
  );

  return (
    <section className="w-full pb-20">
      {/* Bar Tanggal Horizontal + Kalender WIB */}
      <div className="bg-[#0B0F14] border-b border-[#1E2631] px-3 sm:px-5 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {quickDates.map((qd) => {
              const active = selectedDate === qd.ymd;
              return (
                <button
                  key={qd.ymd}
                  type="button"
                  onClick={() => setSelectedDate(qd.ymd)}
                  className={`px-3 h-9 rounded-lg font-display text-xs font-bold whitespace-nowrap border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#10B981] border-[#10B981] text-[#04120B]'
                      : 'bg-[#11161D] border-[#1E2631] text-[#D1D5DB] hover:border-[#2C3748]'
                  }`}
                >
                  {qd.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <label className="relative flex items-center h-9 px-2.5 rounded-lg bg-[#11161D] border border-[#1E2631] cursor-pointer text-xs text-[#D1D5DB]">
              <Calendar className="h-3.5 w-3.5 text-[#10B981] mr-1.5" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                aria-label="Pilih tanggal jadwal WIB"
                className="bg-transparent font-mono text-[11px] text-[#F4F5F6] focus:outline-none cursor-pointer w-[108px]"
              />
            </label>

            <button
              type="button"
              onClick={() => void loadDate(selectedDate, true)}
              disabled={loading}
              aria-label="Segarkan jadwal"
              className="h-9 w-9 rounded-lg bg-[#11161D] border border-[#1E2631] flex items-center justify-center text-[#9CA3AF] hover:text-[#10B981] cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
          <span className="font-mono">
            {formatWibReadableDate(selectedDate)} (WIB)
          </span>
          <span className="font-mono text-[#D1D5DB]">
            {leagueGroups.length} Liga · {matches.length} Laga
          </span>
        </div>
      </div>

      {/* Konten 3-Step Drill-Down */}
      <div className="px-3 sm:px-5 pt-3 space-y-3">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-14 rounded-xl bg-[#0D1218] border border-[#1E2631] animate-pulse"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/35 p-4 text-center space-y-2">
            <p className="text-xs text-red-200">{error}</p>
            <button
              type="button"
              onClick={() => void loadDate(selectedDate, true)}
              className="px-4 py-2 rounded-lg bg-[#EF4444] text-white text-xs font-bold cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : !activeLeague ? (
          /* STEP 1: HANYA Daftar Negara + Nama Liga */
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari negara, liga, atau klub..."
                className="w-full h-10 rounded-xl bg-[#0D1218] border border-[#1E2631] pl-9 pr-3 text-xs text-[#F4F5F6] placeholder:text-[#6B7280] focus:outline-none focus:border-[#10B981]"
              />
            </div>

            {filteredLeagues.length === 0 ? (
              <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-8 text-center text-xs text-[#9CA3AF]">
                Tidak ada liga atau pertandingan pada tanggal WIB ini.
              </div>
            ) : (
              <div className="divide-y divide-[#1E2631] rounded-xl bg-[#0D1218] border border-[#1E2631] overflow-hidden">
                {filteredLeagues.map((grp) => (
                  <button
                    key={grp.key}
                    type="button"
                    onClick={() => setSelectedLeagueKey(grp.key)}
                    className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#131A23] active:bg-[#161F2A] cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CountryFlagBadge country={grp.country} size="md" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono uppercase tracking-wider text-[#9CA3AF] truncate">
                          {grp.country}
                        </p>
                        <p className="font-display text-sm font-bold text-[#F4F5F6] truncate">
                          {grp.name}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {grp.liveCount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-[#EF4444]/15 border border-[#EF4444]/40 font-mono text-[10px] font-extrabold text-[#EF4444]">
                          {grp.liveCount} LIVE
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-[#131A23] border border-[#1E2631] font-mono text-[11px] font-bold text-[#D1D5DB]">
                        {grp.matches.length}
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#6B7280]" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* STEP 2: Daftar Pertandingan di Dalam Liga Terpilih (Padat ala Flashscore) */
          <div className="space-y-2.5">
            <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSelectedLeagueKey(null)}
                className="min-h-[40px] px-3 rounded-lg bg-[#131A23] hover:bg-[#1B2430] border border-[#1E2631] flex items-center gap-1.5 text-xs font-bold text-[#10B981] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Semua Liga</span>
              </button>

              <div className="flex items-center gap-2 min-w-0 text-right">
                <div className="min-w-0">
                  <p className="text-[10px] font-mono uppercase text-[#9CA3AF] truncate">
                    {activeLeague.country}
                  </p>
                  <p className="font-display text-xs sm:text-sm font-extrabold text-[#F4F5F6] truncate">
                    {activeLeague.name}
                  </p>
                </div>
                <CountryFlagBadge country={activeLeague.country} size="md" />
              </div>
            </div>

            <div className="divide-y divide-[#1E2631] rounded-xl bg-[#0D1218] border border-[#1E2631] overflow-hidden">
              {activeLeague.matches.map((match) => {
                const live = isActiveLiveMatch(match);
                const finished = isFinishedMatch(match);
                const timeCol = live
                  ? match.status.short === 'HT'
                    ? 'HT'
                    : `${match.status.elapsed ?? 1}'`
                  : finished
                    ? match.status.short || 'FT'
                    : formatWibTime(match.dateIso);

                return (
                  <button
                    key={match.id}
                    type="button"
                    onClick={() => onSelectMatch(match)}
                    className="w-full min-h-[64px] px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-[#131A23] active:bg-[#161F2A] cursor-pointer transition-colors"
                  >
                    {/* Kolom Jam WIB / Menit Live */}
                    <div className="w-12 shrink-0 text-center">
                      <span
                        className={`font-mono text-xs font-extrabold ${
                          live
                            ? 'text-[#EF4444]'
                            : finished
                              ? 'text-[#6B7280]'
                              : 'text-[#10B981]'
                        }`}
                      >
                        {timeCol}
                      </span>
                      {!live && !finished && (
                        <span className="block font-mono text-[9px] text-[#6B7280]">
                          WIB
                        </span>
                      )}
                    </div>

                    {/* Home vs Away */}
                    <div className="flex-1 min-w-0 space-y-1.5 border-l border-[#1E2631] pl-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <ClubCrest name={match.home.name} logo={match.home.logo} size="xs" />
                          <span
                            className={`text-xs sm:text-sm truncate ${
                              match.home.winner ? 'font-bold text-[#F4F5F6]' : 'text-[#E5E7EB]'
                            }`}
                          >
                            {match.home.name}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-sm font-extrabold tabular-nums ${
                            live ? 'text-[#EF4444]' : 'text-[#F4F5F6]'
                          }`}
                        >
                          {match.goals.home !== null ? match.goals.home : '-'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <ClubCrest name={match.away.name} logo={match.away.logo} size="xs" />
                          <span
                            className={`text-xs sm:text-sm truncate ${
                              match.away.winner ? 'font-bold text-[#F4F5F6]' : 'text-[#E5E7EB]'
                            }`}
                          >
                            {match.away.name}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-sm font-extrabold tabular-nums ${
                            live ? 'text-[#EF4444]' : 'text-[#F4F5F6]'
                          }`}
                        >
                          {match.goals.away !== null ? match.goals.away : '-'}
                        </span>
                      </div>
                    </div>

                    {/* Aksi Analisis */}
                    <div className="shrink-0 flex flex-col items-end gap-1">
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#10B981]/10 border border-[#10B981]/30 font-mono text-[10px] font-bold text-[#10B981]">
                        <Trophy className="h-3 w-3" />
                        <span>1xBet</span>
                      </span>
                      {match.odds?.overUnder && (
                        <span className="font-mono text-[9px] text-[#9CA3AF]">
                          O/U {match.odds.overUnder}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
