import type {
  BojalDailyRecord,
  BojalSignalEvaluation,
  BojalTier,
  MatchItem,
} from '../types/app';
import { getWibDateString, isActiveLiveMatch, isFinishedMatch } from './wib';

function estimateDangerousAttacks(match: MatchItem): number {
  const s = match.liveStats;
  if (!s) return 0;
  const totalShots = s.shotsHome + s.shotsAway;
  const totalSot = s.sotHome + s.sotAway;
  const totalCorners = s.cornersHome + s.cornersAway;
  return Math.round(totalShots * 3.1 + totalSot * 4.2 + totalCorners * 2.4);
}

/**
 * Seleksi ketat Radar BOJAL:
 * - Hanya laga aktif dengan tempo tinggi & statistik serangan kuat.
 * - BLOKIR sinyal gol/serangan HT jika minute > htMaxMinute (default 35').
 * - BLOKIR sinyal gol/serangan FT jika minute > maxMinute (default 78').
 */
export function evaluateLiveBojalSignal(
  match: MatchItem,
  maxMinute = 78,
  htMaxMinute = 35
): BojalSignalEvaluation | null {
  if (!isActiveLiveMatch(match)) return null;
  const short = match.status.short;
  const minute = match.status.elapsed ?? 1;
  const stats = match.liveStats;
  if (!stats) return null;

  // Aturan blokir menit keras sesuai pengaturan Owner Command Center:
  // Strictly minute < maxMinute (default 78', artinya maksimal menit 77', menit 78 ke atas mutlak diblokir)
  if (minute >= maxMinute) return null;
  if (short === '1H' && minute > htMaxMinute) return null;
  if (short === 'HT') return null;

  const homeGoals = match.goals.home ?? 0;
  const awayGoals = match.goals.away ?? 0;
  const totalGoals = homeGoals + awayGoals;

  const totalShots = stats.shotsHome + stats.shotsAway;
  const totalSot = stats.sotHome + stats.sotAway;
  const totalCorners = stats.cornersHome + stats.cornersAway;
  const totalRed = stats.redHome + stats.redAway;
  const dangerousAttacksEst = estimateDangerousAttacks(match);

  // Syarat minimal statistik serangan kuat agar tidak sembarang memunculkan sinyal
  const minSotRequired = short === '1H' ? 3 : 5;
  const minShotsRequired = short === '1H' ? 7 : 12;
  if (totalSot < minSotRequired && totalShots < minShotsRequired && totalCorners < 5) {
    return null;
  }

  const paceFactor = minute > 0 ? (totalShots + totalSot * 2 + totalCorners) / Math.max(10, minute) : 0;
  const possDiff = Math.abs(stats.possessionHome - stats.possessionAway);
  const redBoost = totalRed > 0 ? 12 : 0;

  const rawScore = Math.round(
    totalSot * 6.5 +
      totalShots * 1.9 +
      totalCorners * 2.6 +
      paceFactor * 26 +
      possDiff * 0.25 +
      redBoost
  );
  const score = Math.max(0, Math.min(99, rawScore));

  if (score < 64) return null;

  const tier: BojalTier = score >= 78 ? 'BIG_BET' : 'MID_BET';

  // Indeks serangan tim untuk evaluasi dominasi & handicap
  const homeAttackIndex =
    stats.sotHome * 3.2 + stats.shotsHome * 1.2 + stats.cornersHome * 1.5 + stats.possessionHome * 0.25;
  const awayAttackIndex =
    stats.sotAway * 3.2 + stats.shotsAway * 1.2 + stats.cornersAway * 1.5 + stats.possessionAway * 0.25;
  const domSide: 'home' | 'away' = homeAttackIndex >= awayAttackIndex ? 'home' : 'away';
  const domName = domSide === 'home' ? match.home.shortName : match.away.shortName;
  const redSideAdv =
    stats.redAway > stats.redHome
      ? match.home.shortName
      : stats.redHome > stats.redAway
        ? match.away.shortName
        : null;

  let marketCategory = 'Total Asia Live';
  let recommendation = `Over ${totalGoals + 0.5} Gol FT`;
  let marketKind: BojalSignalEvaluation['marketKind'] = 'ft_over_goals';
  let targetLine = totalGoals + 0.5;
  let targetSide: 'home' | 'away' | undefined = undefined;

  // 1. PRIORITAS BABAK PERTAMA (HT) - Maksimal menit 35'
  if (short === '1H' && minute <= htMaxMinute) {
    if (totalCorners >= 4 && totalGoals <= 1) {
      marketCategory = 'Corner HT (1xBet)';
      targetLine = Math.max(4.5, totalCorners + 1.5);
      recommendation = `Over ${targetLine} Corners HT`;
      marketKind = 'over_corners_ht';
    } else {
      marketCategory = 'Total Asia HT';
      targetLine = totalGoals + 0.5;
      recommendation = `HT Over ${targetLine} Gol`;
      marketKind = 'ht_over_goals';
    }
  }
  // 2. CORNER FT LIVE (Jika Corner tinggi & serangan sayap aktif namun gol masih seret)
  else if (totalCorners >= 7 && (stats.shotsHome + stats.shotsAway >= 10) && totalGoals <= 2 && minute <= 74) {
    marketCategory = 'Total Corner FT (1xBet)';
    targetLine = Math.round((totalCorners + 2.5) * 2) / 2;
    recommendation = `Over ${targetLine} Corners FT`;
    marketKind = 'over_corners_ft';
  }
  // 3. 1X2 IN-PLAY & ASIAN HANDICAP (Jika satu tim mendominasi mutlak: possession > 62% / SOT jauh unggul / lawan kartu merah)
  else if (
    (stats.possessionHome >= 62 && stats.sotHome >= stats.sotAway + 3) ||
    stats.redAway > stats.redHome ||
    (stats.possessionAway >= 62 && stats.sotAway >= stats.sotHome + 3) ||
    stats.redHome > stats.redAway
  ) {
    const dominantSide: 'home' | 'away' =
      stats.redAway > stats.redHome || (stats.possessionHome >= 62 && stats.sotHome > stats.sotAway)
        ? 'home'
        : 'away';
    const dominantName = dominantSide === 'home' ? match.home.shortName : match.away.shortName;
    targetSide = dominantSide;

    if (homeGoals === awayGoals) {
      marketCategory = '1X2 In-Play (1xBet)';
      targetLine = 0;
      recommendation = `${dominantName} Menang (1X2 Live)`;
      marketKind = 'win_1x2';
    } else {
      marketCategory = 'Asian Handicap Live';
      targetLine = 0.5;
      recommendation = `${dominantName} -0.5 Asian Handicap Live`;
      marketKind = 'asian_handicap';
    }
  }
  // 4. BTTS (Both Teams To Score - Ya) (Jika kedua tim rajin tembakan tepat sasaran SOT >= 3 & salah satu/kedua belum cetak gol)
  else if (stats.sotHome >= 3 && stats.sotAway >= 3 && (homeGoals === 0 || awayGoals === 0) && minute <= 74) {
    marketCategory = 'BTTS Live (1xBet)';
    targetLine = 1;
    recommendation = 'Kedua Tim Cetak Gol (BTTS - Ya)';
    marketKind = 'btts';
  }
  // 5. NEXT GOAL / TEAM TOTAL (Jika salah satu tim menekan bertubi-tubi)
  else if (Math.abs(homeAttackIndex - awayAttackIndex) >= 12 && minute <= 74) {
    marketCategory = 'Next Goal / Team Total';
    targetSide = domSide;
    const currentDomGoals = domSide === 'home' ? homeGoals : awayGoals;
    targetLine = currentDomGoals + 0.5;
    recommendation = `${domName} Over ${targetLine} Gol Tim (Next Goal)`;
    marketKind = 'team_total';
  }
  // 6. TOTAL ASIA OVER FT (Kedua tim terbuka lebar dan tempo berbalas peluang emas)
  else if (totalSot >= 8 && minute <= 72) {
    marketCategory = 'Total Asia Live';
    targetLine = totalGoals + 1.0;
    recommendation = `Total Asia Over ${targetLine} Gol FT`;
    marketKind = 'ft_over_goals';
  } else {
    marketCategory = 'Total Asia Live';
    targetLine = totalGoals + 0.5;
    recommendation = `Over ${targetLine} Gol FT`;
    marketKind = 'ft_over_goals';
  }

  const statsText = `SOT ${stats.sotHome}-${stats.sotAway} · Tembakan ${stats.shotsHome}-${stats.shotsAway} · Corner ${stats.cornersHome}-${stats.cornersAway} · Penguasaan ${stats.possessionHome}%-${stats.possessionAway}% · Serangan Berbahaya ~${dangerousAttacksEst}${
    totalRed > 0 ? ` · Kartu Merah ${stats.redHome}-${stats.redAway}` : ''
  }`;

  const reason = `Peluang emas menit ${minute}' (${totalSot} tepat sasaran, ${totalShots} tembakan, ~${dangerousAttacksEst} serangan berbahaya${
    redSideAdv ? `, keunggulan pemain ${redSideAdv}` : ''
  }).`;

  return {
    match,
    tier,
    score,
    dangerousAttacksEst,
    marketCategory,
    recommendation,
    marketKind,
    targetLine,
    targetSide,
    reason,
    statsText,
  };
}

function dailyHistoryKey(wibDate: string): string {
  return `vip_ghresya_bojal_daily_v2_${wibDate}`;
}

export function loadDailyBojalHistory(): BojalDailyRecord[] {
  const todayWib = getWibDateString(0);
  try {
    // Hapus key hari-hari sebelumnya saat pergantian 00:00 WIB
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('vip_ghresya_bojal_daily_v2_') && k !== dailyHistoryKey(todayWib)) {
        localStorage.removeItem(k);
      }
    }
    const raw = localStorage.getItem(dailyHistoryKey(todayWib));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BojalDailyRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveDailyBojalHistory(items: BojalDailyRecord[]): void {
  const todayWib = getWibDateString(0);
  try {
    localStorage.setItem(dailyHistoryKey(todayWib), JSON.stringify(items));
  } catch {
    // Ignore storage error
  }
}

export function reconcileDailyHistory(
  existing: BojalDailyRecord[],
  latestLive: MatchItem[],
  finishedToday: MatchItem[]
): {
  records: BojalDailyRecord[];
  newlyWon: BojalDailyRecord[];
  goalScoredOnRadar: { match: MatchItem; scoreLabel: string }[];
} {
  const matchLookup = new Map<string, MatchItem>();
  for (const m of finishedToday) matchLookup.set(m.id, m);
  for (const m of latestLive) matchLookup.set(m.id, m);

  const newlyWon: BojalDailyRecord[] = [];
  const goalScoredOnRadar: { match: MatchItem; scoreLabel: string }[] = [];

  const updated: BojalDailyRecord[] = existing.map((rec): BojalDailyRecord => {
    const m = matchLookup.get(rec.matchId);
    if (!m) return rec;

    const hg = m.goals.home ?? rec.initialHomeGoals;
    const ag = m.goals.away ?? rec.initialAwayGoals;
    const totalG = hg + ag;
    const curScoreStr = `${hg}-${ag}`;
    const totalCorners = m.liveStats
      ? m.liveStats.cornersHome + m.liveStats.cornersAway
      : rec.initialCorners;

    if (curScoreStr !== rec.lastScore && isActiveLiveMatch(m)) {
      goalScoredOnRadar.push({ match: m, scoreLabel: curScoreStr });
    }

    if (rec.status !== 'PENDING') {
      return { ...rec, lastScore: curScoreStr };
    }

    let won = false;
    if (rec.marketKind === 'ht_over_goals' || rec.marketKind === 'ft_over_goals') {
      won = totalG > rec.targetLine;
    } else if (rec.marketKind === 'team_total' || rec.marketKind === 'next_goal') {
      const teamG = rec.targetSide === 'away' ? ag : hg;
      won = teamG > rec.targetLine;
    } else if (rec.marketKind === 'over_corners_ht' || rec.marketKind === 'over_corners_ft') {
      won = totalCorners > rec.targetLine;
    } else if (rec.marketKind === 'btts') {
      won = hg >= 1 && ag >= 1;
    } else if (rec.marketKind === 'win_1x2') {
      const diff = rec.targetSide === 'away' ? ag - hg : hg - ag;
      won = diff > 0 && isFinishedMatch(m);
    } else if (rec.marketKind === 'asian_handicap') {
      const diff = rec.targetSide === 'away' ? ag - hg : hg - ag;
      won = diff >= 1 && isFinishedMatch(m);
    }

    if (won) {
      const nextRec: BojalDailyRecord = {
        ...rec,
        lastScore: curScoreStr,
        status: 'WIN',
        resolvedAt: Date.now(),
      };
      newlyWon.push(nextRec);
      return nextRec;
    }

    const htEnded =
      (rec.marketKind === 'ht_over_goals' || rec.marketKind === 'over_corners_ht') &&
      (m.status.short === 'HT' || m.status.short === '2H' || isFinishedMatch(m));

    if (htEnded || isFinishedMatch(m)) {
      return {
        ...rec,
        lastScore: curScoreStr,
        status: 'LOSE',
        resolvedAt: Date.now(),
      };
    }

    return { ...rec, lastScore: curScoreStr };
  });

  saveDailyBojalHistory(updated);
  return { records: updated, newlyWon, goalScoredOnRadar };
}
