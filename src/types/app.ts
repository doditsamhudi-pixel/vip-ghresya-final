export type MainTab = 'jadwal' | 'live_radar' | 'auto_bill';

export type VipDurationType = '1D' | '7D' | '30D' | 'PERMANEN' | 'CUSTOM';

export interface VipAccessInfo {
  code: string;
  label: string;
  durationType: VipDurationType;
  expiresAt: number | null;
  deviceId: string | null;
}

export interface AdminVipRecord extends VipAccessInfo {
  createdAt: number;
  boundAt: number | null;
  lastUsedAt: number | null;
  frozen: boolean;
}

export interface MatchLiveStats {
  possessionHome: number;
  possessionAway: number;
  shotsHome: number;
  shotsAway: number;
  sotHome: number;
  sotAway: number;
  cornersHome: number;
  cornersAway: number;
  foulsHome: number;
  foulsAway: number;
  yellowHome: number;
  yellowAway: number;
  redHome: number;
  redAway: number;
  xgHome?: number | null;
  xgAway?: number | null;
  bigChancesHome?: number | null;
  bigChancesAway?: number | null;
  passesTotalHome?: number | null;
  passesTotalAway?: number | null;
  passesAccHome?: number | null;
  passesAccAway?: number | null;
  passesPctHome?: number | null;
  passesPctAway?: number | null;
  savesHome?: number | null;
  savesAway?: number | null;
  offsidesHome?: number | null;
  offsidesAway?: number | null;
}

export interface HalfStatsBundle {
  full: MatchLiveStats | null;
  firstHalf: MatchLiveStats | null;
  secondHalf: MatchLiveStats | null;
}

export interface MatchEvent {
  minute: number;
  side: 'home' | 'away';
  type: 'goal' | 'own_goal' | 'penalty' | 'yellow' | 'red' | 'other';
  playerName: string | null;
  detail: string;
  period?: 1 | 2 | 3;
}

export interface SubstitutionEvent {
  minute: number;
  side: 'home' | 'away';
  playerIn: string;
  playerOut: string;
}

export interface MatchItem {
  id: string;
  espnEventId: string;
  dateIso: string;
  wibDate: string;
  timestamp: number;
  status: {
    state: 'pre' | 'in' | 'post';
    long: string;
    short: string;
    elapsed: number | null;
  };
  league: {
    id: string;
    slug: string;
    name: string;
    country: string;
    priority: number;
    logo?: string;
  };
  home: {
    id: string;
    name: string;
    shortName: string;
    logo: string | null;
    winner: boolean | null;
  };
  away: {
    id: string;
    name: string;
    shortName: string;
    logo: string | null;
    winner: boolean | null;
  };
  goals: {
    home: number | null;
    away: number | null;
  };
  events: MatchEvent[];
  liveStats: MatchLiveStats | null;
  odds: {
    details: string | null;
    overUnder: number | null;
    provider: string | null;
  } | null;
}

export interface TeamPastMatch {
  id: string;
  dateIso: string;
  wibDate: string;
  timestamp: number;
  homeName: string;
  awayName: string;
  homeLogo: string | null;
  awayLogo: string | null;
  homeGoals: number;
  awayGoals: number;
  opponentName: string;
  opponentLogo: string | null;
  isHome: boolean;
  teamGoals: number;
  oppGoals: number;
  result: 'W' | 'D' | 'L';
  leagueName: string;
}

export interface LineupPlayer {
  id: string;
  name: string;
  number: number | null;
  pos: 'GK' | 'DF' | 'MF' | 'FW';
  photo: string | null;
  flag: string | null;
  grid?: string | null;
  formationPlace?: number | null;
  isCaptain?: boolean;
  goals?: number;
  assists?: number;
  yellowCards?: number;
  redCards?: number;
  subbedOut?: boolean;
  subbedIn?: boolean;
  rating?: string | null;
}

export interface TeamLineup {
  isOfficial: boolean;
  formation: string | null;
  coachName: string | null;
  teamColor?: string | null;
  starters: LineupPlayer[];
  substitutes: LineupPlayer[];
}

export interface InjuryItem {
  side: 'home' | 'away';
  teamName: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW';
  status: string;
  reason: string;
}

export interface StandingRow {
  rank: number;
  teamId: string;
  teamName: string;
  teamLogo: string | null;
  played: number;
  win: number;
  draw: number;
  lose: number;
  gf: number;
  ga: number;
  points: number;
}

export interface H2HMatch {
  id: string;
  wibDate: string;
  competition: string;
  homeName: string;
  awayName: string;
  homeLogo?: string | null;
  awayLogo?: string | null;
  homeGoals: number;
  awayGoals: number;
}

export interface MatchSummaryData {
  eventId: string;
  leagueSlug: string;
  matchStats: MatchLiveStats | null;
  statsByPeriod: HalfStatsBundle;
  keyEvents: MatchEvent[];
  substitutions: SubstitutionEvent[];
  homeLineup: TeamLineup;
  awayLineup: TeamLineup;
  injuries: InjuryItem[];
  standings: StandingRow[];
  h2hMatches: H2HMatch[];
  homeLast5: TeamPastMatch[];
  awayLast5: TeamPastMatch[];
  odds: {
    details: string | null;
    overUnder: number | null;
    spread: number | null;
    homeMoneyLine: number | null;
    awayMoneyLine: number | null;
  } | null;
  sourcesUsed?: string[];
  fetchedAt: number;
}

export interface MarketPickOption {
  category: string;
  market: string;
  confidence: number;
  rationale: string;
}

export interface TeamStatSummary {
  matchesCount: number;
  avgScored: number;
  avgConceded: number;
  avgTotalGoals: number;
  bttsRate: number;
  over25Rate: number;
  estAvgCorners: number;
  estAvgCards: number;
  winRate: number;
  formString: string;
  rank: number | null;
  points: number | null;
  sosFactor: number;
}

export interface FullMatchAnalysis {
  homeStats: TeamStatSummary;
  awayStats: TeamStatSummary;
  projectedHomeGoals: number;
  projectedAwayGoals: number;
  projectedHtCorners: number;
  projectedFtCorners: number;
  bttsProb: number;
  over25Prob: number;
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  markets1xBet: MarketPickOption[];
  bestPick: {
    market: string;
    category: string;
    reason: string;
  };
  avoidPick: {
    market: string;
    reason: string;
  };
  dangerSide: {
    team: 'HOME' | 'AWAY';
    teamName: string;
    reason: string;
  };
  coachAndInternal: {
    homeCoach: string;
    awayCoach: string;
    tacticalSummary: string;
    absenceImpact: string;
  };
  cornerDeepAnalysis: {
    htOutlook: string;
    ftOutlook: string;
    wingerAndSetPieceFactor: string;
    tacticalAndEarlyGoalEffect: string;
  };
  bttsDeepAnalysis: {
    attackVsDefenseSummary: string;
    sosCalibrationNote: string;
    verdict: string;
  };
}

export type BojalTier = 'MID_BET' | 'BIG_BET';

export type BojalMarketKind =
  | 'ht_over_goals'
  | 'ft_over_goals'
  | 'next_goal'
  | 'team_total'
  | 'asian_handicap'
  | 'over_corners_ht'
  | 'over_corners_ft'
  | 'btts'
  | 'win_1x2'
  | 'combo_live';

export interface BojalSignalEvaluation {
  match: MatchItem;
  tier: BojalTier;
  score: number;
  dangerousAttacksEst: number;
  marketCategory: string;
  recommendation: string;
  marketKind: BojalMarketKind;
  targetLine: number;
  targetSide?: 'home' | 'away';
  reason: string;
  statsText: string;
}

export interface BojalDailyRecord {
  id: string;
  matchId: string;
  leagueName: string;
  homeName: string;
  awayName: string;
  tier: BojalTier;
  recommendation: string;
  marketKind: BojalMarketKind;
  targetLine: number;
  targetSide?: 'home' | 'away';
  triggerMinute: number;
  initialHomeGoals: number;
  initialAwayGoals: number;
  initialCorners: number;
  lastScore: string;
  status: 'PENDING' | 'WIN' | 'LOSE';
  createdAt: number;
  resolvedAt?: number;
}

export type AutoBillMode = 'SAVE' | 'BRUTAL';

export interface AutoBillLeg {
  matchId: string;
  leagueName: string;
  country: string;
  kickoffWib: string;
  homeName: string;
  awayName: string;
  marketCategory: string;
  pickLabel: string;
  confidence: number;
  reason: string;
}

export interface GeneratedAutoBill {
  id: string;
  mode: AutoBillMode;
  createdAt: number;
  expiresAt: number;
  legs: AutoBillLeg[];
  signature: string;
}

export interface ApiKeySlotInfo {
  index: number;
  maskedKey: string;
  used: number;
  limit: number;
  exhausted: boolean;
  status: 'ACTIVE' | 'LIMIT_EXHAUSTED' | 'ERROR';
  lastError: string | null;
}

export interface ApiKeyPoolStatus {
  dayUtc: string;
  nextResetWib: string;
  activeKeysCount: number;
  totalLimit: number;
  totalUsed: number;
  totalRemaining: number;
  slots: ApiKeySlotInfo[];
}

export interface DataLayerHealth {
  id: 'api_football' | 'espn' | 'thesportsdb' | 'openfootball' | 'openligadb';
  name: string;
  status: 'OK' | 'DEGRADED' | 'ERROR';
  latencyMs: number | null;
  detail: string;
  checkedAt: number;
}

export interface CacheStatsInfo {
  scheduleEntries: number;
  liveEntries: number;
  summaryEntries: number;
  standingsEntries: number;
  openFootballEntries: number;
}

export interface SystemSettings {
  bojalMaxMinute: number;
  bojalHtMaxMinute: number;
}

export interface SystemLogEntry {
  id: string;
  timestamp: number;
  level: 'INFO' | 'WARN' | 'ERROR';
  source: string;
  message: string;
}

export interface OwnerLockInfo {
  locked: boolean;
  ownerDeviceId: string | null;
  lockedAt: number | null;
  currentDeviceId: string;
  isCurrentDeviceOwner: boolean;
}

