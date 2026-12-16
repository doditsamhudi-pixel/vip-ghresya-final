import type { MatchItem, MatchSummaryData } from '../types/app';

const MEM_CACHE = new Map<string, { exp: number; data: unknown }>();

function getMem<T>(key: string): T | null {
  const hit = MEM_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) {
    MEM_CACHE.delete(key);
    return null;
  }
  return hit.data as T;
}

function setMem(key: string, data: unknown, ttlMs: number): void {
  MEM_CACHE.set(key, { exp: Date.now() + ttlMs, data });
}

export async function fetchScheduleWib(
  wibDate: string,
  forceFresh = false
): Promise<MatchItem[]> {
  const key = `sched_${wibDate}`;
  if (!forceFresh) {
    const cached = getMem<MatchItem[]>(key);
    if (cached) return cached;
  }

  const qs = new URLSearchParams({ date: wibDate });
  if (forceFresh) qs.set('fresh', '1');
  const res = await fetch(`/api/espn/schedule?${qs.toString()}`);
  if (!res.ok) {
    throw new Error('Gagal memuat jadwal pertandingan dari ESPN.');
  }
  const json = (await res.json()) as { matches?: MatchItem[] };
  const matches = json.matches ?? [];
  setMem(key, matches, 4 * 60 * 1000);
  return matches;
}

export async function fetchLiveWorldMatches(forceFresh = false): Promise<MatchItem[]> {
  const key = 'live_world';
  if (!forceFresh) {
    const cached = getMem<MatchItem[]>(key);
    if (cached) return cached;
  }

  const qs = forceFresh ? '?fresh=1' : '';
  const res = await fetch(`/api/espn/live${qs}`);
  if (!res.ok) {
    throw new Error('Gagal memuat pertandingan live dari ESPN.');
  }
  const json = (await res.json()) as { matches?: MatchItem[] };
  const matches = json.matches ?? [];
  setMem(key, matches, 20 * 1000);
  return matches;
}

export async function fetchMatchSummary(
  match: MatchItem,
  forceFresh = false
): Promise<MatchSummaryData> {
  const key = `summary_${match.espnEventId || match.id}`;
  if (!forceFresh) {
    const cached = getMem<MatchSummaryData>(key);
    if (cached) return cached;
  }

  const qs = new URLSearchParams({
    eventId: match.espnEventId || match.id,
    leagueSlug: match.league.slug || 'all',
    homeTeamId: match.home.id,
    awayTeamId: match.away.id,
    homeTeamName: match.home.name,
    awayTeamName: match.away.name,
    dateIso: match.dateIso,
  });
  if (forceFresh) qs.set('fresh', '1');

  const res = await fetch(`/api/espn/match-summary?${qs.toString()}`);
  if (!res.ok) {
    throw new Error('Gagal memuat detail summary pertandingan.');
  }
  const data = (await res.json()) as MatchSummaryData;
  setMem(key, data, 3 * 60 * 1000);
  return data;
}
