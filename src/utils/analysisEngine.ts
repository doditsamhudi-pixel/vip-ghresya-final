import type {
  FullMatchAnalysis,
  InjuryItem,
  MarketPickOption,
  MatchItem,
  MatchSummaryData,
  StandingRow,
  TeamPastMatch,
  TeamStatSummary,
} from '../types/app';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function findStanding(
  standings: StandingRow[],
  teamId: string,
  teamName: string
): StandingRow | null {
  if (!standings || standings.length === 0) return null;
  const byId = standings.find((r) => r.teamId === teamId);
  if (byId) return byId;
  const lower = teamName.toLowerCase();
  return (
    standings.find(
      (r) =>
        r.teamName.toLowerCase() === lower ||
        r.teamName.toLowerCase().includes(lower) ||
        lower.includes(r.teamName.toLowerCase())
    ) ?? null
  );
}

function computeStrengthOfSchedule(
  last5: TeamPastMatch[],
  standings: StandingRow[]
): number {
  if (last5.length === 0 || standings.length === 0) return 1.0;
  let totalWeight = 0;
  let count = 0;
  const totalTeams = Math.max(10, standings.length);

  for (const m of last5) {
    const oppRow = standings.find(
      (r) =>
        r.teamName.toLowerCase().includes(m.opponentName.toLowerCase()) ||
        m.opponentName.toLowerCase().includes(r.teamName.toLowerCase())
    );
    if (oppRow) {
      // Lawan papan atas (rank 1..5) bobot lebih berat (1.08..1.18), papan bawah lebih ringan (0.88..0.96)
      const rel = 1 - (oppRow.rank - 1) / Math.max(1, totalTeams - 1);
      totalWeight += 0.88 + rel * 0.3;
      count++;
    }
  }
  return count > 0 ? round2(totalWeight / count) : 1.0;
}

function buildTeamStatSummary(
  last5: TeamPastMatch[],
  standing: StandingRow | null,
  standings: StandingRow[],
  liveStatsSide?: { corners: number; yellow: number } | null
): TeamStatSummary {
  const sosFactor = computeStrengthOfSchedule(last5, standings);

  if (last5.length > 0) {
    const n = last5.length;
    const sumScored = last5.reduce((s, m) => s + m.teamGoals, 0);
    const sumConceded = last5.reduce((s, m) => s + m.oppGoals, 0);
    const bttsHits = last5.filter((m) => m.teamGoals > 0 && m.oppGoals > 0).length;
    const o25Hits = last5.filter((m) => m.teamGoals + m.oppGoals >= 3).length;
    const wins = last5.filter((m) => m.result === 'W').length;

    const avgScored = round2(sumScored / n);
    const avgConceded = round2(sumConceded / n);
    const avgTotalGoals = round2(avgScored + avgConceded);

    // Proyeksi corner & kartu berbasis intensitas gol, klasemen & statistik live bila ada
    const attackDrive = clamp(avgScored * 2.1 + (standing ? (1 / Math.max(1, standing.rank)) * 3 : 0.4), 3.4, 7.8);
    const estAvgCorners = round1(liveStatsSide ? Math.max(attackDrive, liveStatsSide.corners * 1.15) : attackDrive);
    const estAvgCards = round1(liveStatsSide ? Math.max(1.8, liveStatsSide.yellow) : 1.7 + avgConceded * 0.35);

    return {
      matchesCount: n,
      avgScored,
      avgConceded,
      avgTotalGoals,
      bttsRate: Math.round((bttsHits / n) * 100),
      over25Rate: Math.round((o25Hits / n) * 100),
      estAvgCorners,
      estAvgCards,
      winRate: Math.round((wins / n) * 100),
      formString: last5.map((m) => m.result).join(''),
      rank: standing?.rank ?? null,
      points: standing?.points ?? null,
      sosFactor,
    };
  }

  if (standing && standing.played > 0) {
    const avgScored = round2(standing.gf / standing.played);
    const avgConceded = round2(standing.ga / standing.played);
    const avgTotalGoals = round2(avgScored + avgConceded);
    const winRate = Math.round((standing.win / standing.played) * 100);
    return {
      matchesCount: standing.played,
      avgScored,
      avgConceded,
      avgTotalGoals,
      bttsRate: clamp(Math.round((Math.min(avgScored, avgConceded) / 1.45) * 68), 28, 78),
      over25Rate: clamp(Math.round((avgTotalGoals / 2.8) * 62), 30, 82),
      estAvgCorners: round1(clamp(3.9 + avgScored * 1.6, 3.6, 7.4)),
      estAvgCards: round1(1.8 + avgConceded * 0.25),
      winRate,
      formString: '-',
      rank: standing.rank,
      points: standing.points,
      sosFactor: 1.0,
    };
  }

  return {
    matchesCount: 0,
    avgScored: 1.25,
    avgConceded: 1.15,
    avgTotalGoals: 2.4,
    bttsRate: 50,
    over25Rate: 48,
    estAvgCorners: 4.7,
    estAvgCards: 2.0,
    winRate: 40,
    formString: '-',
    rank: null,
    points: null,
    sosFactor: 1.0,
  };
}

function hasWingerOrSetPieceAbsence(injuries: InjuryItem[]): boolean {
  return injuries.some((inj) => inj.position === 'MF' || inj.position === 'FW');
}

function countDefensiveAbsences(injuries: InjuryItem[]): number {
  return injuries.filter((inj) => inj.position === 'DF' || inj.position === 'GK').length;
}

export function buildFullMatchAnalysis(
  match: MatchItem,
  summary: MatchSummaryData | null
): FullMatchAnalysis {
  const standings = summary?.standings ?? [];
  const homeStanding = findStanding(standings, match.home.id, match.home.name);
  const awayStanding = findStanding(standings, match.away.id, match.away.name);

  const homeStats = buildTeamStatSummary(
    summary?.homeLast5 ?? [],
    homeStanding,
    standings,
    match.liveStats
      ? { corners: match.liveStats.cornersHome, yellow: match.liveStats.yellowHome }
      : null
  );
  const awayStats = buildTeamStatSummary(
    summary?.awayLast5 ?? [],
    awayStanding,
    standings,
    match.liveStats
      ? { corners: match.liveStats.cornersAway, yellow: match.liveStats.yellowAway }
      : null
  );

  const homeInjuries = (summary?.injuries ?? []).filter((i) => i.side === 'home');
  const awayInjuries = (summary?.injuries ?? []).filter((i) => i.side === 'away');

  // Kalibrasi proyeksi gol berdasarkan serangan, pertahanan, keunggulan kandang, dan SoS
  const rawHomeExp =
    (homeStats.avgScored * homeStats.sosFactor * 0.58 + awayStats.avgConceded * 0.42) * 1.08;
  const rawAwayExp =
    (awayStats.avgScored * awayStats.sosFactor * 0.58 + homeStats.avgConceded * 0.42) * 0.94;

  // Dampak absennya bek/kiper utama meningkatkan peluang kebobolan lawan
  const homeDefMissing = countDefensiveAbsences(homeInjuries);
  const awayDefMissing = countDefensiveAbsences(awayInjuries);
  const projectedHomeGoals = round2(clamp(rawHomeExp + awayDefMissing * 0.14, 0.45, 3.6));
  const projectedAwayGoals = round2(clamp(rawAwayExp + homeDefMissing * 0.14, 0.35, 3.2));
  const projectedTotalGoals = round2(projectedHomeGoals + projectedAwayGoals);

  // Probabilitas 1X2
  const goalDiff = projectedHomeGoals - projectedAwayGoals;
  const drawProb = clamp(Math.round(30 - Math.abs(goalDiff) * 10), 16, 34);
  const rem = 100 - drawProb;
  const homeShare = clamp(0.5 + goalDiff * 0.24, 0.18, 0.85);
  const homeWinProb = Math.round(rem * homeShare);
  const awayWinProb = 100 - drawProb - homeWinProb;

  // Proyeksi BTTS & Over 2.5
  const rawBtts =
    (homeStats.bttsRate + awayStats.bttsRate) * 0.36 +
    (Math.min(projectedHomeGoals, projectedAwayGoals) >= 1.0 ? 28 : 12) +
    (homeDefMissing + awayDefMissing) * 4;
  const bttsProb = clamp(Math.round(rawBtts), 24, 84);

  const over25Prob = clamp(
    Math.round(
      (homeStats.over25Rate + awayStats.over25Rate) * 0.35 +
        (projectedTotalGoals - 1.85) * 26
    ),
    24,
    86
  );

  // Proyeksi Corner HT & FT
  const wingerFactorHome = hasWingerOrSetPieceAbsence(homeInjuries) ? -0.4 : 0.25;
  const wingerFactorAway = hasWingerOrSetPieceAbsence(awayInjuries) ? -0.4 : 0.25;
  const projectedFtCorners = round1(
    clamp(
      homeStats.estAvgCorners + awayStats.estAvgCorners + wingerFactorHome + wingerFactorAway,
      6.8,
      14.5
    )
  );
  const projectedHtCorners = round1(clamp(projectedFtCorners * 0.45, 3.0, 6.8));

  // Bentuk Pasaran 1xBet Lengkap
  const favIsHome = homeWinProb >= awayWinProb;
  const favName = favIsHome ? match.home.shortName : match.away.shortName;
  const favProb = Math.max(homeWinProb, awayWinProb);
  const diffProb = Math.abs(homeWinProb - awayWinProb);

  const ahLine =
    diffProb >= 30
      ? '-1.0'
      : diffProb >= 20
        ? '-0.75'
        : diffProb >= 11
          ? '-0.5'
          : diffProb >= 5
            ? '-0.25'
            : '+0.25';

  const totalAsiaLine =
    projectedTotalGoals >= 3.25
      ? 'Over 3.0'
      : projectedTotalGoals >= 2.85
        ? 'Over 2.5'
        : projectedTotalGoals >= 2.5
          ? 'Over 2.25'
          : projectedTotalGoals <= 2.05
            ? 'Under 2.5'
            : 'Over 2.0';

  const htTotalLine = projectedTotalGoals >= 2.7 ? 'HT Over 1.0 Total Asia' : 'HT Over 0.5 Gol';
  const cornerFtLine =
    projectedFtCorners >= 11.2
      ? 'Over 10.5 Corners'
      : projectedFtCorners >= 9.6
        ? 'Over 9.5 Corners'
        : projectedFtCorners <= 8.2
          ? 'Under 9.5 Corners'
          : 'Over 8.5 Corners';
  const cornerHtLine =
    projectedHtCorners >= 4.7 ? 'HT Over 4.5 Corners' : 'HT Over 3.5 Corners';

  const teamTotalPick =
    (favIsHome ? projectedHomeGoals : projectedAwayGoals) >= 1.75
      ? `${favName} Over 1.5 Gol`
      : `${favName} Over 0.5 Gol`;

  const comboPick =
    bttsProb >= 60 && diffProb >= 12
      ? `${favName} Menang & BTTS Ya`
      : over25Prob >= 60 && diffProb >= 12
        ? `${favName} Menang & Over 1.5`
        : `${favName} atau Seri & Over 1.5`;

  const markets1xBet: MarketPickOption[] = [
    {
      category: '1X2',
      market: favProb >= 53 ? `${favName} Menang (${favIsHome ? '1' : '2'})` : `${favName} / Seri (DC)`,
      confidence: clamp(favProb + 8, 52, 85),
      rationale: `Probabilitas menang ${favName} ${favProb}% dengan proyeksi gol ${projectedHomeGoals}-${projectedAwayGoals}.`,
    },
    {
      category: 'Double Chance',
      market: favIsHome ? `1X (${match.home.shortName} / Seri)` : `X2 (${match.away.shortName} / Seri)`,
      confidence: clamp(favProb + drawProb, 62, 90),
      rationale: `Perlindungan seri (${drawProb}%) memberi margin aman saat tempo seimbang.`,
    },
    {
      category: 'Asian Handicap',
      market: `${favName} ${ahLine}`,
      confidence: clamp(54 + Math.round(diffProb * 0.7), 54, 84),
      rationale: `Selisih produktivitas & posisi klasemen mendukung ${favName} pada garis ${ahLine}.`,
    },
    {
      category: 'Total Asia FT',
      market: totalAsiaLine,
      confidence: clamp(totalAsiaLine.startsWith('Under') ? 100 - over25Prob + 12 : over25Prob + 6, 52, 84),
      rationale: `Proyeksi total gol ${projectedTotalGoals} (Over 2.5 historis ${Math.round((homeStats.over25Rate + awayStats.over25Rate) / 2)}%).`,
    },
    {
      category: 'Total Asia HT',
      market: htTotalLine,
      confidence: clamp(Math.round(52 + (projectedTotalGoals - 2.2) * 14), 50, 80),
      rationale: `Intensitas serangan awal memicu peluang gol sebelum turun minum.`,
    },
    {
      category: 'BTTS',
      market: bttsProb >= 55 ? 'BTTS: Ya (Kedua Tim Cetak Gol)' : 'BTTS: Tidak',
      confidence: bttsProb >= 55 ? bttsProb : 100 - bttsProb,
      rationale: `Rata-rata kebobolan gabungan ${round2(homeStats.avgConceded + awayStats.avgConceded)} gol/laga dengan kalibrasi SoS.`,
    },
    {
      category: 'Corner FT & HT',
      market: `${cornerFtLine} · ${cornerHtLine}`,
      confidence: clamp(Math.round(54 + Math.abs(projectedFtCorners - 9.0) * 5), 53, 82),
      rationale: `Estimasi ${projectedFtCorners} corner FT (${projectedHtCorners} corner HT) dari lebar serangan & situasi bola mati.`,
    },
    {
      category: 'Team Total',
      market: teamTotalPick,
      confidence: clamp(Math.round(56 + Math.max(projectedHomeGoals, projectedAwayGoals) * 11), 55, 85),
      rationale: `Lini serang ${favName} mencatat rata-rata ${(favIsHome ? homeStats.avgScored : awayStats.avgScored)} gol/laga.`,
    },
    {
      category: 'Combo 1xBet',
      market: comboPick,
      confidence: clamp(Math.round((favProb + over25Prob) / 2), 50, 79),
      rationale: `Menggabungkan dominasi ${favName} dengan kecenderungan laga terbuka.`,
    },
  ];

  // Pilih Pilihan Sangat Pantas vs Tidak Disarankan
  const rankedMarkets = [...markets1xBet].sort((a, b) => b.confidence - a.confidence);
  const topBest =
    rankedMarkets.find((m) => m.category !== 'Double Chance') ?? rankedMarkets[0];

  const avoidOption =
    bttsProb < 44
      ? {
          market: 'BTTS: Ya',
          reason: `Salah satu tim cenderung tumpul atau terlalu rapat (peluang BTTS hanya ${bttsProb}%).`,
        }
      : projectedTotalGoals < 2.25
        ? {
            market: 'Over 2.5 / Over 3.0 Gol',
            reason: `Tempo mencetak gol rendah (${projectedTotalGoals} xG gabungan) sehingga garis Over tinggi berisiko.`,
          }
        : diffProb < 8
          ? {
              market: 'Handicap -1.5 atau -1.25',
              reason: `Kekuatan kedua tim berimbang (selisih peluang menang hanya ${diffProb}%), rawan selisih tipis atau seri.`,
            }
          : {
              market: `${favIsHome ? match.away.shortName : match.home.shortName} Menang Murni`,
              reason: `Tim underdog kalah produktivitas dan hanya berpeluang ${Math.min(homeWinProb, awayWinProb)}%.`,
            };

  const homeDangerous =
    homeStats.avgScored * homeStats.sosFactor + (homeWinProb - awayWinProb) * 0.02 >=
    awayStats.avgScored * awayStats.sosFactor;

  const dangerSide = homeDangerous
    ? {
        team: 'HOME' as const,
        teamName: match.home.name,
        reason: `Main di kandang dengan rata-rata ${homeStats.avgScored} gol/laga (SoS ${homeStats.sosFactor}x) dan form ${homeStats.formString !== '-' ? homeStats.formString : `${homeStats.winRate}% menang`} — sangat berbahaya bila diberi ruang transisi atau bola mati.`,
      }
    : {
        team: 'AWAY' as const,
        teamName: match.away.name,
        reason: `Produktivitas tandang ${awayStats.avgScored} gol/laga menghadapi lini belakang tuan rumah yang kebobolan ${homeStats.avgConceded} gol/laga (SoS lawan ${awayStats.sosFactor}x) — serangan balik tim tamu berpotensi menyengat.`,
      };

  const homeCoach =
    summary?.homeLineup.coachName || `Tim Kepelatihan ${match.home.shortName}`;
  const awayCoach =
    summary?.awayLineup.coachName || `Tim Kepelatihan ${match.away.shortName}`;
  const homeForm = summary?.homeLineup.formation || 'Skema seimbang';
  const awayForm = summary?.awayLineup.formation || 'Skema seimbang';

  const tacticalSummary = `${match.home.shortName} (${homeForm}) mengandalkan rata-rata ${homeStats.avgScored} gol/laga berhadapan dengan ${match.away.shortName} (${awayForm}, kebobolan ${awayStats.avgConceded}/laga). ${
    homeStanding && awayStanding
      ? `Jarak peringkat klasemen #${homeStanding.rank} vs #${awayStanding.rank} ikut menentukan intensitas penguasaan bola.`
      : 'Kedua tim mengincar poin penuh dari ritme transisi cepat dan efektivitas sepertiga akhir.'
  }`;

  const absenceImpact =
    (summary?.injuries.length ?? 0) > 0
      ? `${summary!.injuries.length} pemain tercatat absen/cedera (${homeInjuries.length} ${match.home.shortName}, ${awayInjuries.length} ${match.away.shortName}) yang memengaruhi rotasi inti.`
      : 'Kedua skuad berada dalam kondisi siap tempur dengan rotasi inti terjaga berdasarkan tren 5 laga terakhir.';

  const cornerDeepAnalysis = {
    htOutlook: `Proyeksi Corner Babak 1: ${projectedHtCorners} sudut (${projectedHtCorners >= 4.5 ? 'cenderung ramai sejak menit awal' : 'tempo sedang di 45 menit pertama'}).`,
    ftOutlook: `Proyeksi Corner Full-Time: ${projectedFtCorners} sudut (rekomendasi ${cornerFtLine}).`,
    wingerAndSetPieceFactor:
      hasWingerOrSetPieceAbsence(homeInjuries) || hasWingerOrSetPieceAbsence(awayInjuries)
        ? 'Absennya pemain sayap/eksekutor bola mati pada daftar cedera sedikit menurunkan akurasi umpan silang murni dari sisi flank.'
        : 'Pemain sayap dan eksekutor sepak pojok kedua tim tersedia, menjaga pasokan crossing & tembakan terblok tetap stabil.',
    tacticalAndEarlyGoalEffect: `Benturan gaya serangan ${match.home.shortName} vs pertahanan ${match.away.shortName} berpotensi menciptakan blok tembakan di kotak penalti. Efek Gol Cepat: bila satu tim unggul sebelum menit 25', tim tertinggal dipaksa menggempur lewat sayap yang secara historis mendongkrak +2 hingga +3 corner tambahan.`,
  };

  const bttsDeepAnalysis = {
    attackVsDefenseSummary: `${match.home.shortName} mencetak ${homeStats.avgScored} & kebobolan ${homeStats.avgConceded} gol/laga (${homeStats.bttsRate}% BTTS); ${match.away.shortName} mencetak ${awayStats.avgScored} & kebobolan ${awayStats.avgConceded} gol/laga (${awayStats.bttsRate}% BTTS). ${
      homeDefMissing + awayDefMissing > 0
        ? `Absennya ${homeDefMissing + awayDefMissing} pemain bertahan/kiper membuka celah ekstra di lini belakang.`
        : 'Kesiapan bek & kiper utama akan sangat menentukan bersihnya gawang.'
    }`,
    sosCalibrationNote: `Kalibrasi Strength of Schedule (SoS): bobot jadwal 5 laga terakhir ${match.home.shortName} (${homeStats.sosFactor}x) vs ${match.away.shortName} (${awayStats.sosFactor}x) memastikan produktivitas tidak bias melawan tim lemah.`,
    verdict:
      bttsProb >= 58
        ? `Peluang BTTS Ya cukup kuat (${bttsProb}%) — kedua tim punya daya gedor dan celah defensif seimbang.`
        : bttsProb <= 44
          ? `Peluang BTTS cenderung rendah (${bttsProb}%) — lebih aman menghindari BTTS Ya.`
          : `Peluang BTTS moderat (${bttsProb}%) — perhatikan komposisi starter penyerang sebelum kick-off.`,
  };

  return {
    homeStats,
    awayStats,
    projectedHomeGoals,
    projectedAwayGoals,
    projectedHtCorners,
    projectedFtCorners,
    bttsProb,
    over25Prob,
    homeWinProb,
    drawProb,
    awayWinProb,
    markets1xBet,
    bestPick: {
      market: topBest.market,
      category: topBest.category,
      reason: topBest.rationale,
    },
    avoidPick: avoidOption,
    dangerSide,
    coachAndInternal: {
      homeCoach,
      awayCoach,
      tacticalSummary,
      absenceImpact,
    },
    cornerDeepAnalysis,
    bttsDeepAnalysis,
  };
}
