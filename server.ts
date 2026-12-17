import { initBlobPersistence, syncAllToBlob } from './blobSync.js';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ESPN_SOCCER_BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const ESPN_SOCCER_V2_BASE = 'https://site.api.espn.com/apis/v2/sports/soccer';
const API_FOOTBALL_BASE = 'https://v3.football.api-sports.io';
const SPORTSDB_BASE = 'https://www.thesportsdb.com/api/v1/json/123';
const OPENFOOTBALL_CDN_BASE = 'https://cdn.jsdelivr.net/gh/openfootball/football.json@master';
const OPENLIGADB_BASE = 'https://api.openligadb.de';

// ============================================================================
// 1. KEAMANAN VIP, DEVICE LOCK, OWNER LOCK & ADMIN RAHASIA (SERVER-SIDE)
// ============================================================================
const DATA_DIR = process.env.VERCEL ? '/tmp/vip-data' : path.resolve(__dirname, 'data');
const VIP_STORE_PATH = path.resolve(DATA_DIR, 'vip-codes.json');
const ADMIN_PIN_PATH = path.resolve(DATA_DIR, 'admin-pin.json');
const OWNER_LOCK_PATH = path.resolve(DATA_DIR, 'owner-lock.json');
const APIF_KEYS_PATH = path.resolve(DATA_DIR, 'apif-keys.json');
const SYSTEM_SETTINGS_PATH = path.resolve(DATA_DIR, 'system-settings.json');
const SYSTEM_LOGS_PATH = path.resolve(DATA_DIR, 'system-logs.json');
if (
  !VIP_STORE_PATH.startsWith(DATA_DIR + path.sep) ||
  !ADMIN_PIN_PATH.startsWith(DATA_DIR + path.sep) ||
  !OWNER_LOCK_PATH.startsWith(DATA_DIR + path.sep) ||
  !APIF_KEYS_PATH.startsWith(DATA_DIR + path.sep) ||
  !SYSTEM_SETTINGS_PATH.startsWith(DATA_DIR + path.sep) ||
  !SYSTEM_LOGS_PATH.startsWith(DATA_DIR + path.sep)
) {
  throw new Error('Invalid VIP store path');
}

const ADMIN_SCRYPT_SALT = 'ghresya-vip-salt-v1';
// Default scrypt hash untuk Master PIN "GHRESYA2026" jika admin-pin.json belum ada
const DEFAULT_ADMIN_SCRYPT_HEX =
  'fbb1e180f2881f16a48d7ebd79b52c5ed5a678f1f6dce0eea8c9a6da695d7d64';
const SESSION_SECRET =
  process.env.VIP_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export type VipDurationType = '1D' | '7D' | '30D' | 'PERMANEN' | 'CUSTOM';

interface VipCodeRecord {
  code: string;
  label: string;
  durationType: VipDurationType;
  createdAt: number;
  expiresAt: number | null;
  deviceId: string | null;
  boundAt: number | null;
  lastUsedAt: number | null;
  frozen: boolean;
}

function loadVipStore(): VipCodeRecord[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(VIP_STORE_PATH)) {
      const initial: VipCodeRecord[] = [];
      fs.writeFileSync(VIP_STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(VIP_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VipCodeRecord[]) : [];
  } catch {
    return [];
  }
}

function saveVipStore(records: VipCodeRecord[]): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(VIP_STORE_PATH, JSON.stringify(records, null, 2), 'utf8');
  } catch {
    // Ignore write failure in read-only fallback environments
  }
  void syncAllToBlob();
}
const vipCodesStore: VipCodeRecord[] = loadVipStore();

function loadPersistedAdminPinHash(): string | null {
  try {
    if (!fs.existsSync(ADMIN_PIN_PATH)) return null;
    const raw = fs.readFileSync(ADMIN_PIN_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { scryptHex?: string };
    if (typeof parsed?.scryptHex === 'string' && /^[0-9a-f]{64}$/i.test(parsed.scryptHex)) {
      return parsed.scryptHex;
    }
    return null;
  } catch {
    return null;
  }
}

function savePersistedAdminPinHash(newPin: string): void {
  const scryptHex = crypto.scryptSync(newPin.trim(), ADMIN_SCRYPT_SALT, 32).toString('hex');
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(
    ADMIN_PIN_PATH,
    JSON.stringify({ scryptHex, updatedAt: Date.now() }, null, 2),
    'utf8'
  );
}

function verifyAdminPin(inputPin: string): boolean {
  const trimmed = inputPin.trim();
  if (!trimmed) return false;

  const customHash = loadPersistedAdminPinHash();
  if (customHash) {
    const derived = crypto.scryptSync(trimmed, ADMIN_SCRYPT_SALT, 32);
    const expected = Buffer.from(customHash, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  }

  const envPin = process.env.VIP_ADMIN_PIN?.trim();
  if (envPin) {
    const a = Buffer.from(trimmed, 'utf8');
    const b = Buffer.from(envPin, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  const derived = crypto.scryptSync(trimmed, ADMIN_SCRYPT_SALT, 32);
  const expected = Buffer.from(DEFAULT_ADMIN_SCRYPT_HEX, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

interface SignedTokenPayload {
  role: 'admin' | 'vip';
  sub: string;
  deviceId?: string;
  exp: number;
}

function signToken(payload: SignedTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): SignedTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(body)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as SignedTokenPayload;
    if (!decoded || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return '';
  return auth.slice(7).trim();
}

interface OwnerLockRecord {
  ownerDeviceId: string | null;
  lockedAt: number | null;
}

interface SystemSettingsRecord {
  bojalMaxMinute: number;
  bojalHtMaxMinute: number;
}

interface SystemLogRecord {
  id: string;
  timestamp: number;
  level: 'INFO' | 'WARN' | 'ERROR';
  source: string;
  message: string;
}

function loadJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJsonFile(filePath: string, value: unknown): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
  } catch {
    // Ignore write failure in read-only fallback environments
  }
  void syncAllToBlob();
}


let ownerLockState: OwnerLockRecord = loadJsonFile<OwnerLockRecord>(OWNER_LOCK_PATH, {
  ownerDeviceId: null,
  lockedAt: null,
});

let systemSettingsState: SystemSettingsRecord = loadJsonFile<SystemSettingsRecord>(
  SYSTEM_SETTINGS_PATH,
  {
    bojalMaxMinute: 78,
    bojalHtMaxMinute: 35,
  }
);

let systemLogsStore: SystemLogRecord[] = loadJsonFile<SystemLogRecord[]>(SYSTEM_LOGS_PATH, []);

function appendSystemLog(
  level: SystemLogRecord['level'],
  source: string,
  message: string
): void {
  const entry: SystemLogRecord = {
    id: `log_${Date.now()}_${crypto.randomInt(1000, 9999)}`,
    timestamp: Date.now(),
    level,
    source,
    message,
  };
  systemLogsStore.unshift(entry);
  if (systemLogsStore.length > 120) {
    systemLogsStore = systemLogsStore.slice(0, 120);
  }
  saveJsonFile(SYSTEM_LOGS_PATH, systemLogsStore);
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'admin') {
    res.status(401).json({ error: 'Sesi Owner tidak valid atau telah berakhir.' });
    return;
  }
  const reqDeviceId =
    typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : '';
  if (ownerLockState.ownerDeviceId) {
    if (
      payload.deviceId !== ownerLockState.ownerDeviceId ||
      (reqDeviceId && reqDeviceId !== ownerLockState.ownerDeviceId)
    ) {
      appendSystemLog(
        'WARN',
        'OWNER_AUTH',
        `Permintaan admin ditolak dari perangkat ${reqDeviceId || payload.deviceId || 'unknown'}`
      );
      res.status(403).json({
        error: `Akses ditolak: Owner Command Center terkunci pada perangkat ${ownerLockState.ownerDeviceId}.`,
      });
      return;
    }
  }
  next();
}

function computeExpiration(
  durationType: VipDurationType,
  customDays?: number,
  customHours?: number,
  customExpiresAt?: number | string | null,
  fromMs = Date.now()
): number | null {
  if (durationType === '1D') return fromMs + 1 * 24 * 60 * 60 * 1000;
  if (durationType === '7D') return fromMs + 7 * 24 * 60 * 60 * 1000;
  if (durationType === '30D') return fromMs + 30 * 24 * 60 * 60 * 1000;
  if (durationType === 'PERMANEN') return null;

  if (typeof customExpiresAt === 'number' && customExpiresAt > Date.now()) {
    return customExpiresAt;
  }
  if (typeof customExpiresAt === 'string' && customExpiresAt.trim()) {
    const ts = new Date(customExpiresAt).getTime();
    if (!Number.isNaN(ts) && ts > Date.now()) return ts;
  }
  const days = Number(customDays) || 0;
  const hours = Number(customHours) || 0;
  const totalMs = (days * 24 + hours) * 60 * 60 * 1000;
  return totalMs > 0 ? fromMs + totalMs : fromMs + 24 * 60 * 60 * 1000;
}

function generateRandomVipCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += chars[crypto.randomInt(0, chars.length)];
    }
    return out;
  };
  return `VIP-${block(4)}-${block(4)}`;
}

// ============================================================================
// 2. KONFIGURASI LIGA & PEMETAAN NEGARA ESPN
// ============================================================================
interface EspnLeagueConfig {
  slug: string;
  espnLeagueId: string;
  leagueId: number;
  name: string;
  country: string;
  priority: number;
}

const ESPN_LEAGUES: EspnLeagueConfig[] = [
  // Top Eropa & Liga 1 Indonesia (Urutan atas Jadwal)
  { slug: 'uefa.champions', espnLeagueId: '2', leagueId: 2, name: 'UEFA Champions League', country: 'Europe', priority: 1 },
  { slug: 'uefa.europa', espnLeagueId: '2310', leagueId: 3, name: 'UEFA Europa League', country: 'Europe', priority: 2 },
  { slug: 'uefa.europa.conf', espnLeagueId: '20296', leagueId: 848, name: 'UEFA Conference League', country: 'Europe', priority: 3 },
  { slug: 'eng.1', espnLeagueId: '23', leagueId: 39, name: 'Premier League', country: 'England', priority: 4 },
  { slug: 'esp.1', espnLeagueId: '15', leagueId: 140, name: 'La Liga', country: 'Spain', priority: 5 },
  { slug: 'ita.1', espnLeagueId: '12', leagueId: 135, name: 'Serie A', country: 'Italy', priority: 6 },
  { slug: 'ger.1', espnLeagueId: '10', leagueId: 78, name: 'Bundesliga', country: 'Germany', priority: 7 },
  { slug: 'fra.1', espnLeagueId: '9', leagueId: 61, name: 'Ligue 1', country: 'France', priority: 8 },
  { slug: 'idn.1', espnLeagueId: '2408', leagueId: 274, name: 'Liga 1 Indonesia', country: 'Indonesia', priority: 9 },

  // Divisi 2 & Piala Domestik Eropa
  { slug: 'eng.2', espnLeagueId: '24', leagueId: 40, name: 'Championship', country: 'England', priority: 20 },
  { slug: 'eng.3', espnLeagueId: '25', leagueId: 41, name: 'League One', country: 'England', priority: 21 },
  { slug: 'eng.4', espnLeagueId: '26', leagueId: 42, name: 'League Two', country: 'England', priority: 22 },
  { slug: 'eng.fa', espnLeagueId: '40', leagueId: 45, name: 'FA Cup', country: 'England', priority: 23 },
  { slug: 'eng.league_cup', espnLeagueId: '3920', leagueId: 48, name: 'EFL Carabao Cup', country: 'England', priority: 24 },
  { slug: 'esp.2', espnLeagueId: '16', leagueId: 141, name: 'La Liga 2', country: 'Spain', priority: 25 },
  { slug: 'esp.copa_del_rey', espnLeagueId: '80', leagueId: 143, name: 'Copa del Rey', country: 'Spain', priority: 26 },
  { slug: 'ita.2', espnLeagueId: '13', leagueId: 136, name: 'Serie B', country: 'Italy', priority: 27 },
  { slug: 'ita.coppa_italia', espnLeagueId: '2192', leagueId: 137, name: 'Coppa Italia', country: 'Italy', priority: 28 },
  { slug: 'ger.2', espnLeagueId: '11', leagueId: 79, name: '2. Bundesliga', country: 'Germany', priority: 29 },
  { slug: 'ger.dfb_pokal', espnLeagueId: '2061', leagueId: 81, name: 'DFB-Pokal', country: 'Germany', priority: 30 },
  { slug: 'fra.2', espnLeagueId: '22', leagueId: 62, name: 'Ligue 2', country: 'France', priority: 31 },
  { slug: 'fra.coupe_de_france', espnLeagueId: '2200', leagueId: 66, name: 'Coupe de France', country: 'France', priority: 32 },

  // Liga Eropa & Dunia
  { slug: 'ned.1', espnLeagueId: '14', leagueId: 88, name: 'Eredivisie', country: 'Netherlands', priority: 40 },
  { slug: 'ned.2', espnLeagueId: '17', leagueId: 89, name: 'Eerste Divisie', country: 'Netherlands', priority: 41 },
  { slug: 'por.1', espnLeagueId: '18', leagueId: 94, name: 'Primeira Liga', country: 'Portugal', priority: 42 },
  { slug: 'bel.1', espnLeagueId: '6', leagueId: 144, name: 'Belgian Pro League', country: 'Belgium', priority: 43 },
  { slug: 'sco.1', espnLeagueId: '45', leagueId: 179, name: 'Scottish Premiership', country: 'Scotland', priority: 44 },
  { slug: 'tur.1', espnLeagueId: '19', leagueId: 203, name: 'Super Lig', country: 'Turkey', priority: 45 },
  { slug: 'gre.1', espnLeagueId: '89', leagueId: 197, name: 'Super League Greece', country: 'Greece', priority: 46 },
  { slug: 'sui.1', espnLeagueId: '95', leagueId: 207, name: 'Swiss Super League', country: 'Switzerland', priority: 47 },
  { slug: 'aut.1', espnLeagueId: '5', leagueId: 218, name: 'Austrian Bundesliga', country: 'Austria', priority: 48 },
  { slug: 'den.1', espnLeagueId: '90', leagueId: 119, name: 'Danish Superliga', country: 'Denmark', priority: 49 },
  { slug: 'nor.1', espnLeagueId: '93', leagueId: 103, name: 'Eliteserien', country: 'Norway', priority: 50 },
  { slug: 'swe.1', espnLeagueId: '94', leagueId: 113, name: 'Allsvenskan', country: 'Sweden', priority: 51 },
  { slug: 'pol.1', espnLeagueId: '96', leagueId: 106, name: 'Ekstraklasa', country: 'Poland', priority: 52 },
  { slug: 'rus.1', espnLeagueId: '106', leagueId: 235, name: 'Russian Premier League', country: 'Russia', priority: 53 },

  // Asia & Timur Tengah
  { slug: 'jpn.1', espnLeagueId: '1937', leagueId: 98, name: 'J1 League', country: 'Japan', priority: 60 },
  { slug: 'kor.1', espnLeagueId: '1938', leagueId: 292, name: 'K League 1', country: 'South Korea', priority: 61 },
  { slug: 'sau.1', espnLeagueId: '2488', leagueId: 307, name: 'Saudi Pro League', country: 'Saudi Arabia', priority: 62 },
  { slug: 'aus.1', espnLeagueId: '1308', leagueId: 188, name: 'A-League', country: 'Australia', priority: 63 },
  { slug: 'chn.1', espnLeagueId: '2342', leagueId: 169, name: 'Chinese Super League', country: 'China', priority: 64 },
  { slug: 'tha.1', espnLeagueId: '2415', leagueId: 296, name: 'Thai League 1', country: 'Thailand', priority: 65 },
  { slug: 'mys.1', espnLeagueId: '2410', leagueId: 278, name: 'Malaysia Super League', country: 'Malaysia', priority: 66 },
  { slug: 'afc.champions', espnLeagueId: '2233', leagueId: 17, name: 'AFC Champions League', country: 'Asia', priority: 67 },

  // Amerika & Afrika
  { slug: 'bra.1', espnLeagueId: '85', leagueId: 71, name: 'Brasileirao Serie A', country: 'Brazil', priority: 70 },
  { slug: 'arg.1', espnLeagueId: '1', leagueId: 128, name: 'Liga Profesional', country: 'Argentina', priority: 71 },
  { slug: 'usa.1', espnLeagueId: '19', leagueId: 253, name: 'MLS', country: 'USA', priority: 72 },
  { slug: 'mex.1', espnLeagueId: '22', leagueId: 262, name: 'Liga MX', country: 'Mexico', priority: 73 },
  { slug: 'conmebol.libertadores', espnLeagueId: '13', leagueId: 13, name: 'Copa Libertadores', country: 'South America', priority: 74 },
  { slug: 'conmebol.sudamericana', espnLeagueId: '493', leagueId: 11, name: 'Copa Sudamericana', country: 'South America', priority: 75 },
  { slug: 'rsa.1', espnLeagueId: '1924', leagueId: 288, name: 'South African Premiership', country: 'South Africa', priority: 76 },
  { slug: 'fifa.friendly', espnLeagueId: '53', leagueId: 10, name: 'International Friendlies', country: 'World', priority: 80 },
  { slug: 'uefa.nations', espnLeagueId: '2395', leagueId: 5, name: 'UEFA Nations League', country: 'Europe', priority: 81 },
];

const SLUG_PREFIX_COUNTRY: Record<string, string> = {
  eng: 'England',
  esp: 'Spain',
  ita: 'Italy',
  ger: 'Germany',
  fra: 'France',
  ned: 'Netherlands',
  por: 'Portugal',
  bel: 'Belgium',
  sco: 'Scotland',
  tur: 'Turkey',
  gre: 'Greece',
  sui: 'Switzerland',
  aut: 'Austria',
  den: 'Denmark',
  nor: 'Norway',
  swe: 'Sweden',
  pol: 'Poland',
  rus: 'Russia',
  rou: 'Romania',
  cze: 'Czech Republic',
  idn: 'Indonesia',
  jpn: 'Japan',
  kor: 'South Korea',
  sau: 'Saudi Arabia',
  aus: 'Australia',
  chn: 'China',
  ind: 'India',
  tha: 'Thailand',
  mys: 'Malaysia',
  bra: 'Brazil',
  arg: 'Argentina',
  usa: 'USA',
  mex: 'Mexico',
  col: 'Colombia',
  chi: 'Chile',
  rsa: 'South Africa',
  uefa: 'Europe',
  afc: 'Asia',
  caf: 'Africa',
  conmebol: 'South America',
  concacaf: 'North America',
  fifa: 'World',
};

const LEAGUE_COUNTRY_KEYWORDS: Record<string, string> = {
  'premier league': 'England',
  'championship': 'England',
  'carabao cup': 'England',
  'efl': 'England',
  'fa cup': 'England',
  'la liga': 'Spain',
  'copa del rey': 'Spain',
  'segunda': 'Spain',
  'serie a': 'Italy',
  'serie b': 'Italy',
  'coppa italia': 'Italy',
  'bundesliga': 'Germany',
  'dfb-pokal': 'Germany',
  'ligue 1': 'France',
  'ligue 2': 'France',
  'coupe de france': 'France',
  'eredivisie': 'Netherlands',
  'eerste divisie': 'Netherlands',
  'primeira liga': 'Portugal',
  'taca de portugal': 'Portugal',
  'liga 1': 'Indonesia',
  'j1 league': 'Japan',
  'k league': 'South Korea',
  'saudi': 'Saudi Arabia',
  'super lig': 'Turkey',
  'scottish': 'Scotland',
  'brasileirao': 'Brazil',
  'liga profesional': 'Argentina',
  'liga mx': 'Mexico',
  'mls': 'USA',
  'champions league': 'Europe',
  'europa league': 'Europe',
  'conference league': 'Europe',
  'nations league': 'Europe',
  'libertadores': 'South America',
  'sudamericana': 'South America',
};

function inferCountryFromLeague(slug: string, name: string): string {
  const prefix = slug.split('.')[0]?.toLowerCase() ?? '';
  if (prefix && SLUG_PREFIX_COUNTRY[prefix]) {
    return SLUG_PREFIX_COUNTRY[prefix];
  }
  const lower = name.toLowerCase();
  for (const [kw, c] of Object.entries(LEAGUE_COUNTRY_KEYWORDS)) {
    if (lower.includes(kw)) return c;
  }
  return 'World';
}

const RESOLVED_UID_LEAGUE_CACHE = new Map<string, EspnLeagueConfig>();
for (const cfg of ESPN_LEAGUES) {
  RESOLVED_UID_LEAGUE_CACHE.set(cfg.espnLeagueId, cfg);
}

// ============================================================================
// 3. HELPERS ESPN, 5-LAPIS DATA, WAKTU WIB & CACHE SERVER
// ============================================================================
const SCHEDULE_CACHE = new Map<string, { expiresAt: number; data: unknown[] }>();
const LIVE_CACHE = new Map<string, { expiresAt: number; data: unknown[] }>();
const SUMMARY_CACHE = new Map<string, { expiresAt: number; data: unknown }>();
const SCOREBOARD_DAY_CACHE = new Map<string, { expiresAt: number; events: EspnEventRaw[] }>();
const STANDINGS_CACHE = new Map<string, { expiresAt: number; rows: StandingRowServer[] }>();
const APIF_DATE_CACHE = new Map<string, { expiresAt: number; fixtures: ApifFixtureRaw[] }>();
const APIF_DATE_WIB_CACHE = new Map<string, { expiresAt: number; fixtures: ApifFixtureRaw[] }>();
const APIF_COACH_CACHE = new Map<string, { expiresAt: number; coachName: string | null }>();
const APIF_H2H_CACHE = new Map<string, { expiresAt: number; items: ApifFixtureRaw[] }>();
const APIF_DETAIL_CACHE = new Map<string, { expiresAt: number; data: unknown }>();
const SDB_TEAM_CACHE = new Map<string, { expiresAt: number; data: SdbEnrichment | null }>();
const SDB_DAY_CACHE = new Map<string, { expiresAt: number; events: SdbDayEventRaw[] }>();
const OPENFOOTBALL_CACHE = new Map<string, { expiresAt: number; matches: OpenFootballMatchRaw[] }>();
const OPENLIGA_MATCH_CACHE = new Map<string, { expiresAt: number; matches: OpenLigaMatchRaw[] }>();
const OPENLIGA_TABLE_CACHE = new Map<string, { expiresAt: number; rows: StandingRowServer[] }>();

interface StandingRowServer {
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

interface DataLayerHealthState {
  id: 'api_football' | 'espn' | 'thesportsdb' | 'openfootball' | 'openligadb';
  name: string;
  status: 'OK' | 'DEGRADED' | 'ERROR';
  latencyMs: number | null;
  detail: string;
  checkedAt: number;
}

const DATA_LAYER_HEALTH = new Map<DataLayerHealthState['id'], DataLayerHealthState>([
  [
    'api_football',
    {
      id: 'api_football',
      name: 'Lapis 1 · API-Football (8-Key Pool)',
      status: 'OK',
      latencyMs: null,
      detail: 'Siap melakukan rotasi otomatis',
      checkedAt: Date.now(),
    },
  ],
  [
    'espn',
    {
      id: 'espn',
      name: 'Lapis 2 · ESPN Public Scoreboard',
      status: 'OK',
      latencyMs: null,
      detail: 'Feed global & summary aktif',
      checkedAt: Date.now(),
    },
  ],
  [
    'thesportsdb',
    {
      id: 'thesportsdb',
      name: 'Lapis 3 · TheSportsDB',
      status: 'OK',
      latencyMs: null,
      detail: 'Jadwal harian, foto pemain & riwayat aktif',
      checkedAt: Date.now(),
    },
  ],
  [
    'openfootball',
    {
      id: 'openfootball',
      name: 'Lapis 4 · OpenFootball JSON CDN',
      status: 'OK',
      latencyMs: null,
      detail: 'Cadangan bebas limit klasemen, 5 laga & H2H',
      checkedAt: Date.now(),
    },
  ],
  [
    'openligadb',
    {
      id: 'openligadb',
      name: 'Lapis 5 · OpenLigaDB Public',
      status: 'OK',
      latencyMs: null,
      detail: 'Jadwal & klasemen Bundesliga/DFB bebas limit',
      checkedAt: Date.now(),
    },
  ],
]);

// ============================================================================
// 2B. ROTASI 8+ API-FOOTBALL KEYS (800+ REQ/HARI, RESET 07:00 WIB / 00:00 UTC)
// ============================================================================
const DEFAULT_APIF_POOL_KEYS = [
  'a76d0db02b2513c1f04b91a8c9ef900f',
];

function resolveApiFootballKeys(): string[] {
  const persisted = loadJsonFile<{ keys?: string[] }>(APIF_KEYS_PATH, {});
  if (Array.isArray(persisted.keys) && persisted.keys.length > 0) {
    return Array.from(new Set(persisted.keys.map((s) => String(s).trim()).filter(Boolean)));
  }
  const fromEnv = process.env.API_FOOTBALL_KEYS
    ? process.env.API_FOOTBALL_KEYS.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const merged = Array.from(new Set([...fromEnv, ...DEFAULT_APIF_POOL_KEYS]));
  saveJsonFile(APIF_KEYS_PATH, { keys: merged, updatedAt: Date.now() });
  return merged;
}

interface ApifKeySlot {
  key: string;
  used: number;
  exhausted: boolean;
  lastError: string | null;
}

interface ApifFixtureRaw {
  fixture?: {
    id?: number;
    date?: string;
    timestamp?: number;
    status?: { short?: string; elapsed?: number | null; long?: string };
  };
  league?: {
    id?: number;
    name?: string;
    country?: string;
    logo?: string;
    season?: number;
  };
  teams?: {
    home?: { id?: number; name?: string; logo?: string; winner?: boolean | null };
    away?: { id?: number; name?: string; logo?: string; winner?: boolean | null };
  };
  goals?: {
    home?: number | null;
    away?: number | null;
  };
}

interface SdbDayEventRaw {
  idEvent?: string;
  strEvent?: string;
  strLeague?: string;
  idLeague?: string;
  strCountry?: string;
  dateEvent?: string;
  strTime?: string;
  strTimestamp?: string;
  strHomeTeam?: string;
  strAwayTeam?: string;
  idHomeTeam?: string;
  idAwayTeam?: string;
  strHomeTeamBadge?: string;
  strAwayTeamBadge?: string;
  intHomeScore?: string | null;
  intAwayScore?: string | null;
  strStatus?: string | null;
}

interface OpenFootballMatchRaw {
  round?: string;
  date?: string;
  time?: string;
  team1?: string;
  team2?: string;
  score?: {
    ht?: [number, number];
    ft?: [number, number];
  };
  leagueName?: string;
}

interface OpenLigaMatchRaw {
  matchID?: number;
  matchDateTimeUTC?: string;
  matchIsFinished?: boolean;
  leagueName?: string;
  leagueShortcut?: string;
  team1?: { teamId?: number; teamName?: string; shortName?: string; teamIconUrl?: string };
  team2?: { teamId?: number; teamName?: string; shortName?: string; teamIconUrl?: string };
  matchResults?: { resultTypeID?: number; pointsTeam1?: number; pointsTeam2?: number }[];
  goals?: {
    goalID?: number;
    matchMinute?: number;
    goalGetterName?: string;
    scoreTeam1?: number;
    scoreTeam2?: number;
    isOwnGoal?: boolean;
    isPenalty?: boolean;
  }[];
}

interface SdbEnrichment {
  manager: string | null;
  playerPhotos: Map<string, string>;
  lastMatches: {
    id: string;
    dateIso: string;
    homeName: string;
    awayName: string;
    homeLogo: string | null;
    awayLogo: string | null;
    homeGoals: number;
    awayGoals: number;
    leagueName: string;
  }[];
}

function getQuotaDayUtc(): string {
  // 07:00 WIB == 00:00 UTC
  return new Date().toISOString().slice(0, 10);
}

let apifQuotaState = {
  dayUtc: getQuotaDayUtc(),
  cursor: 0,
  slots: resolveApiFootballKeys().map<ApifKeySlot>((k) => ({
    key: k,
    used: 0,
    exhausted: false,
    lastError: null,
  })),
};

function ensureApifQuotaFreshDay(): void {
  const todayUtc = getQuotaDayUtc();
  if (apifQuotaState.dayUtc !== todayUtc) {
    apifQuotaState = {
      dayUtc: todayUtc,
      cursor: 0,
      slots: resolveApiFootballKeys().map((k) => ({
        key: k,
        used: 0,
        exhausted: false,
        lastError: null,
      })),
    };
  }
}

function getApiKeyPoolSnapshot() {
  ensureApifQuotaFreshDay();
  const totalLimit = apifQuotaState.slots.length * 100;
  const totalUsed = apifQuotaState.slots.reduce((s, k) => s + k.used, 0);
  return {
    dayUtc: apifQuotaState.dayUtc,
    nextResetWib: '07:00 WIB',
    activeKeysCount: apifQuotaState.slots.length,
    totalLimit,
    totalUsed,
    totalRemaining: Math.max(0, totalLimit - totalUsed),
    slots: apifQuotaState.slots.map((s, i) => ({
      index: i + 1,
      maskedKey: `${s.key.slice(0, 6)}...${s.key.slice(-4)}`,
      used: s.used,
      limit: 100,
      exhausted: s.exhausted || s.used >= 100,
      status: (s.exhausted || s.used >= 100
        ? 'LIMIT_EXHAUSTED'
        : s.lastError
          ? 'ERROR'
          : 'ACTIVE') as 'ACTIVE' | 'LIMIT_EXHAUSTED' | 'ERROR',
      lastError: s.lastError,
    })),
  };
}

async function fetchApiFootball<T>(endpointPath: string, timeoutMs = 5500): Promise<T | null> {
  ensureApifQuotaFreshDay();
  const totalKeys = apifQuotaState.slots.length;
  if (totalKeys === 0) return null;

  for (let attempt = 0; attempt < totalKeys; attempt++) {
    const idx = (apifQuotaState.cursor + attempt) % totalKeys;
    const slot = apifQuotaState.slots[idx];
    if (slot.exhausted || slot.used >= 100) continue;

    const startedAt = Date.now();
    try {
      const res = await fetch(`${API_FOOTBALL_BASE}${endpointPath}`, {
        method: 'GET',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'x-apisports-key': slot.key,
        },
      });

      if (res.status === 429) {
        slot.exhausted = true;
        slot.used = Math.max(slot.used, 100);
        slot.lastError = 'Limit Harian (HTTP 429)';
        apifQuotaState.cursor = (idx + 1) % totalKeys;
        appendSystemLog('WARN', 'API-FOOTBALL', `Key #${idx + 1} mencapai batas 429, rotasi otomatis`);
        continue;
      }

      if (!res.ok) {
        slot.lastError = `HTTP ${res.status}`;
        apifQuotaState.cursor = (idx + 1) % totalKeys;
        continue;
      }

      const json = (await res.json()) as {
        errors?: Record<string, string> | string[];
        response?: T;
      };

      const errObj = json?.errors;
      const errText = Array.isArray(errObj)
        ? errObj.join(' ')
        : errObj && typeof errObj === 'object'
          ? Object.values(errObj).join(' ')
          : '';

      if (errText) {
        const lowerErr = errText.toLowerCase();
        if (
          lowerErr.includes('limit') ||
          lowerErr.includes('request') ||
          lowerErr.includes('suspend') ||
          lowerErr.includes('access') ||
          lowerErr.includes('token') ||
          lowerErr.includes('missing')
        ) {
          slot.exhausted = true;
          slot.used = Math.max(slot.used, 100);
          slot.lastError = errText.slice(0, 80);
          apifQuotaState.cursor = (idx + 1) % totalKeys;
          appendSystemLog('WARN', 'API-FOOTBALL', `Key #${idx + 1} limit/suspended: ${slot.lastError}`);
          continue;
        }
        return null;
      }

      slot.used += 1;
      slot.lastError = null;
      apifQuotaState.cursor = idx;
      DATA_LAYER_HEALTH.set('api_football', {
        id: 'api_football',
        name: 'Lapis 1 · API-Football (8-Key Pool)',
        status: 'OK',
        latencyMs: Date.now() - startedAt,
        detail: `Key #${idx + 1} aktif (${slot.used}/100)`,
        checkedAt: Date.now(),
      });
      return (json?.response ?? null) as T | null;
    } catch (err) {
      slot.lastError = err instanceof Error ? err.message.slice(0, 60) : 'Timeout';
      apifQuotaState.cursor = (idx + 1) % totalKeys;
    }
  }

  DATA_LAYER_HEALTH.set('api_football', {
    id: 'api_football',
    name: 'Lapis 1 · API-Football (8-Key Pool)',
    status: 'DEGRADED',
    latencyMs: null,
    detail: 'Seluruh key mencapai limit atau timeout; fallback ke Lapis 2–5 aktif',
    checkedAt: Date.now(),
  });
  return null;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6000): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'VIP-GHRESYA/2.0',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchSportsDbTeamEnrichment(teamName: string): Promise<SdbEnrichment | null> {
  const key = normalizeTeamName(teamName);
  if (!key) return null;
  const cached = SDB_TEAM_CACHE.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const [searchRes, searchPlayersByTeamRes] = await Promise.all([
      fetchJsonWithTimeout<{
        teams?: {
          idTeam?: string;
          strTeam?: string;
          strSport?: string;
          strManager?: string;
        }[];
      }>(`${SPORTSDB_BASE}/searchteams.php?t=${encodeURIComponent(teamName)}`, 4500),
      fetchJsonWithTimeout<{
        player?: {
          strPlayer?: string;
          strCutout?: string;
          strThumb?: string;
          strSport?: string;
        }[];
      }>(`${SPORTSDB_BASE}/searchplayers.php?t=${encodeURIComponent(teamName)}`, 4500),
    ]);

    const soccerTeam =
      searchRes?.teams?.find(
        (t) =>
          (t.strSport ?? '').toLowerCase() === 'soccer' &&
          namesLikelyMatch(t.strTeam ?? '', teamName)
      ) ??
      searchRes?.teams?.find((t) => (t.strSport ?? '').toLowerCase() === 'soccer') ??
      null;

    const playerPhotos = new Map<string, string>();
    const addPlayerPhoto = (nameRaw?: string, cutout?: string, thumb?: string) => {
      const pName = (nameRaw ?? '').trim().toLowerCase();
      const photo = cutout || thumb || '';
      if (!pName || !photo) return;
      playerPhotos.set(pName, photo);
      const norm = normalizeTeamName(pName);
      if (norm && !playerPhotos.has(norm)) playerPhotos.set(norm, photo);
      const parts = pName.split(/\s+/);
      const last = parts[parts.length - 1];
      if (last && last.length >= 4 && !playerPhotos.has(last)) {
        playerPhotos.set(last, photo);
      }
    };

    for (const p of searchPlayersByTeamRes?.player ?? []) {
      if (!p.strSport || p.strSport.toLowerCase() === 'soccer') {
        addPlayerPhoto(p.strPlayer, p.strCutout, p.strThumb);
      }
    }

    let lastMatches: SdbEnrichment['lastMatches'] = [];
    if (soccerTeam?.idTeam) {
      const [playersRes, lastRes] = await Promise.all([
        fetchJsonWithTimeout<{
          player?: {
            strPlayer?: string;
            strCutout?: string;
            strThumb?: string;
            strPosition?: string;
          }[];
        }>(`${SPORTSDB_BASE}/lookup_all_players.php?id=${soccerTeam.idTeam}`, 4500),
        fetchJsonWithTimeout<{
          results?: {
            idEvent?: string;
            dateEvent?: string;
            strTimestamp?: string;
            strHomeTeam?: string;
            strAwayTeam?: string;
            strHomeTeamBadge?: string;
            strAwayTeamBadge?: string;
            intHomeScore?: string | null;
            intAwayScore?: string | null;
            strLeague?: string;
          }[];
        }>(`${SPORTSDB_BASE}/eventslast.php?id=${soccerTeam.idTeam}`, 4500),
      ]);

      for (const p of playersRes?.player ?? []) {
        addPlayerPhoto(p.strPlayer, p.strCutout, p.strThumb);
      }

      lastMatches = (lastRes?.results ?? [])
        .map((ev) => {
          const hg =
            ev.intHomeScore !== null && ev.intHomeScore !== undefined && ev.intHomeScore !== ''
              ? Number(ev.intHomeScore)
              : NaN;
          const ag =
            ev.intAwayScore !== null && ev.intAwayScore !== undefined && ev.intAwayScore !== ''
              ? Number(ev.intAwayScore)
              : NaN;
          if (Number.isNaN(hg) || Number.isNaN(ag)) return null;
          const iso = ev.strTimestamp || (ev.dateEvent ? `${ev.dateEvent}T15:00:00Z` : '');
          if (!iso) return null;
          return {
            id: `sdb_${ev.idEvent ?? iso}`,
            dateIso: iso,
            homeName: ev.strHomeTeam ?? 'Home',
            awayName: ev.strAwayTeam ?? 'Away',
            homeLogo: ev.strHomeTeamBadge || null,
            awayLogo: ev.strAwayTeamBadge || null,
            homeGoals: hg,
            awayGoals: ag,
            leagueName: ev.strLeague || 'Kompetisi',
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    }

    const managerRaw = (soccerTeam?.strManager ?? '').trim();
    const out: SdbEnrichment = {
      manager: managerRaw && managerRaw.toLowerCase() !== 'none' ? managerRaw : null,
      playerPhotos,
      lastMatches,
    };

    SDB_TEAM_CACHE.set(key, { expiresAt: Date.now() + 12 * 60 * 60 * 1000, data: out });
    return out;
  } catch {
    return null;
  }
}

async function fetchTheSportsDbDailyEvents(ymd: string): Promise<SdbDayEventRaw[]> {
  const cached = SDB_DAY_CACHE.get(ymd);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.events;
  }
  const json = await fetchJsonWithTimeout<{ events?: SdbDayEventRaw[] }>(
    `${SPORTSDB_BASE}/eventsday.php?d=${ymd}&s=Soccer`,
    5000
  );
  const events = json?.events ?? [];
  SDB_DAY_CACHE.set(ymd, {
    expiresAt: Date.now() + 20 * 60 * 1000,
    events,
  });
  return events;
}

// ============================================================================
// LAPIS 4: OPENFOOTBALL PUBLIC JSON (BEBAS LIMIT)
// ============================================================================
const OPENFOOTBALL_SEASONS = ['2026-27', '2025-26', '2024-25'];
const OPENFOOTBALL_LEAGUE_MAP: Record<string, { ofSlug: string; label: string }> = {
  'eng.1': { ofSlug: 'en.1', label: 'Premier League' },
  'eng.2': { ofSlug: 'en.2', label: 'Championship' },
  'esp.1': { ofSlug: 'es.1', label: 'La Liga' },
  'ita.1': { ofSlug: 'it.1', label: 'Serie A' },
  'ger.1': { ofSlug: 'de.1', label: 'Bundesliga' },
  'fra.1': { ofSlug: 'fr.1', label: 'Ligue 1' },
  'uefa.champions': { ofSlug: 'cl', label: 'UEFA Champions League' },
  'ned.1': { ofSlug: 'nl.1', label: 'Eredivisie' },
  'por.1': { ofSlug: 'pt.1', label: 'Primeira Liga' },
  'aut.1': { ofSlug: 'at.1', label: 'Austrian Bundesliga' },
};

function resolveOpenFootballSlug(espnSlug: string): string | null {
  const mapped = OPENFOOTBALL_LEAGUE_MAP[espnSlug];
  if (mapped) return mapped.ofSlug;
  return null;
}

async function fetchOpenFootballSeasonMatches(
  season: string,
  ofSlug: string
): Promise<OpenFootballMatchRaw[]> {
  const cacheKey = `${season}_${ofSlug}`;
  const cached = OPENFOOTBALL_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.matches;
  }
  const json = await fetchJsonWithTimeout<{
    name?: string;
    matches?: OpenFootballMatchRaw[];
  }>(`${OPENFOOTBALL_CDN_BASE}/${season}/${ofSlug}.json`, 5500);
  const leagueLabel = json?.name || ofSlug.toUpperCase();
  const matches = (json?.matches ?? []).map((m) => ({ ...m, leagueName: leagueLabel }));
  OPENFOOTBALL_CACHE.set(cacheKey, {
    expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    matches,
  });
  return matches;
}

async function computeOpenFootballStandings(ofSlug: string): Promise<StandingRowServer[]> {
  const todayYmd = new Date().toISOString().slice(0, 10);
  for (const season of ['2026-27', '2025-26']) {
    const matches = await fetchOpenFootballSeasonMatches(season, ofSlug);
    const played = matches.filter(
      (m) =>
        m.team1 &&
        m.team2 &&
        m.date &&
        m.date <= todayYmd &&
        Array.isArray(m.score?.ft) &&
        m.score!.ft!.length === 2
    );
    if (played.length === 0) continue;

    const table = new Map<
      string,
      { teamName: string; played: number; win: number; draw: number; lose: number; gf: number; ga: number; points: number }
    >();
    const getRow = (name: string) => {
      let r = table.get(name);
      if (!r) {
        r = { teamName: name, played: 0, win: 0, draw: 0, lose: 0, gf: 0, ga: 0, points: 0 };
        table.set(name, r);
      }
      return r;
    };

    for (const m of played) {
      const [hg, ag] = m.score!.ft!;
      const h = getRow(m.team1!);
      const a = getRow(m.team2!);
      h.played += 1;
      a.played += 1;
      h.gf += hg;
      h.ga += ag;
      a.gf += ag;
      a.ga += hg;
      if (hg > ag) {
        h.win += 1;
        h.points += 3;
        a.lose += 1;
      } else if (ag > hg) {
        a.win += 1;
        a.points += 3;
        h.lose += 1;
      } else {
        h.draw += 1;
        a.draw += 1;
        h.points += 1;
        a.points += 1;
      }
    }

    return Array.from(table.values())
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.gf - b.ga - (a.gf - a.ga) ||
          b.gf - a.gf ||
          a.teamName.localeCompare(b.teamName)
      )
      .map((r, idx) => ({
        rank: idx + 1,
        teamId: normalizeTeamName(r.teamName) || String(idx + 1),
        teamName: r.teamName,
        teamLogo: null,
        played: r.played,
        win: r.win,
        draw: r.draw,
        lose: r.lose,
        gf: r.gf,
        ga: r.ga,
        points: r.points,
      }));
  }
  return [];
}

// ============================================================================
// LAPIS 5: OPENLIGADB PUBLIC API (BUNDESLIGA / DFB BEBAS LIMIT)
// ============================================================================
const OPENLIGA_SHORTCUTS: Record<string, { shortcut: string; name: string; priority: number }> = {
  'ger.1': { shortcut: 'bl1', name: 'Bundesliga', priority: 7 },
  'ger.2': { shortcut: 'bl2', name: '2. Bundesliga', priority: 29 },
  'ger.dfb_pokal': { shortcut: 'dfb', name: 'DFB-Pokal', priority: 30 },
};

async function fetchOpenLigaMatches(shortcut: string): Promise<OpenLigaMatchRaw[]> {
  const cached = OPENLIGA_MATCH_CACHE.get(shortcut);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.matches;
  }
  const list = await fetchJsonWithTimeout<OpenLigaMatchRaw[]>(
    `${OPENLIGADB_BASE}/getmatchdata/${shortcut}`,
    4500
  );
  const matches = Array.isArray(list) ? list : [];
  OPENLIGA_MATCH_CACHE.set(shortcut, {
    expiresAt: Date.now() + 5 * 60 * 1000,
    matches,
  });
  return matches;
}

async function fetchOpenLigaStandings(shortcut: string): Promise<StandingRowServer[]> {
  const cached = OPENLIGA_TABLE_CACHE.get(shortcut);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.rows;
  }

  for (const year of ['2026', '2025']) {
    const raw = await fetchJsonWithTimeout<
      {
        teamInfoId?: number;
        teamName?: string;
        shortName?: string;
        teamIconUrl?: string;
        points?: number;
        opponentGoals?: number;
        goals?: number;
        matches?: number;
        won?: number;
        lost?: number;
        draw?: number;
      }[]
    >(`${OPENLIGADB_BASE}/getbltable/${shortcut}/${year}`, 4500);

    if (Array.isArray(raw) && raw.length > 0) {
      const rows = raw.map((r, i) => ({
        rank: i + 1,
        teamId: String(r.teamInfoId ?? i + 1),
        teamName: r.teamName || r.shortName || `Klub ${i + 1}`,
        teamLogo: r.teamIconUrl || null,
        played: r.matches ?? 0,
        win: r.won ?? 0,
        draw: r.draw ?? 0,
        lose: r.lost ?? 0,
        gf: r.goals ?? 0,
        ga: r.opponentGoals ?? 0,
        points: r.points ?? 0,
      }));
      OPENLIGA_TABLE_CACHE.set(shortcut, {
        expiresAt: Date.now() + 30 * 60 * 1000,
        rows,
      });
      return rows;
    }
  }
  return [];
}

async function mapInBatches<T, R>(
  items: T[],
  batchSize: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    const res = await Promise.all(slice.map(fn));
    out.push(...res);
  }
  return out;
}

function stableNumericId(raw: string | number | undefined, seed = 10000): number {
  const str = String(raw ?? '');
  const n = Number(str);
  if (!Number.isNaN(n) && n > 0) return n;
  let hash = seed;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) % 90000000;
  }
  return Math.max(1000, hash);
}

function normalizeTeamName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|as|afc|ss|us|cd|ud|rc|rcd|vfl|vfb|tsv|fsv|bsc|fk|sk|bk|utd|united)\b/g, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function namesLikelyMatch(a: string, b: string): boolean {
  const na = normalizeTeamName(a);
  const nb = normalizeTeamName(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const wordsA = na.split(' ').filter((w) => w.length >= 3);
  const wordsB = nb.split(' ').filter((w) => w.length >= 3);
  return wordsA.some((w) => wordsB.includes(w));
}

function toWibDateString(isoDate: string): string {
  try {
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return '';
  }
}

function shiftDateYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

interface EspnCompetitorRaw {
  homeAway?: 'home' | 'away';
  score?: string | { value?: number; displayValue?: string };
  winner?: boolean;
  team?: {
    id?: string;
    displayName?: string;
    shortDisplayName?: string;
    logo?: string;
    logos?: { href?: string }[];
    color?: string;
    alternateColor?: string;
  };
  statistics?: { name?: string; displayValue?: string }[];
}

interface EspnEventRaw {
  id?: string;
  uid?: string;
  date?: string;
  name?: string;
  shortName?: string;
  season?: { slug?: string };
  status?: {
    clock?: number;
    displayClock?: string;
    period?: number;
    type?: {
      state?: string;
      name?: string;
      shortDetail?: string;
      description?: string;
      completed?: boolean;
    };
  };
  competitions?: {
    id?: string;
    date?: string;
    status?: EspnEventRaw['status'];
    competitors?: EspnCompetitorRaw[];
    details?: {
      clock?: { displayValue?: string };
      type?: { text?: string };
      team?: { id?: string };
      scoringPlay?: boolean;
      yellowCard?: boolean;
      redCard?: boolean;
      athletesInvolved?: { id?: string; displayName?: string }[];
    }[];
    odds?: {
      details?: string;
      overUnder?: number;
      provider?: { name?: string };
      homeTeamOdds?: { moneyLine?: number; spreadOdds?: number };
      awayTeamOdds?: { moneyLine?: number; spreadOdds?: number };
    }[];
  }[];
}

function parseEspnScore(score: EspnCompetitorRaw['score']): number | null {
  if (score === undefined || score === null) return null;
  if (typeof score === 'object') {
    if (typeof score.value === 'number') return score.value;
    if (score.displayValue !== undefined) {
      const n = Number(score.displayValue);
      return Number.isNaN(n) ? null : n;
    }
    return null;
  }
  const n = Number(score);
  return Number.isNaN(n) ? null : n;
}

function mapEspnStatus(statusObj: EspnEventRaw['status']) {
  const state = (statusObj?.type?.state ?? 'pre').toLowerCase();
  const name = (statusObj?.type?.name ?? '').toUpperCase();
  const shortDetail = (statusObj?.type?.shortDetail ?? '').toUpperCase();
  const desc = statusObj?.type?.description ?? 'Scheduled';
  const displayClock = statusObj?.displayClock ?? '';
  const period = statusObj?.period ?? 0;

  if (name.includes('POSTPONED') || shortDetail === 'PPD') {
    return { state: 'post', long: 'Ditunda', short: 'PST', elapsed: null as number | null };
  }
  if (name.includes('CANCELED') || name.includes('CANCELLED')) {
    return { state: 'post', long: 'Dibatalkan', short: 'CANC', elapsed: null as number | null };
  }
  if (
    state === 'post' ||
    statusObj?.type?.completed ||
    name.includes('FULL_TIME') ||
    name.includes('FINAL') ||
    shortDetail === 'FT' ||
    shortDetail === 'AET' ||
    shortDetail === 'PEN'
  ) {
    if (shortDetail.includes('PEN') || name.includes('SHOOTOUT')) {
      return { state: 'post', long: 'Selesai (Pen)', short: 'PEN', elapsed: 120 };
    }
    if (shortDetail.includes('AET')) {
      return { state: 'post', long: 'Selesai (ET)', short: 'AET', elapsed: 120 };
    }
    return { state: 'post', long: 'Selesai', short: 'FT', elapsed: 90 };
  }

  if (
    state === 'in' ||
    name.includes('IN_PROGRESS') ||
    name.includes('HALFTIME') ||
    shortDetail === 'HT'
  ) {
    if (shortDetail === 'HT' || name.includes('HALFTIME') || desc.toLowerCase().includes('halftime')) {
      return { state: 'in', long: 'Istirahat', short: 'HT', elapsed: 45 };
    }
    const clockMatch = displayClock.match(/\d+/);
    let elapsed = clockMatch
      ? Number(clockMatch[0])
      : Math.max(1, Math.round((statusObj?.clock ?? 60) / 60));
    if (!elapsed || Number.isNaN(elapsed)) elapsed = period >= 2 ? 46 : 1;

    if (period === 1) {
      return { state: 'in', long: 'Babak 1', short: '1H', elapsed: Math.min(45, Math.max(1, elapsed)) };
    }
    if (period === 2) {
      return { state: 'in', long: 'Babak 2', short: '2H', elapsed: Math.max(46, elapsed) };
    }
    if (period > 2) {
      return { state: 'in', long: 'Perpanjangan Waktu', short: 'ET', elapsed: Math.max(91, elapsed) };
    }
    return { state: 'in', long: desc, short: 'LIVE', elapsed };
  }

  return { state: 'pre', long: 'Belum Mulai', short: 'NS', elapsed: null as number | null };
}

function extractUidLeagueId(uid?: string): string | null {
  if (!uid) return null;
  const m = uid.match(/~l:(\d+)/);
  return m?.[1] ?? null;
}

async function resolveUnknownLeagueConfigs(events: EspnEventRaw[]): Promise<void> {
  const unknownMap = new Map<string, string>(); // espnLeagueId -> representative eventId
  for (const ev of events) {
    const lid = extractUidLeagueId(ev.uid);
    if (lid && !RESOLVED_UID_LEAGUE_CACHE.has(lid) && ev.id && !unknownMap.has(lid)) {
      unknownMap.set(lid, ev.id);
    }
  }
  if (unknownMap.size === 0) return;

  const entries = Array.from(unknownMap.entries()).slice(0, 12);
  await Promise.all(
    entries.map(async ([lid, sampleEventId]) => {
      const summary = await fetchJsonWithTimeout<{
        header?: {
          league?: {
            id?: string;
            name?: string;
            shortName?: string;
            slug?: string;
            midsizeName?: string;
          };
        };
      }>(`${ESPN_SOCCER_BASE}/all/summary?event=${sampleEventId}`, 4000);

      const lg = summary?.header?.league;
      const slug = lg?.slug || '';
      const name = lg?.name || lg?.shortName || `Liga ${lid}`;
      const country = inferCountryFromLeague(slug || lg?.midsizeName || '', name);
      RESOLVED_UID_LEAGUE_CACHE.set(lid, {
        slug: slug || 'all',
        espnLeagueId: lid,
        leagueId: stableNumericId(lid, 5000),
        name,
        country,
        priority: 100,
      });
    })
  );
}

function extractStatValue(
  stats: { name?: string; displayValue?: string }[] | undefined,
  statName: string
): number | null {
  if (!stats) return null;
  const found = stats.find((s) => s.name === statName);
  if (!found || found.displayValue === undefined) return null;
  const cleaned = String(found.displayValue).replace('%', '').trim();
  const n = Number(cleaned);
  return Number.isNaN(n) ? null : n;
}

function mapEventToMatch(ev: EspnEventRaw, fallbackLeague: EspnLeagueConfig) {
  const comp = ev.competitions?.[0];
  if (!comp || !comp.competitors || comp.competitors.length < 2) return null;

  const uidLeagueId = extractUidLeagueId(ev.uid);
  const resolvedLeague =
    (uidLeagueId && RESOLVED_UID_LEAGUE_CACHE.get(uidLeagueId)) || fallbackLeague;

  const homeComp = comp.competitors.find((c) => c.homeAway === 'home') ?? comp.competitors[0];
  const awayComp = comp.competitors.find((c) => c.homeAway === 'away') ?? comp.competitors[1];

  const statusObj = comp.status ?? ev.status;
  const status = mapEspnStatus(statusObj);

  const isoDate = comp.date ?? ev.date ?? new Date().toISOString();
  const timestamp = Math.floor(new Date(isoDate).getTime() / 1000);
  const wibDate = toWibDateString(isoDate);

  const isStarted = status.short !== 'NS' && status.short !== 'PST' && status.short !== 'CANC';
  const homeGoals = isStarted ? parseEspnScore(homeComp.score) : null;
  const awayGoals = isStarted ? parseEspnScore(awayComp.score) : null;

  const homeStats = homeComp.statistics;
  const awayStats = awayComp.statistics;
  const hasStats =
    isStarted && Boolean((homeStats && homeStats.length > 0) || (awayStats && awayStats.length > 0));

  const homeTeamEspnId = homeComp.team?.id ?? '';
  const awayTeamEspnId = awayComp.team?.id ?? '';
  const homeId = stableNumericId(homeTeamEspnId, 1001);
  const awayId = stableNumericId(awayTeamEspnId, 1002);

  const events = (comp.details ?? []).map((d) => {
    const minMatch = d.clock?.displayValue?.match(/\d+/);
    const minute = minMatch ? Number(minMatch[0]) : 1;
    const isHome = d.team?.id ? d.team.id === homeTeamEspnId : true;
    const type: 'goal' | 'yellow' | 'red' | 'other' = d.scoringPlay
      ? 'goal'
      : d.redCard
        ? 'red'
        : d.yellowCard
          ? 'yellow'
          : 'other';
    return {
      minute,
      side: (isHome ? 'home' : 'away') as 'home' | 'away',
      type,
      playerName: d.athletesInvolved?.[0]?.displayName ?? null,
      detail: d.type?.text ?? (type === 'goal' ? 'Gol' : type === 'red' ? 'Kartu Merah' : 'Kartu Kuning'),
    };
  });

  const liveStats = hasStats
    ? {
        possessionHome: extractStatValue(homeStats, 'possessionPct') ?? 50,
        possessionAway: extractStatValue(awayStats, 'possessionPct') ?? 50,
        shotsHome: extractStatValue(homeStats, 'totalShots') ?? 0,
        shotsAway: extractStatValue(awayStats, 'totalShots') ?? 0,
        sotHome: extractStatValue(homeStats, 'shotsOnTarget') ?? 0,
        sotAway: extractStatValue(awayStats, 'shotsOnTarget') ?? 0,
        cornersHome: extractStatValue(homeStats, 'wonCorners') ?? 0,
        cornersAway: extractStatValue(awayStats, 'wonCorners') ?? 0,
        foulsHome: extractStatValue(homeStats, 'foulsCommitted') ?? 0,
        foulsAway: extractStatValue(awayStats, 'foulsCommitted') ?? 0,
        yellowHome: extractStatValue(homeStats, 'yellowCards') ?? 0,
        yellowAway: extractStatValue(awayStats, 'yellowCards') ?? 0,
        redHome: extractStatValue(homeStats, 'redCards') ?? 0,
        redAway: extractStatValue(awayStats, 'redCards') ?? 0,
      }
    : null;

  const oddsRaw = comp.odds?.[0];

  return {
    id: String(ev.id ?? stableNumericId(ev.uid, 999)),
    espnEventId: String(ev.id ?? ''),
    dateIso: isoDate,
    wibDate,
    timestamp,
    status,
    league: {
      id: resolvedLeague.espnLeagueId,
      slug: resolvedLeague.slug,
      name: resolvedLeague.name,
      country: resolvedLeague.country,
      priority: resolvedLeague.priority,
      logo: `https://a.espncdn.com/i/leaguelogos/soccer/500/${resolvedLeague.leagueId}.png`,
    },
    home: {
      id: String(homeTeamEspnId || homeId),
      name: homeComp.team?.displayName ?? homeComp.team?.shortDisplayName ?? 'Home',
      shortName: homeComp.team?.shortDisplayName ?? homeComp.team?.displayName ?? 'HOME',
      logo: homeComp.team?.logo || homeComp.team?.logos?.[0]?.href || null,
      winner: homeComp.winner ?? null,
    },
    away: {
      id: String(awayTeamEspnId || awayId),
      name: awayComp.team?.displayName ?? awayComp.team?.shortDisplayName ?? 'Away',
      shortName: awayComp.team?.shortDisplayName ?? awayComp.team?.displayName ?? 'AWAY',
      logo: awayComp.team?.logo || awayComp.team?.logos?.[0]?.href || null,
      winner: awayComp.winner ?? null,
    },
    goals: {
      home: homeGoals,
      away: awayGoals,
    },
    events,
    liveStats,
    odds: oddsRaw
      ? {
          details: oddsRaw.details ?? null,
          overUnder: typeof oddsRaw.overUnder === 'number' ? oddsRaw.overUnder : null,
          provider: oddsRaw.provider?.name ?? null,
        }
      : null,
  };
}

function mapPosition(
  posText?: string | null,
  formationPlace?: string | number | null
): 'GK' | 'DF' | 'MF' | 'FW' {
  const p = (posText ?? '').toLowerCase().trim();
  if (
    /\bg\b/.test(p) ||
    p.includes('gk') ||
    p.includes('goal') ||
    p.includes('keeper')
  ) {
    return 'GK';
  }
  if (
    /\bd\b/.test(p) ||
    p.includes('def') ||
    p.includes('back') ||
    /\bcd\b|\bcd-|\bcb\b|\blb\b|\brb\b|\bwb\b|\blwb\b|\brwb\b|\bsw\b/.test(p)
  ) {
    return 'DF';
  }
  if (
    /\bf\b/.test(p) ||
    p.includes('forw') ||
    p.includes('striker') ||
    p.includes('wing') ||
    p.includes('attac') && !p.includes('mid') ||
    /\bfw\b|\bcf\b|\bst\b|\blw\b|\brw\b|\bss\b/.test(p)
  ) {
    return 'FW';
  }
  if (
    /\bm\b/.test(p) ||
    p.includes('mid') ||
    /\bam\b|\bam-|\bdm\b|\bcm\b|\blm\b|\brm\b|\bcdm\b|\bcam\b/.test(p)
  ) {
    return 'MF';
  }

  const fp = Number(formationPlace);
  if (fp === 1) return 'GK';
  if (fp >= 2 && fp <= 6) return 'DF';
  if (fp === 9 || fp === 11) return 'FW';
  return 'MF';
}

// ============================================================================
// 4. SERVER EXPRESS SETUP
// ============================================================================
async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.set('trust proxy', 1);
  app.use(express.json());

  // --------------------------------------------------------------------------
  // VIP ACCESS & DEVICE LOCK ENDPOINTS
  // --------------------------------------------------------------------------
  app.post('/api/vip/verify', (req, res) => {
    const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';

    if (!rawCode || !deviceId) {
      res.status(400).json({ error: 'Kode VIP dan Device ID wajib diisi.' });
      return;
    }

    const record = vipCodesStore.find((r) => r.code.toUpperCase() === rawCode);
    if (!record) {
      res.status(404).json({ error: 'Kode akses VIP tidak terdaftar.' });
      return;
    }
    if (record.frozen) {
      res.status(403).json({ error: 'Kode akses ini sedang dibekukan oleh Admin.' });
      return;
    }
    if (record.expiresAt !== null && Date.now() > record.expiresAt) {
      res.status(403).json({ error: 'Masa aktif kode VIP telah habis.' });
      return;
    }
    if (record.deviceId && record.deviceId !== deviceId) {
      res.status(403).json({
        error: `Kode sudah terkunci di perangkat lain (${record.deviceId}). Hubungi Admin untuk reset perangkat.`,
      });
      return;
    }

    const now = Date.now();
    if (!record.deviceId) {
      record.deviceId = deviceId;
      record.boundAt = now;
    }
    record.lastUsedAt = now;
    saveVipStore(vipCodesStore);

    const tokenExp = record.expiresAt ?? now + 30 * 24 * 60 * 60 * 1000;
    const token = signToken({
      role: 'vip',
      sub: record.code,
      deviceId,
      exp: tokenExp,
    });

    res.json({
      valid: true,
      token,
      access: {
        code: record.code,
        label: record.label,
        durationType: record.durationType,
        expiresAt: record.expiresAt,
        deviceId: record.deviceId,
      },
    });
  });

  app.get('/api/vip/session', (req, res) => {
    const token = extractBearerToken(req);
    const deviceId =
      typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
    const payload = verifyToken(token);
    if (!payload || payload.role !== 'vip') {
      res.status(401).json({ valid: false, error: 'Sesi tidak valid.' });
      return;
    }
    const record = vipCodesStore.find((r) => r.code === payload.sub);
    if (!record || record.frozen) {
      res.status(403).json({ valid: false, error: 'Akses dicabut atau dibekukan.' });
      return;
    }
    if (record.expiresAt !== null && Date.now() > record.expiresAt) {
      res.status(403).json({ valid: false, error: 'Masa aktif kode VIP habis.' });
      return;
    }
    if (record.deviceId && (deviceId || payload.deviceId) !== record.deviceId) {
      res.status(403).json({ valid: false, error: 'Perangkat tidak cocok.' });
      return;
    }
    res.json({
      valid: true,
      access: {
        code: record.code,
        label: record.label,
        durationType: record.durationType,
        expiresAt: record.expiresAt,
        deviceId: record.deviceId,
      },
    });
  });

  // --------------------------------------------------------------------------
  // SECRET OWNER COMMAND CENTER ENDPOINTS (SINGLE-DEVICE LOCKED)
  // --------------------------------------------------------------------------
  app.get('/api/system/config', (_req, res) => {
    res.json({
      bojalMaxMinute: systemSettingsState.bojalMaxMinute,
      bojalHtMaxMinute: systemSettingsState.bojalHtMaxMinute,
    });
  });

  app.post('/api/vip/admin/login', (req, res) => {
    const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
    const deviceId =
      typeof req.body?.deviceId === 'string'
        ? req.body.deviceId.trim()
        : typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id'].trim()
          : '';

    if (!verifyAdminPin(pin)) {
      appendSystemLog('WARN', 'OWNER_LOGIN', `Master PIN salah dari perangkat ${deviceId || 'unknown'}`);
      res.status(401).json({ error: 'Master PIN Admin salah.' });
      return;
    }

    if (!deviceId || deviceId.length < 6 || deviceId.length > 64) {
      res.status(400).json({ error: 'Device ID perangkat tidak valid.' });
      return;
    }

    if (!ownerLockState.ownerDeviceId) {
      ownerLockState = { ownerDeviceId: deviceId, lockedAt: Date.now() };
      saveJsonFile(OWNER_LOCK_PATH, ownerLockState);
      appendSystemLog('INFO', 'OWNER_LOCK', `Perangkat Owner dikunci otomatis ke ${deviceId}`);
    } else if (ownerLockState.ownerDeviceId !== deviceId) {
      appendSystemLog(
        'WARN',
        'OWNER_LOCK',
        `Akses Owner Command Center DITOLAK untuk perangkat lain: ${deviceId}`
      );
      res.status(403).json({
        error: `Akses ditolak! Owner Command Center dikunci khusus pada 1 perangkat pertama (${ownerLockState.ownerDeviceId}).`,
      });
      return;
    }

    const token = signToken({
      role: 'admin',
      sub: 'admin',
      deviceId,
      exp: Date.now() + 6 * 60 * 60 * 1000,
    });

    appendSystemLog('INFO', 'OWNER_LOGIN', `Owner masuk dari perangkat ${deviceId}`);
    res.json({
      ok: true,
      token,
      ownerLock: {
        locked: Boolean(ownerLockState.ownerDeviceId),
        ownerDeviceId: ownerLockState.ownerDeviceId,
        lockedAt: ownerLockState.lockedAt,
        currentDeviceId: deviceId,
        isCurrentDeviceOwner: ownerLockState.ownerDeviceId === deviceId,
      },
    });
  });

  app.get('/api/vip/admin/owner-lock', requireAdminAuth, (req, res) => {
    const currentDeviceId =
      typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : '';
    res.json({
      locked: Boolean(ownerLockState.ownerDeviceId),
      ownerDeviceId: ownerLockState.ownerDeviceId,
      lockedAt: ownerLockState.lockedAt,
      currentDeviceId,
      isCurrentDeviceOwner:
        !ownerLockState.ownerDeviceId || ownerLockState.ownerDeviceId === currentDeviceId,
    });
  });

  app.post('/api/vip/admin/reset-owner-device', requireAdminAuth, (_req, res) => {
    const oldDev = ownerLockState.ownerDeviceId;
    ownerLockState = { ownerDeviceId: null, lockedAt: null };
    saveJsonFile(OWNER_LOCK_PATH, ownerLockState);
    appendSystemLog('WARN', 'OWNER_LOCK', `Kunci perangkat Owner (${oldDev ?? '-'}) direset oleh Owner`);
    res.json({ ok: true });
  });

  app.post('/api/vip/admin/change-pin', requireAdminAuth, (req, res) => {
    const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin.trim() : '';
    const newPin = typeof req.body?.newPin === 'string' ? req.body.newPin.trim() : '';
    if (!verifyAdminPin(currentPin)) {
      res.status(401).json({ error: 'PIN Admin saat ini tidak cocok.' });
      return;
    }
    if (newPin.length < 4 || newPin.length > 32) {
      res.status(400).json({ error: 'PIN baru harus 4–32 karakter.' });
      return;
    }
    savePersistedAdminPinHash(newPin);
    appendSystemLog('INFO', 'SECURITY', 'Master PIN Admin diperbarui oleh Owner');
    res.json({ ok: true });
  });

  app.get('/api/vip/admin/codes', requireAdminAuth, (_req, res) => {
    const sorted = [...vipCodesStore].sort((a, b) => b.createdAt - a.createdAt);
    res.json({ codes: sorted });
  });

  app.post('/api/vip/admin/codes', requireAdminAuth, (req, res) => {
    const rawManualCode =
      typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const code = rawManualCode || generateRandomVipCode();
    const label = typeof req.body?.label === 'string' ? req.body.label.trim() : 'Member VIP';
    const durationType = (req.body?.durationType as VipDurationType) || '7D';

    if (vipCodesStore.some((c) => c.code.toUpperCase() === code)) {
      res.status(409).json({ error: `Kode "${code}" sudah ada.` });
      return;
    }

    const now = Date.now();
    const expiresAt = computeExpiration(
      durationType,
      req.body?.customDays,
      req.body?.customHours,
      req.body?.customExpiresAt,
      now
    );

    const record: VipCodeRecord = {
      code,
      label: label || 'Member VIP',
      durationType,
      createdAt: now,
      expiresAt,
      deviceId: null,
      boundAt: null,
      lastUsedAt: null,
      frozen: false,
    };

    vipCodesStore.push(record);
    saveVipStore(vipCodesStore);
    appendSystemLog('INFO', 'VIP_USER', `Kode baru dibuat: ${code} (${durationType}) untuk ${record.label}`);
    res.status(201).json({ record });
  });

  app.patch('/api/vip/admin/codes/:code', requireAdminAuth, (req, res) => {
    const targetCode = req.params.code.trim().toUpperCase();
    const record = vipCodesStore.find((c) => c.code.toUpperCase() === targetCode);
    if (!record) {
      res.status(404).json({ error: 'Kode tidak ditemukan.' });
      return;
    }

    if (typeof req.body?.frozen === 'boolean') {
      record.frozen = req.body.frozen;
    }
    if (req.body?.resetDevice === true) {
      record.deviceId = null;
      record.boundAt = null;
    }
    if (typeof req.body?.label === 'string') {
      record.label = req.body.label.trim() || record.label;
    }
    if (req.body?.extendDurationType) {
      const extType = req.body.extendDurationType as VipDurationType;
      if (extType === 'PERMANEN') {
        record.durationType = 'PERMANEN';
        record.expiresAt = null;
      } else {
        const base =
          record.expiresAt && record.expiresAt > Date.now() ? record.expiresAt : Date.now();
        record.durationType = extType;
        record.expiresAt = computeExpiration(
          extType,
          req.body?.customDays,
          req.body?.customHours,
          req.body?.customExpiresAt,
          base
        );
      }
    }

    saveVipStore(vipCodesStore);
    appendSystemLog('INFO', 'VIP_USER', `Update akses kode ${record.code}`);
    res.json({ record });
  });

  app.delete('/api/vip/admin/codes/:code', requireAdminAuth, (req, res) => {
    const targetCode = req.params.code.trim().toUpperCase();
    const idx = vipCodesStore.findIndex((c) => c.code.toUpperCase() === targetCode);
    if (idx === -1) {
      res.status(404).json({ error: 'Kode tidak ditemukan.' });
      return;
    }
    vipCodesStore.splice(idx, 1);
    saveVipStore(vipCodesStore);
    appendSystemLog('WARN', 'VIP_USER', `Kode VIP ${targetCode} dicabut & dihapus`);
    res.json({ ok: true });
  });

  // --- API-Football Key Pool Management ---
  app.get('/api/vip/admin/apif-keys', requireAdminAuth, (_req, res) => {
    res.json(getApiKeyPoolSnapshot());
  });

  app.post('/api/vip/admin/apif-keys', requireAdminAuth, (req, res) => {
    const rawKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    if (!/^[a-zA-Z0-9_-]{16,80}$/.test(rawKey)) {
      res.status(400).json({ error: 'Format API-Football Key tidak valid (16–80 karakter alfanumerik).' });
      return;
    }
    ensureApifQuotaFreshDay();
    if (apifQuotaState.slots.some((s) => s.key === rawKey)) {
      res.status(409).json({ error: 'API Key tersebut sudah terdaftar di pool.' });
      return;
    }
    apifQuotaState.slots.push({
      key: rawKey,
      used: 0,
      exhausted: false,
      lastError: null,
    });
    saveJsonFile(APIF_KEYS_PATH, {
      keys: apifQuotaState.slots.map((s) => s.key),
      updatedAt: Date.now(),
    });
    appendSystemLog('INFO', 'API_KEY_POOL', `API Key baru ditambahkan (${rawKey.slice(0, 6)}...${rawKey.slice(-4)})`);
    res.status(201).json(getApiKeyPoolSnapshot());
  });

  app.delete('/api/vip/admin/apif-keys/:index', requireAdminAuth, (req, res) => {
    const oneBased = Number(req.params.index);
    ensureApifQuotaFreshDay();
    if (!Number.isInteger(oneBased) || oneBased < 1 || oneBased > apifQuotaState.slots.length) {
      res.status(404).json({ error: 'Slot API Key tidak ditemukan.' });
      return;
    }
    if (apifQuotaState.slots.length <= 1) {
      res.status(400).json({ error: 'Minimal harus tersisa 1 API Key aktif di dalam pool.' });
      return;
    }
    const [removed] = apifQuotaState.slots.splice(oneBased - 1, 1);
    apifQuotaState.cursor = apifQuotaState.cursor % apifQuotaState.slots.length;
    saveJsonFile(APIF_KEYS_PATH, {
      keys: apifQuotaState.slots.map((s) => s.key),
      updatedAt: Date.now(),
    });
    appendSystemLog('WARN', 'API_KEY_POOL', `API Key #${oneBased} (${removed.key.slice(0, 6)}...${removed.key.slice(-4)}) dihapus`);
    res.json(getApiKeyPoolSnapshot());
  });

  app.post('/api/vip/admin/apif-keys/prune-blocked', requireAdminAuth, async (_req, res) => {
    ensureApifQuotaFreshDay();
    const kept: ApifKeySlot[] = [];
    const removedMasks: string[] = [];

    for (const slot of apifQuotaState.slots) {
      let isBlocked = false;
      try {
        const resp = await fetch(`${API_FOOTBALL_BASE}/status`, {
          method: 'GET',
          signal: AbortSignal.timeout(4500),
          headers: { 'x-apisports-key': slot.key },
        });
        const json = (await resp.json()) as {
          errors?: Record<string, string> | string[];
          response?: { requests?: { current?: number; limit_day?: number } };
        };
        const errText = Array.isArray(json?.errors)
          ? json.errors.join(' ')
          : json?.errors && typeof json.errors === 'object'
            ? Object.values(json.errors).join(' ')
            : '';
        const lower = errText.toLowerCase();
        if (
          lower.includes('suspend') ||
          lower.includes('access') ||
          lower.includes('token') ||
          lower.includes('missing')
        ) {
          isBlocked = true;
        } else if (typeof json?.response?.requests?.current === 'number') {
          slot.used = json.response.requests.current;
          slot.exhausted = slot.used >= (json.response.requests.limit_day ?? 100);
          slot.lastError = null;
        }
      } catch {
        // Keep if network timeout
      }

      if (isBlocked) {
        removedMasks.push(`${slot.key.slice(0, 6)}...${slot.key.slice(-4)}`);
      } else {
        kept.push(slot);
      }
    }

    if (kept.length === 0 && apifQuotaState.slots.length > 0) {
      res.status(400).json({
        error: 'Semua API key terblokir/suspended. Tambahkan minimal 1 key aktif baru terlebih dahulu.',
      });
      return;
    }

    if (removedMasks.length > 0) {
      apifQuotaState.slots = kept;
      apifQuotaState.cursor = 0;
      saveJsonFile(APIF_KEYS_PATH, {
        keys: apifQuotaState.slots.map((s) => s.key),
        updatedAt: Date.now(),
      });
      appendSystemLog(
        'WARN',
        'API_KEY_POOL',
        `${removedMasks.length} API Key terblokir dihapus (${removedMasks.join(', ')})`
      );
    }

    res.json({
      removedCount: removedMasks.length,
      pool: getApiKeyPoolSnapshot(),
    });
  });

  // --- 5-Layer Health & Cache Monitor ---
  function getCacheStatsSnapshot() {
    return {
      scheduleEntries: SCHEDULE_CACHE.size,
      liveEntries: LIVE_CACHE.size,
      summaryEntries: SUMMARY_CACHE.size,
      standingsEntries: STANDINGS_CACHE.size + OPENLIGA_TABLE_CACHE.size,
      openFootballEntries: OPENFOOTBALL_CACHE.size,
    };
  }

  app.get('/api/vip/admin/health', requireAdminAuth, (_req, res) => {
    res.json({
      layers: Array.from(DATA_LAYER_HEALTH.values()),
      cache: getCacheStatsSnapshot(),
    });
  });

  app.post('/api/vip/admin/health/test', requireAdminAuth, async (_req, res) => {
    const todayYmd = new Date().toISOString().slice(0, 10);
    const activeSlot = apifQuotaState.slots.find((s) => !s.exhausted && s.used < 100) ?? apifQuotaState.slots[0];

    const probeUrl = async (
      id: DataLayerHealthState['id'],
      name: string,
      url: string,
      headers: Record<string, string> = {}
    ): Promise<DataLayerHealthState> => {
      const t0 = Date.now();
      try {
        const resp = await fetch(url, {
          method: 'GET',
          signal: AbortSignal.timeout(5500),
          headers: { 'User-Agent': 'VIP-GHRESYA/2.0', ...headers },
        });
        const lat = Date.now() - t0;
        if (!resp.ok) {
          return {
            id,
            name,
            status: 'ERROR',
            latencyMs: lat,
            detail: `HTTP ${resp.status}`,
            checkedAt: Date.now(),
          };
        }
        return {
          id,
          name,
          status: 'OK',
          latencyMs: lat,
          detail: `Terhubung (${lat} ms)`,
          checkedAt: Date.now(),
        };
      } catch (e) {
        return {
          id,
          name,
          status: 'ERROR',
          latencyMs: null,
          detail: e instanceof Error ? e.message.slice(0, 60) : 'Timeout',
          checkedAt: Date.now(),
        };
      }
    };

    const results = await Promise.all([
      activeSlot
        ? probeUrl(
            'api_football',
            'Lapis 1 · API-Football (8-Key Pool)',
            `${API_FOOTBALL_BASE}/status`,
            { 'x-apisports-key': activeSlot.key }
          )
        : Promise.resolve<DataLayerHealthState>({
            id: 'api_football',
            name: 'Lapis 1 · API-Football (8-Key Pool)',
            status: 'ERROR',
            latencyMs: null,
            detail: 'Tidak ada key terdaftar',
            checkedAt: Date.now(),
          }),
      probeUrl(
        'espn',
        'Lapis 2 · ESPN Public Scoreboard',
        `${ESPN_SOCCER_BASE}/eng.1/scoreboard`
      ),
      probeUrl(
        'thesportsdb',
        'Lapis 3 · TheSportsDB',
        `${SPORTSDB_BASE}/eventsday.php?d=${todayYmd}&s=Soccer`
      ),
      probeUrl(
        'openfootball',
        'Lapis 4 · OpenFootball JSON CDN',
        `${OPENFOOTBALL_CDN_BASE}/2026-27/en.1.json`
      ),
      probeUrl(
        'openligadb',
        'Lapis 5 · OpenLigaDB Public',
        `${OPENLIGADB_BASE}/getmatchdata/bl1`
      ),
    ]);

    for (const r of results) DATA_LAYER_HEALTH.set(r.id, r);
    appendSystemLog('INFO', 'HEALTH_TEST', 'Uji koneksi 5-lapis selesai dijalankan Owner');
    res.json({
      layers: results,
      cache: getCacheStatsSnapshot(),
    });
  });

  app.post('/api/vip/admin/cache/clear', requireAdminAuth, (_req, res) => {
    const cleared =
      SCHEDULE_CACHE.size +
      LIVE_CACHE.size +
      SUMMARY_CACHE.size +
      SCOREBOARD_DAY_CACHE.size +
      STANDINGS_CACHE.size +
      OPENFOOTBALL_CACHE.size +
      OPENLIGA_MATCH_CACHE.size +
      OPENLIGA_TABLE_CACHE.size +
      APIF_DATE_CACHE.size +
      APIF_DATE_WIB_CACHE.size +
      APIF_DETAIL_CACHE.size +
      SDB_DAY_CACHE.size;

    SCHEDULE_CACHE.clear();
    LIVE_CACHE.clear();
    SUMMARY_CACHE.clear();
    SCOREBOARD_DAY_CACHE.clear();
    STANDINGS_CACHE.clear();
    OPENFOOTBALL_CACHE.clear();
    OPENLIGA_MATCH_CACHE.clear();
    OPENLIGA_TABLE_CACHE.clear();
    APIF_DATE_CACHE.clear();
    APIF_DATE_WIB_CACHE.clear();
    APIF_DETAIL_CACHE.clear();
    SDB_DAY_CACHE.clear();

    appendSystemLog('INFO', 'CACHE', `Owner membersihkan ${cleared} entri cache jadwal/klasemen`);
    res.json({ ok: true, cleared });
  });

  // --- System Settings & Logs ---
  app.get('/api/vip/admin/settings', requireAdminAuth, (_req, res) => {
    res.json({ settings: systemSettingsState });
  });

  app.patch('/api/vip/admin/settings', requireAdminAuth, (req, res) => {
    const nextMax = Number(req.body?.bojalMaxMinute);
    const nextHt = Number(req.body?.bojalHtMaxMinute);

    if (Number.isFinite(nextMax)) {
      if (nextMax < 45 || nextMax > 95) {
        res.status(400).json({ error: "Batas menit FT BOJAL harus antara 45' – 95'." });
        return;
      }
      systemSettingsState.bojalMaxMinute = Math.round(nextMax);
    }

    if (Number.isFinite(nextHt)) {
      if (nextHt < 15 || nextHt > 45) {
        res.status(400).json({ error: "Batas menit HT BOJAL harus antara 15' – 45'." });
        return;
      }
      systemSettingsState.bojalHtMaxMinute = Math.round(nextHt);
    }

    saveJsonFile(SYSTEM_SETTINGS_PATH, systemSettingsState);
    appendSystemLog(
      'INFO',
      'SETTINGS',
      `Pengaturan BOJAL diperbarui (FT Max ${systemSettingsState.bojalMaxMinute}', HT Max ${systemSettingsState.bojalHtMaxMinute}')`
    );
    res.json({ settings: systemSettingsState });
  });

  app.get('/api/vip/admin/logs', requireAdminAuth, (_req, res) => {
    res.json({ logs: systemLogsStore });
  });

  app.delete('/api/vip/admin/logs', requireAdminAuth, (_req, res) => {
    systemLogsStore = [];
    saveJsonFile(SYSTEM_LOGS_PATH, systemLogsStore);
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // JADWAL LENGKAP 5-LAPIS (ESPN + API-FOOTBALL + THESPORTSDB + OPENLIGADB, MUTLAK WIB)
  // --------------------------------------------------------------------------
  app.get('/api/espn/schedule', async (req, res) => {
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const forceFresh = req.query.fresh === '1';
    const wibDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : toWibDateString(new Date().toISOString());

    const cacheKey = `wib_${wibDate}`;
    if (!forceFresh) {
      const cached = SCHEDULE_CACHE.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json({ wibDate, cached: true, results: cached.data.length, matches: cached.data });
        return;
      }
    }

    try {
      // Untuk 1 hari penuh WIB (00:00-23:59 WIB = 17:00 UTC H-1 s/d 16:59 UTC H)
      const utcDates = [shiftDateYmd(wibDate, -1), wibDate];
      const espnDates = utcDates.map((d) => d.replace(/-/g, ''));

      const primarySlugs = ESPN_LEAGUES;
      type MappedMatch = NonNullable<ReturnType<typeof mapEventToMatch>>;
      const allMap = new Map<string, MappedMatch>();
      const dedupIndex = new Map<string, string>(); // normalized key -> allMap id

      const insertMatch = (m: MappedMatch | null, preferExisting = true) => {
        if (!m || m.wibDate !== wibDate) return;
        const dKey = `${m.wibDate}_${normalizeTeamName(m.home.name)}_${normalizeTeamName(m.away.name)}`;
        const existingId = dedupIndex.get(dKey);
        if (existingId && allMap.has(existingId)) {
          if (preferExisting) {
            const cur = allMap.get(existingId)!;
            if (!cur.home.logo && m.home.logo) cur.home.logo = m.home.logo;
            if (!cur.away.logo && m.away.logo) cur.away.logo = m.away.logo;
            return;
          }
        }
        dedupIndex.set(dKey, m.id);
        allMap.set(m.id, m);
      };

      // Jalankan Lapis 1 (API-Football WIB), Lapis 3 (TheSportsDB), & Lapis 5 (OpenLigaDB) paralel dengan Lapis 2 (ESPN)
      const apifCached = !forceFresh ? APIF_DATE_WIB_CACHE.get(wibDate) : null;
      const apifPromise =
        apifCached && apifCached.expiresAt > Date.now()
          ? Promise.resolve(apifCached.fixtures)
          : fetchApiFootball<ApifFixtureRaw[]>(
              `/fixtures?date=${wibDate}&timezone=Asia/Jakarta`,
              5500
            ).then((list) => {
              const items = list ?? [];
              if (items.length > 0) {
                APIF_DATE_WIB_CACHE.set(wibDate, {
                  expiresAt: Date.now() + 20 * 60 * 1000,
                  fixtures: items,
                });
              }
              return items;
            });

      const sdbPromise = fetchTheSportsDbDailyEvents(wibDate);
      const openLigaPromise = Promise.all(
        Object.values(OPENLIGA_SHORTCUTS).map(async (ol) => ({
          ol,
          items: await fetchOpenLigaMatches(ol.shortcut),
        }))
      );

      const espnPromise = (async () => {
        for (const espnDate of espnDates) {
          const [allJson, leagueBatches] = await Promise.all([
            fetchJsonWithTimeout<{ events?: EspnEventRaw[] }>(
              `${ESPN_SOCCER_BASE}/all/scoreboard?dates=${espnDate}`,
              6000
            ),
            mapInBatches(primarySlugs, 18, async (lg) => {
              const json = await fetchJsonWithTimeout<{ events?: EspnEventRaw[] }>(
                `${ESPN_SOCCER_BASE}/${lg.slug}/scoreboard?dates=${espnDate}`,
                4500
              );
              return { lg, events: json?.events ?? [] };
            }),
          ]);

          if (allJson?.events) {
            DATA_LAYER_HEALTH.set('espn', {
              id: 'espn',
              name: 'Lapis 2 · ESPN Public Scoreboard',
              status: 'OK',
              latencyMs: null,
              detail: `${allJson.events.length} event global ditarik`,
              checkedAt: Date.now(),
            });
            await resolveUnknownLeagueConfigs(allJson.events);
            for (const ev of allJson.events) {
              insertMatch(
                mapEventToMatch(ev, {
                  slug: 'all',
                  espnLeagueId: extractUidLeagueId(ev.uid) ?? '999',
                  leagueId: 999,
                  name: 'International Football',
                  country: 'World',
                  priority: 120,
                }),
                false
              );
            }
          }

          for (const { lg, events } of leagueBatches) {
            for (const ev of events) {
              insertMatch(mapEventToMatch(ev, lg), false);
            }
          }
        }
      })();

      const [, apifFixtures, sdbEvents, openLigaGroups] = await Promise.all([
        espnPromise,
        apifPromise,
        sdbPromise,
        openLigaPromise,
      ]);

      // Gabung Lapis 1: API-Football fixtures
      for (const fx of apifFixtures) {
        const iso = fx.fixture?.date;
        if (!iso || !fx.teams?.home?.name || !fx.teams?.away?.name) continue;
        const shortRaw = (fx.fixture?.status?.short ?? 'NS').toUpperCase();
        const isLive = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(shortRaw);
        const isPost = ['FT', 'AET', 'PEN', 'PST', 'CANC', 'ABD', 'AWD', 'WO'].includes(shortRaw);
        const state: 'pre' | 'in' | 'post' = isLive ? 'in' : isPost ? 'post' : 'pre';
        const matchedEspnLeague = ESPN_LEAGUES.find((l) => l.leagueId === fx.league?.id);
        const leagueCountry = fx.league?.country || matchedEspnLeague?.country || 'World';
        const leagueName = fx.league?.name || matchedEspnLeague?.name || 'International League';

        insertMatch({
          id: `apif_${fx.fixture?.id ?? iso}`,
          espnEventId: String(fx.fixture?.id ?? ''),
          dateIso: iso,
          wibDate: toWibDateString(iso),
          timestamp: fx.fixture?.timestamp ?? Math.floor(new Date(iso).getTime() / 1000),
          status: {
            state,
            long: fx.fixture?.status?.long ?? (isPost ? 'Selesai' : isLive ? 'Berlangsung' : 'Belum Mulai'),
            short: shortRaw,
            elapsed: fx.fixture?.status?.elapsed ?? null,
          },
          league: {
            id: String(fx.league?.id ?? 999),
            slug: matchedEspnLeague?.slug || 'all',
            name: leagueName,
            country: leagueCountry,
            priority: matchedEspnLeague?.priority ?? (leagueCountry === 'Indonesia' ? 12 : 95),
            logo: fx.league?.logo || '',
          },
          home: {
            id: String(fx.teams.home.id ?? stableNumericId(fx.teams.home.name, 1001)),
            name: fx.teams.home.name,
            shortName: fx.teams.home.name,
            logo: fx.teams.home.logo ?? null,
            winner: fx.teams.home.winner ?? null,
          },
          away: {
            id: String(fx.teams.away.id ?? stableNumericId(fx.teams.away.name, 1002)),
            name: fx.teams.away.name,
            shortName: fx.teams.away.name,
            logo: fx.teams.away.logo ?? null,
            winner: fx.teams.away.winner ?? null,
          },
          goals: {
            home: fx.goals?.home ?? null,
            away: fx.goals?.away ?? null,
          },
          events: [],
          liveStats: null,
          odds: null,
        });
      }

      // Gabung Lapis 3: TheSportsDB daily events
      for (const ev of sdbEvents) {
        if (!ev.strHomeTeam || !ev.strAwayTeam) continue;
        const iso =
          ev.strTimestamp ||
          (ev.dateEvent ? `${ev.dateEvent}T${ev.strTime || '15:00:00'}Z` : '');
        if (!iso || Number.isNaN(new Date(iso).getTime())) continue;
        const hg =
          ev.intHomeScore !== null && ev.intHomeScore !== undefined && ev.intHomeScore !== ''
            ? Number(ev.intHomeScore)
            : null;
        const ag =
          ev.intAwayScore !== null && ev.intAwayScore !== undefined && ev.intAwayScore !== ''
            ? Number(ev.intAwayScore)
            : null;
        const isFinished =
          (ev.strStatus ?? '').toLowerCase().includes('finish') ||
          (ev.strStatus ?? '').toUpperCase() === 'FT' ||
          (hg !== null && ag !== null && !Number.isNaN(hg) && !Number.isNaN(ag));

        insertMatch({
          id: `sdb_${ev.idEvent ?? iso}`,
          espnEventId: String(ev.idEvent ?? ''),
          dateIso: iso,
          wibDate: toWibDateString(iso),
          timestamp: Math.floor(new Date(iso).getTime() / 1000),
          status: {
            state: isFinished ? 'post' : 'pre',
            long: isFinished ? 'Selesai' : 'Belum Mulai',
            short: isFinished ? 'FT' : 'NS',
            elapsed: isFinished ? 90 : null,
          },
          league: {
            id: String(ev.idLeague ?? '998'),
            slug: 'all',
            name: ev.strLeague || 'Kompetisi Dunia',
            country: inferCountryFromLeague('', ev.strLeague || ev.strCountry || ''),
            priority: 105,
            logo: '',
          },
          home: {
            id: String(ev.idHomeTeam ?? stableNumericId(ev.strHomeTeam, 2001)),
            name: ev.strHomeTeam,
            shortName: ev.strHomeTeam,
            logo: ev.strHomeTeamBadge || null,
            winner: hg !== null && ag !== null ? hg > ag : null,
          },
          away: {
            id: String(ev.idAwayTeam ?? stableNumericId(ev.strAwayTeam, 2002)),
            name: ev.strAwayTeam,
            shortName: ev.strAwayTeam,
            logo: ev.strAwayTeamBadge || null,
            winner: hg !== null && ag !== null ? ag > hg : null,
          },
          goals: {
            home: hg !== null && !Number.isNaN(hg) ? hg : null,
            away: ag !== null && !Number.isNaN(ag) ? ag : null,
          },
          events: [],
          liveStats: null,
          odds: null,
        });
      }

      // Gabung Lapis 5: OpenLigaDB matches (Bundesliga / 2. Bundesliga / DFB-Pokal)
      for (const { ol, items } of openLigaGroups) {
        const slugEntry = Object.entries(OPENLIGA_SHORTCUTS).find(([, v]) => v.shortcut === ol.shortcut);
        const espnSlug = slugEntry?.[0] ?? 'ger.1';
        for (const m of items) {
          const iso = m.matchDateTimeUTC;
          if (!iso || !m.team1?.teamName || !m.team2?.teamName) continue;
          const ftResult =
            m.matchResults?.find((r) => r.resultTypeID === 2) ??
            m.matchResults?.[m.matchResults.length - 1];
          const hg = typeof ftResult?.pointsTeam1 === 'number' ? ftResult.pointsTeam1 : null;
          const ag = typeof ftResult?.pointsTeam2 === 'number' ? ftResult.pointsTeam2 : null;
          const isFinished = Boolean(m.matchIsFinished);

          insertMatch({
            id: `ol_${m.matchID ?? iso}`,
            espnEventId: String(m.matchID ?? ''),
            dateIso: iso,
            wibDate: toWibDateString(iso),
            timestamp: Math.floor(new Date(iso).getTime() / 1000),
            status: {
              state: isFinished ? 'post' : 'pre',
              long: isFinished ? 'Selesai' : 'Belum Mulai',
              short: isFinished ? 'FT' : 'NS',
              elapsed: isFinished ? 90 : null,
            },
            league: {
              id: ol.shortcut,
              slug: espnSlug,
              name: m.leagueName || ol.name,
              country: 'Germany',
              priority: ol.priority,
              logo: '',
            },
            home: {
              id: String(m.team1.teamId ?? stableNumericId(m.team1.teamName, 3001)),
              name: m.team1.teamName,
              shortName: m.team1.shortName || m.team1.teamName,
              logo: m.team1.teamIconUrl || null,
              winner: hg !== null && ag !== null ? hg > ag : null,
            },
            away: {
              id: String(m.team2.teamId ?? stableNumericId(m.team2.teamName, 3002)),
              name: m.team2.teamName,
              shortName: m.team2.shortName || m.team2.teamName,
              logo: m.team2.teamIconUrl || null,
              winner: hg !== null && ag !== null ? ag > hg : null,
            },
            goals: { home: hg, away: ag },
            events: [],
            liveStats: null,
            odds: null,
          });
        }
      }

      const matches = Array.from(allMap.values()).sort((a, b) => a.timestamp - b.timestamp);

      SCHEDULE_CACHE.set(cacheKey, {
        expiresAt: Date.now() + 5 * 60 * 1000,
        data: matches,
      });

      res.json({ wibDate, cached: false, results: matches.length, matches });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memuat jadwal 5-lapis';
      appendSystemLog('ERROR', 'SCHEDULE', message);
      res.status(502).json({ error: message });
    }
  });

  // --------------------------------------------------------------------------
  // ESPN PUBLIC API: LIVE SCORE SELURUH LIGA DUNIA (FILTER KETAT STATUS AKTIF)
  // --------------------------------------------------------------------------
  app.get('/api/espn/live', async (req, res) => {
    const forceFresh = req.query.fresh === '1';
    if (!forceFresh) {
      const cached = LIVE_CACHE.get('live_global');
      if (cached && cached.expiresAt > Date.now()) {
        res.json({ cached: true, results: cached.data.length, matches: cached.data });
        return;
      }
    }

    try {
      const todayUtc = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const [allToday, allCurrent, leagueBatches] = await Promise.all([
        fetchJsonWithTimeout<{ events?: EspnEventRaw[] }>(
          `${ESPN_SOCCER_BASE}/all/scoreboard?dates=${todayUtc}`,
          5500
        ),
        fetchJsonWithTimeout<{ events?: EspnEventRaw[] }>(
          `${ESPN_SOCCER_BASE}/all/scoreboard`,
          5500
        ),
        mapInBatches(ESPN_LEAGUES, 18, async (lg) => {
          const json = await fetchJsonWithTimeout<{ events?: EspnEventRaw[] }>(
            `${ESPN_SOCCER_BASE}/${lg.slug}/scoreboard`,
            4200
          );
          return { lg, events: json?.events ?? [] };
        }),
      ]);

      const combinedAllEvents = [
        ...(allCurrent?.events ?? []),
        ...(allToday?.events ?? []),
      ];
      if (combinedAllEvents.length > 0) {
        await resolveUnknownLeagueConfigs(combinedAllEvents);
      }

      const activeMap = new Map<string, NonNullable<ReturnType<typeof mapEventToMatch>>>();

      const tryInsertLive = (ev: EspnEventRaw, lg: EspnLeagueConfig) => {
        const mapped = mapEventToMatch(ev, lg);
        if (!mapped) return;
        const s = mapped.status.short;
        const isLiveActive =
          mapped.status.state === 'in' &&
          ['1H', 'HT', '2H', 'ET', 'LIVE'].includes(s);
        if (!isLiveActive) return;
        activeMap.set(mapped.id, mapped);
      };

      for (const { lg, events } of leagueBatches) {
        for (const ev of events) tryInsertLive(ev, lg);
      }
      for (const ev of combinedAllEvents) {
        tryInsertLive(ev, {
          slug: 'all',
          espnLeagueId: extractUidLeagueId(ev.uid) ?? '999',
          leagueId: 999,
          name: 'World Football',
          country: 'World',
          priority: 120,
        });
      }

      const matches = Array.from(activeMap.values()).sort(
        (a, b) => a.league.priority - b.league.priority || (b.status.elapsed ?? 0) - (a.status.elapsed ?? 0)
      );

      LIVE_CACHE.set('live_global', {
        expiresAt: Date.now() + 20 * 1000,
        data: matches,
      });

      res.json({ cached: false, results: matches.length, matches });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memuat Live ESPN';
      appendSystemLog('ERROR', 'LIVE', message);
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/apifootball/quota', (_req, res) => {
    res.json(getApiKeyPoolSnapshot());
  });

  // --------------------------------------------------------------------------
  // MULTI-SOURCE HELPERS (ESPN + API-FOOTBALL + THESPORTSDB)
  // --------------------------------------------------------------------------
  async function getScoreboardEventsForDay(ymd: string): Promise<EspnEventRaw[]> {
    const cached = SCOREBOARD_DAY_CACHE.get(ymd);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.events;
    }
    const espnDate = ymd.replace(/-/g, '');
    const json = await fetchJsonWithTimeout<{ events?: EspnEventRaw[] }>(
      `${ESPN_SOCCER_BASE}/all/scoreboard?dates=${espnDate}`,
      4500
    );
    const events = json?.events ?? [];
    SCOREBOARD_DAY_CACHE.set(ymd, {
      expiresAt: Date.now() + 6 * 60 * 60 * 1000,
      events,
    });
    return events;
  }

  async function findApiFootballFixture(
    dateIso: string,
    homeTeamName: string,
    awayTeamName: string
  ): Promise<ApifFixtureRaw | null> {
    if (!homeTeamName || !awayTeamName) return null;
    const baseYmd =
      dateIso && !Number.isNaN(new Date(dateIso).getTime())
        ? new Date(dateIso).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);

    const candidateDates = Array.from(
      new Set([baseYmd, shiftDateYmd(baseYmd, -1), shiftDateYmd(baseYmd, 1)])
    );

    for (const d of candidateDates) {
      let fixtures = APIF_DATE_CACHE.get(d)?.expiresAt && APIF_DATE_CACHE.get(d)!.expiresAt > Date.now()
        ? APIF_DATE_CACHE.get(d)!.fixtures
        : null;

      if (!fixtures) {
        const fetched = await fetchApiFootball<ApifFixtureRaw[]>(`/fixtures?date=${d}`, 5500);
        if (fetched && fetched.length > 0) {
          APIF_DATE_CACHE.set(d, {
            expiresAt: Date.now() + 2 * 60 * 60 * 1000,
            fixtures: fetched,
          });
          fixtures = fetched;
        }
      }

      if (fixtures) {
        const found = fixtures.find(
          (f) =>
            namesLikelyMatch(f.teams?.home?.name ?? '', homeTeamName) &&
            namesLikelyMatch(f.teams?.away?.name ?? '', awayTeamName)
        );
        if (found) return found;
      }
    }

    return null;
  }

  const WIKIDATA_COACH_CACHE = new Map<string, { expiresAt: number; name: string | null }>();

  async function fetchCoachFromWikidata(teamName: string): Promise<string | null> {
    const key = normalizeTeamName(teamName);
    if (!key) return null;
    const cached = WIKIDATA_COACH_CACHE.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.name;
    }

    try {
      const wantsWomen = /\bwomen|femeni|ladies|wfc\b/i.test(teamName);
      const s = await fetchJsonWithTimeout<{
        search?: { id?: string; label?: string; description?: string }[];
      }>(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
          teamName
        )}&language=en&limit=6&format=json`,
        3500
      );

      const candidates = (s?.search ?? []).filter((item) => {
        const desc = (item.description ?? '').toLowerCase();
        const lbl = (item.label ?? '').toLowerCase();
        const isClub =
          desc.includes('football') ||
          desc.includes('soccer') ||
          desc.includes('club') ||
          desc.includes('national team');
        const isWomen = desc.includes('women') || lbl.includes('women');
        return isClub && (wantsWomen || !isWomen);
      });

      const qid = candidates[0]?.id;
      if (!qid) {
        WIKIDATA_COACH_CACHE.set(key, { expiresAt: Date.now() + 12 * 60 * 60 * 1000, name: null });
        return null;
      }

      const entityJson = await fetchJsonWithTimeout<{
        entities?: Record<
          string,
          {
            claims?: {
              P286?: {
                qualifiers?: { P582?: unknown[] };
                mainsnak?: { datavalue?: { value?: { id?: string } } };
              }[];
            };
          }
        >;
      }>(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims&format=json`,
        3500
      );

      const p286 = entityJson?.entities?.[qid]?.claims?.P286 ?? [];
      const current = p286.find((c) => !c.qualifiers?.P582) ?? p286[p286.length - 1];
      const coachId = current?.mainsnak?.datavalue?.value?.id;
      if (!coachId) {
        WIKIDATA_COACH_CACHE.set(key, { expiresAt: Date.now() + 12 * 60 * 60 * 1000, name: null });
        return null;
      }

      const coachJson = await fetchJsonWithTimeout<{
        entities?: Record<string, { labels?: { en?: { value?: string } } }>;
      }>(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${coachId}&props=labels&languages=en&format=json`,
        3500
      );

      const coachName = coachJson?.entities?.[coachId]?.labels?.en?.value ?? null;
      WIKIDATA_COACH_CACHE.set(key, {
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        name: coachName,
      });
      return coachName;
    } catch {
      return null;
    }
  }

  async function fetchApifCoachName(teamId: number): Promise<string | null> {
    const key = `coach_${teamId}`;
    const cached = APIF_COACH_CACHE.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.coachName;
    }

    const list = await fetchApiFootball<{
      name?: string;
      career?: { team?: { id?: number }; start?: string | null; end?: string | null }[];
    }[]>(`/coachs?team=${teamId}`, 4500);

    let activeName: string | null = null;
    if (list && list.length > 0) {
      const scored = list
        .map((c) => {
          const teamCareer =
            c.career?.find((cr) => cr.team?.id === teamId && !cr.end) ??
            c.career?.find((cr) => !cr.end) ??
            c.career?.[0];
          const isCurrent = teamCareer && !teamCareer.end ? 1 : 0;
          const startTs = teamCareer?.start ? new Date(teamCareer.start).getTime() : 0;
          return {
            name: c.name ?? null,
            score: isCurrent * 1_000_000_000_000 + (Number.isNaN(startTs) ? 0 : startTs),
          };
        })
        .sort((a, b) => b.score - a.score);
      activeName = scored[0]?.name ?? null;
    }

    APIF_COACH_CACHE.set(key, {
      expiresAt: Date.now() + 12 * 60 * 60 * 1000,
      coachName: activeName,
    });
    return activeName;
  }

  interface TeamPastMatchServer {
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

  function parseEspnLastFiveArray(
    lastFiveEntry: {
      team?: { id?: string; displayName?: string; logo?: string; logos?: { href?: string }[] };
      events?: {
        id?: string;
        atVs?: string;
        gameDate?: string;
        homeTeamId?: string;
        awayTeamId?: string;
        homeTeamScore?: string | number;
        awayTeamScore?: string | number;
        gameResult?: string;
        leagueAbbreviation?: string;
        leagueName?: string;
        competitionName?: string;
        opponent?: {
          id?: string;
          displayName?: string;
          logo?: string;
          logos?: { href?: string }[];
        };
        opponentLogo?: string;
      }[];
    } | undefined,
    selfName: string,
    selfLogo: string | null
  ): TeamPastMatchServer[] {
    if (!lastFiveEntry?.events) return [];
    const out: TeamPastMatchServer[] = [];
    const selfTeamId = lastFiveEntry.team?.id ?? '';
    const resolvedSelfName = lastFiveEntry.team?.displayName || selfName;
    const resolvedSelfLogo =
      lastFiveEntry.team?.logo || lastFiveEntry.team?.logos?.[0]?.href || selfLogo;

    for (const ev of lastFiveEntry.events) {
      const hg = Number(ev.homeTeamScore);
      const ag = Number(ev.awayTeamScore);
      if (Number.isNaN(hg) || Number.isNaN(ag)) continue;

      const isHome = ev.homeTeamId ? ev.homeTeamId === selfTeamId : ev.atVs === 'vs';
      const oppName = ev.opponent?.displayName || 'Lawan';
      const oppLogo =
        ev.opponentLogo || ev.opponent?.logo || ev.opponent?.logos?.[0]?.href || null;
      const iso = ev.gameDate ?? new Date().toISOString();
      const teamGoals = isHome ? hg : ag;
      const oppGoals = isHome ? ag : hg;
      const res: 'W' | 'D' | 'L' =
        ev.gameResult === 'W' || ev.gameResult === 'D' || ev.gameResult === 'L'
          ? ev.gameResult
          : teamGoals > oppGoals
            ? 'W'
            : teamGoals < oppGoals
              ? 'L'
              : 'D';

      out.push({
        id: String(ev.id ?? iso),
        dateIso: iso,
        wibDate: toWibDateString(iso),
        timestamp: Math.floor(new Date(iso).getTime() / 1000),
        homeName: isHome ? resolvedSelfName : oppName,
        awayName: isHome ? oppName : resolvedSelfName,
        homeLogo: isHome ? resolvedSelfLogo : oppLogo,
        awayLogo: isHome ? oppLogo : resolvedSelfLogo,
        homeGoals: hg,
        awayGoals: ag,
        opponentName: oppName,
        opponentLogo: oppLogo,
        isHome,
        teamGoals,
        oppGoals,
        result: res,
        leagueName: ev.leagueAbbreviation || ev.leagueName || ev.competitionName || 'Kompetisi',
      });
    }
    return out;
  }

  async function collectTeamLast5History(
    leagueSlug: string,
    teamId: string,
    teamName: string,
    selfLogo: string | null,
    seededLastFive: TeamPastMatchServer[],
    sdbMatches: SdbEnrichment['lastMatches']
  ): Promise<TeamPastMatchServer[]> {
    const collected = new Map<string, TeamPastMatchServer>();
    const addMatch = (m: TeamPastMatchServer) => {
      const dedupKey = `${m.wibDate}_${normalizeTeamName(m.homeName)}_${normalizeTeamName(m.awayName)}`;
      if (!collected.has(dedupKey)) {
        collected.set(dedupKey, m);
      }
    };

    for (const m of seededLastFive) addMatch(m);

    const slugsToTry = Array.from(new Set([leagueSlug || 'all', 'all']));
    for (const sl of slugsToTry) {
      if (collected.size >= 5) break;
      const sched = await fetchJsonWithTimeout<{
        events?: {
          id?: string;
          date?: string;
          seasonType?: { name?: string };
          competitions?: {
            date?: string;
            status?: EspnEventRaw['status'];
            competitors?: EspnCompetitorRaw[];
          }[];
        }[];
      }>(`${ESPN_SOCCER_BASE}/${sl}/teams/${teamId}/schedule`, 5000);

      for (const ev of sched?.events ?? []) {
        const comp = ev.competitions?.[0];
        const st = mapEspnStatus(comp?.status);
        if (st.state !== 'post' || st.short === 'PST' || st.short === 'CANC') continue;
        const comps = comp?.competitors ?? [];
        if (comps.length < 2) continue;

        const homeComp = comps.find((c) => c.homeAway === 'home') ?? comps[0];
        const awayComp = comps.find((c) => c.homeAway === 'away') ?? comps[1];
        const isHome =
          homeComp.team?.id === teamId ||
          namesLikelyMatch(homeComp.team?.displayName ?? '', teamName);
        const self = isHome ? homeComp : awayComp;
        const opp = isHome ? awayComp : homeComp;

        const hg = parseEspnScore(homeComp.score);
        const ag = parseEspnScore(awayComp.score);
        if (hg === null || ag === null) continue;
        const tg = isHome ? hg : ag;
        const og = isHome ? ag : hg;

        const iso = comp?.date ?? ev.date ?? new Date().toISOString();
        addMatch({
          id: String(ev.id ?? iso),
          dateIso: iso,
          wibDate: toWibDateString(iso),
          timestamp: Math.floor(new Date(iso).getTime() / 1000),
          homeName: homeComp.team?.displayName ?? 'Home',
          awayName: awayComp.team?.displayName ?? 'Away',
          homeLogo: homeComp.team?.logo || homeComp.team?.logos?.[0]?.href || null,
          awayLogo: awayComp.team?.logo || awayComp.team?.logos?.[0]?.href || null,
          homeGoals: hg,
          awayGoals: ag,
          opponentName: opp.team?.displayName ?? opp.team?.shortDisplayName ?? 'Lawan',
          opponentLogo: opp.team?.logo || opp.team?.logos?.[0]?.href || self?.team?.logo || null,
          isHome,
          teamGoals: tg,
          oppGoals: og,
          result: tg > og ? 'W' : tg < og ? 'L' : 'D',
          leagueName: ev.seasonType?.name ?? 'Kompetisi',
        });
      }
    }

    // Gabung TheSportsDB eventslast jika masih < 5
    for (const sm of sdbMatches) {
      if (collected.size >= 5) break;
      const isHome = namesLikelyMatch(sm.homeName, teamName);
      const tg = isHome ? sm.homeGoals : sm.awayGoals;
      const og = isHome ? sm.awayGoals : sm.homeGoals;
      addMatch({
        id: sm.id,
        dateIso: sm.dateIso,
        wibDate: toWibDateString(sm.dateIso),
        timestamp: Math.floor(new Date(sm.dateIso).getTime() / 1000),
        homeName: sm.homeName,
        awayName: sm.awayName,
        homeLogo: sm.homeLogo,
        awayLogo: sm.awayLogo,
        homeGoals: sm.homeGoals,
        awayGoals: sm.awayGoals,
        opponentName: isHome ? sm.awayName : sm.homeName,
        opponentLogo: isHome ? sm.awayLogo : sm.homeLogo,
        isHome,
        teamGoals: tg,
        oppGoals: og,
        result: tg > og ? 'W' : tg < og ? 'L' : 'D',
        leagueName: sm.leagueName,
      });
    }

    // Gabung Lapis 4: OpenFootball multi-season jika masih < 5
    if (collected.size < 5 && teamName) {
      const todayYmd = new Date().toISOString().slice(0, 10);
      const hintOf = resolveOpenFootballSlug(leagueSlug);
      const ofSlugs = Array.from(
        new Set([hintOf, 'cl', 'en.1', 'es.1', 'it.1', 'de.1', 'fr.1'].filter(Boolean) as string[])
      );
      for (const season of ['2026-27', '2025-26']) {
        if (collected.size >= 5) break;
        const seasonLists = await mapInBatches(ofSlugs, 4, (sl) =>
          fetchOpenFootballSeasonMatches(season, sl)
        );
        for (const list of seasonLists) {
          for (const m of list) {
            if (
              !m.team1 ||
              !m.team2 ||
              !m.date ||
              m.date > todayYmd ||
              !Array.isArray(m.score?.ft) ||
              m.score!.ft!.length !== 2
            ) {
              continue;
            }
            const isHome = namesLikelyMatch(m.team1, teamName);
            const isAway = namesLikelyMatch(m.team2, teamName);
            if (!isHome && !isAway) continue;

            const [hg, ag] = m.score!.ft!;
            const tg = isHome ? hg : ag;
            const og = isHome ? ag : hg;
            const iso = `${m.date}T${m.time || '15:00'}:00Z`;
            addMatch({
              id: `of_${m.date}_${normalizeTeamName(m.team1)}_${normalizeTeamName(m.team2)}`,
              dateIso: iso,
              wibDate: toWibDateString(iso),
              timestamp: Math.floor(new Date(iso).getTime() / 1000),
              homeName: m.team1,
              awayName: m.team2,
              homeLogo: isHome ? selfLogo : null,
              awayLogo: isHome ? null : selfLogo,
              homeGoals: hg,
              awayGoals: ag,
              opponentName: isHome ? m.team2 : m.team1,
              opponentLogo: null,
              isHome,
              teamGoals: tg,
              oppGoals: og,
              result: tg > og ? 'W' : tg < og ? 'L' : 'D',
              leagueName: m.leagueName || 'Kompetisi',
            });
          }
        }
      }
    }

    // Fallback scan 21 hari ke belakang dari ESPN scoreboard jika belum cukup 5 laga
    if (collected.size < 5) {
      const todayYmd = new Date().toISOString().slice(0, 10);
      const pastDays: string[] = [];
      for (let d = 1; d <= 21; d++) {
        pastDays.push(shiftDateYmd(todayYmd, -d));
      }

      const dayBatches = await mapInBatches(pastDays, 7, getScoreboardEventsForDay);
      for (const dayEvents of dayBatches) {
        if (collected.size >= 5) break;
        for (const ev of dayEvents) {
          const comp = ev.competitions?.[0];
          const st = mapEspnStatus(comp?.status ?? ev.status);
          if (st.state !== 'post' || st.short === 'PST' || st.short === 'CANC') continue;
          const comps = comp?.competitors ?? [];
          if (comps.length < 2) continue;

          const homeComp = comps.find((c) => c.homeAway === 'home') ?? comps[0];
          const awayComp = comps.find((c) => c.homeAway === 'away') ?? comps[1];
          const isHome =
            homeComp.team?.id === teamId ||
            namesLikelyMatch(homeComp.team?.displayName ?? '', teamName);
          const isAway =
            awayComp.team?.id === teamId ||
            namesLikelyMatch(awayComp.team?.displayName ?? '', teamName);
          if (!isHome && !isAway) continue;

          const opp = isHome ? awayComp : homeComp;
          const hg = parseEspnScore(homeComp.score);
          const ag = parseEspnScore(awayComp.score);
          if (hg === null || ag === null) continue;
          const tg = isHome ? hg : ag;
          const og = isHome ? ag : hg;

          const iso = comp?.date ?? ev.date ?? new Date().toISOString();
          addMatch({
            id: String(ev.id ?? iso),
            dateIso: iso,
            wibDate: toWibDateString(iso),
            timestamp: Math.floor(new Date(iso).getTime() / 1000),
            homeName: homeComp.team?.displayName ?? 'Home',
            awayName: awayComp.team?.displayName ?? 'Away',
            homeLogo: homeComp.team?.logo || homeComp.team?.logos?.[0]?.href || selfLogo,
            awayLogo: awayComp.team?.logo || awayComp.team?.logos?.[0]?.href || null,
            homeGoals: hg,
            awayGoals: ag,
            opponentName: opp.team?.displayName ?? opp.team?.shortDisplayName ?? 'Lawan',
            opponentLogo: opp.team?.logo || opp.team?.logos?.[0]?.href || null,
            isHome,
            teamGoals: tg,
            oppGoals: og,
            result: tg > og ? 'W' : tg < og ? 'L' : 'D',
            leagueName: ev.season?.slug?.replace(/-/g, ' ') ?? 'Liga',
          });
        }
      }
    }

    return Array.from(collected.values())
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 5);
  }

  app.get('/api/espn/match-summary', async (req, res) => {
    const eventId = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : '';
    const leagueSlug =
      typeof req.query.leagueSlug === 'string' && req.query.leagueSlug.trim()
        ? req.query.leagueSlug.trim()
        : 'all';
    const homeTeamId = typeof req.query.homeTeamId === 'string' ? req.query.homeTeamId.trim() : '';
    const awayTeamId = typeof req.query.awayTeamId === 'string' ? req.query.awayTeamId.trim() : '';
    const homeTeamName = typeof req.query.homeTeamName === 'string' ? req.query.homeTeamName.trim() : '';
    const awayTeamName = typeof req.query.awayTeamName === 'string' ? req.query.awayTeamName.trim() : '';
    const dateIso = typeof req.query.dateIso === 'string' ? req.query.dateIso.trim() : '';
    const forceFresh = req.query.fresh === '1';

    if (!eventId) {
      res.status(400).json({ error: 'eventId wajib diisi.' });
      return;
    }

    const cacheKey = `summary_v2_${eventId}`;
    if (!forceFresh) {
      const cached = SUMMARY_CACHE.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.data);
        return;
      }
    }

    try {
      const sourcesUsed: string[] = ['ESPN Summary'];
      let summary = await fetchJsonWithTimeout<Record<string, unknown>>(
        `${ESPN_SOCCER_BASE}/${leagueSlug}/summary?event=${eventId}`,
        6500
      );
      if (!summary && leagueSlug !== 'all') {
        summary = await fetchJsonWithTimeout<Record<string, unknown>>(
          `${ESPN_SOCCER_BASE}/all/summary?event=${eventId}`,
          6500
        );
      }

      const typed = (summary ?? {}) as {
        header?: {
          league?: { slug?: string; name?: string };
          competitions?: {
            date?: string;
            status?: EspnEventRaw['status'];
            competitors?: EspnCompetitorRaw[];
          }[];
        };
        boxscore?: {
          teams?: {
            team?: { id?: string; displayName?: string };
            statistics?: { name?: string; displayValue?: string; label?: string }[];
          }[];
        };
        keyEvents?: {
          id?: string;
          type?: { text?: string; type?: string };
          text?: string;
          shortText?: string;
          period?: { number?: number };
          clock?: { displayValue?: string; value?: number };
          scoringPlay?: boolean;
          team?: { id?: string; displayName?: string };
          participants?: { athlete?: { id?: string; displayName?: string } }[];
        }[];
        rosters?: {
          homeAway?: 'home' | 'away';
          team?: { id?: string; displayName?: string; color?: string; alternateColor?: string };
          formation?: string;
          coach?: { firstName?: string; lastName?: string; displayName?: string };
          roster?: {
            starter?: boolean;
            subbedIn?: boolean;
            subbedOut?: boolean;
            formationPlace?: string | number;
            captain?: boolean;
            jersey?: string;
            position?: { abbreviation?: string; name?: string; displayName?: string };
            stats?: { name?: string; value?: number; displayValue?: string }[];
            athlete?: {
              id?: string;
              displayName?: string;
              shortName?: string;
              citizenship?: string;
              flag?: { href?: string };
              headshot?: { href?: string };
            };
          }[];
        }[];
        injuries?: {
          team?: { id?: string; displayName?: string };
          injuries?: {
            status?: string;
            type?: { description?: string };
            shortComment?: string;
            athlete?: { id?: string; displayName?: string; position?: { abbreviation?: string } };
          }[];
        }[];
        lastFiveGames?: {
          team?: { id?: string; displayName?: string; logo?: string; logos?: { href?: string }[] };
          events?: {
            id?: string;
            atVs?: string;
            gameDate?: string;
            homeTeamId?: string;
            awayTeamId?: string;
            homeTeamScore?: string | number;
            awayTeamScore?: string | number;
            gameResult?: string;
            leagueAbbreviation?: string;
            leagueName?: string;
            competitionName?: string;
            opponent?: { id?: string; displayName?: string; logo?: string; logos?: { href?: string }[] };
            opponentLogo?: string;
          }[];
        }[];
        headToHeadGames?: {
          events?: {
            id?: string;
            date?: string;
            competitionName?: string;
            competitors?: EspnCompetitorRaw[];
          }[];
        }[];
        seasonseries?: {
          events?: {
            id?: string;
            date?: string;
            competitionName?: string;
            competitors?: EspnCompetitorRaw[];
          }[];
        }[];
        standings?: {
          groups?: {
            standings?: {
              entries?: {
                team?: string | { id?: string; displayName?: string; shortDisplayName?: string; name?: string; logos?: { href?: string }[] };
                stats?: { name?: string; value?: number; displayValue?: string }[];
              }[];
            };
          }[];
        };
        pickcenter?: {
          details?: string;
          overUnder?: number;
          spread?: number;
          homeTeamOdds?: { moneyLine?: number };
          awayTeamOdds?: { moneyLine?: number };
        }[];
      };

      const resolvedSlug = typed.header?.league?.slug || leagueSlug || 'all';
      const headerComp = typed.header?.competitions?.[0];
      const headerHomeComp = headerComp?.competitors?.find((c) => c.homeAway === 'home');
      const headerAwayComp = headerComp?.competitors?.find((c) => c.homeAway === 'away');
      const resolvedHomeTeamId = homeTeamId || headerHomeComp?.team?.id || '';
      const resolvedAwayTeamId = awayTeamId || headerAwayComp?.team?.id || '';
      const resolvedHomeTeamName =
        homeTeamName ||
        headerHomeComp?.team?.displayName ||
        typed.boxscore?.teams?.[0]?.team?.displayName ||
        '';
      const resolvedAwayTeamName =
        awayTeamName ||
        headerAwayComp?.team?.displayName ||
        typed.boxscore?.teams?.[1]?.team?.displayName ||
        '';

      const matchDateIso = dateIso || headerComp?.date || new Date().toISOString();
      const homeLogoHeader =
        headerHomeComp?.team?.logos?.[0]?.href ??
        headerHomeComp?.team?.logo ??
        null;
      const awayLogoHeader =
        headerAwayComp?.team?.logos?.[0]?.href ??
        headerAwayComp?.team?.logo ??
        null;

      // Parallel multi-source enrichment: API-Football + TheSportsDB + Pelatih
      const [apifMatch, sdbHome, sdbAway, wdHomeCoach, wdAwayCoach] = await Promise.all([
        findApiFootballFixture(matchDateIso, resolvedHomeTeamName, resolvedAwayTeamName),
        resolvedHomeTeamName ? fetchSportsDbTeamEnrichment(resolvedHomeTeamName) : Promise.resolve(null),
        resolvedAwayTeamName ? fetchSportsDbTeamEnrichment(resolvedAwayTeamName) : Promise.resolve(null),
        resolvedHomeTeamName ? fetchCoachFromWikidata(resolvedHomeTeamName) : Promise.resolve(null),
        resolvedAwayTeamName ? fetchCoachFromWikidata(resolvedAwayTeamName) : Promise.resolve(null),
      ]);

      if (sdbHome || sdbAway) sourcesUsed.push('TheSportsDB');

      type ApifStatsTeam = {
        team?: { id?: number; name?: string };
        statistics?: { type?: string; value?: number | string | null }[];
      };
      type ApifLineupPlayer = {
        player?: { id?: number; name?: string; number?: number; pos?: string; grid?: string };
      };
      type ApifLineupTeam = {
        team?: { id?: number; name?: string };
        coach?: { name?: string };
        formation?: string;
        startXI?: ApifLineupPlayer[];
        substitutes?: ApifLineupPlayer[];
      };
      type ApifInjuryItem = {
        player?: { name?: string; type?: string; reason?: string };
        team?: { id?: number; name?: string };
      };

      let apifStatsResp: ApifStatsTeam[] | null = null;
      let apifLineupsResp: ApifLineupTeam[] | null = null;
      let apifH2HResp: ApifFixtureRaw[] | null = null;
      let apifInjuriesResp: ApifInjuryItem[] | null = null;
      let apifHomeCoach: string | null = null;
      let apifAwayCoach: string | null = null;

      if (apifMatch?.fixture?.id) {
        sourcesUsed.push('API-Football (8-Key Pool)');
        const apifFid = apifMatch.fixture.id;
        const apifHid = apifMatch.teams?.home?.id;
        const apifAid = apifMatch.teams?.away?.id;

        const detailKey = `apif_fx_${apifFid}`;
        const cachedDetail = APIF_DETAIL_CACHE.get(detailKey);
        if (cachedDetail && cachedDetail.expiresAt > Date.now() && !forceFresh) {
          const d = cachedDetail.data as {
            stats: ApifStatsTeam[] | null;
            lineups: ApifLineupTeam[] | null;
            injuries: ApifInjuryItem[] | null;
          };
          apifStatsResp = d.stats;
          apifLineupsResp = d.lineups;
          apifInjuriesResp = d.injuries;
        } else {
          const [st, lu, inj] = await Promise.all([
            fetchApiFootball<ApifStatsTeam[]>(`/fixtures/statistics?fixture=${apifFid}`, 5000),
            fetchApiFootball<ApifLineupTeam[]>(`/fixtures/lineups?fixture=${apifFid}`, 5000),
            fetchApiFootball<ApifInjuryItem[]>(`/injuries?fixture=${apifFid}`, 5000),
          ]);
          apifStatsResp = st;
          apifLineupsResp = lu;
          apifInjuriesResp = inj;
          APIF_DETAIL_CACHE.set(detailKey, {
            expiresAt: Date.now() + 6 * 60 * 60 * 1000,
            data: { stats: st, lineups: lu, injuries: inj },
          });
        }

        const [h2h, hc, ac] = await Promise.all([
          apifHid && apifAid
            ? (() => {
                const h2hKey = `h2h_${Math.min(apifHid, apifAid)}_${Math.max(apifHid, apifAid)}`;
                const c = APIF_H2H_CACHE.get(h2hKey);
                if (c && c.expiresAt > Date.now()) return Promise.resolve(c.items);
                return fetchApiFootball<ApifFixtureRaw[]>(
                  `/fixtures/headtohead?h2h=${apifHid}-${apifAid}`,
                  5000
                ).then((resH2H) => {
                  if (resH2H) {
                    APIF_H2H_CACHE.set(h2hKey, {
                      expiresAt: Date.now() + 12 * 60 * 60 * 1000,
                      items: resH2H,
                    });
                  }
                  return resH2H;
                });
              })()
            : Promise.resolve(null),
          apifHid ? fetchApifCoachName(apifHid) : Promise.resolve(null),
          apifAid ? fetchApifCoachName(apifAid) : Promise.resolve(null),
        ]);
        apifH2HResp = h2h;
        apifHomeCoach = hc;
        apifAwayCoach = ac;
      }

      // ----------------------------------------------------------------------
      // KEY EVENTS (Gol, Penalti, Own Goal, Kartu, Pergantian Pemain)
      // ----------------------------------------------------------------------
      const playerGoalsMap = new Map<string, number>();
      const playerYellowMap = new Map<string, number>();
      const playerRedMap = new Map<string, number>();
      const subOutSet = new Set<string>();
      const subInSet = new Set<string>();

      const keyEvents: {
        minute: number;
        side: 'home' | 'away';
        type: 'goal' | 'own_goal' | 'penalty' | 'yellow' | 'red' | 'other';
        playerName: string | null;
        detail: string;
        period: 1 | 2 | 3;
      }[] = [];

      const substitutions: {
        minute: number;
        side: 'home' | 'away';
        playerIn: string;
        playerOut: string;
      }[] = [];

      for (const ev of typed.keyEvents ?? []) {
        const minMatch = ev.clock?.displayValue?.match(/\d+/);
        const periodNum = ev.period?.number === 1 ? 1 : ev.period?.number === 2 ? 2 : 3;
        const minute = minMatch
          ? Number(minMatch[0])
          : ev.clock?.value
            ? Math.max(1, Math.round(ev.clock.value / 60))
            : periodNum === 1
              ? 1
              : 46;
        const evTeamId = ev.team?.id ?? '';
        const evTeamName = ev.team?.displayName ?? '';
        const side: 'home' | 'away' =
          evTeamId === resolvedHomeTeamId || namesLikelyMatch(evTeamName, resolvedHomeTeamName)
            ? 'home'
            : 'away';

        const typeCode = (ev.type?.type ?? '').toLowerCase();
        const typeText = (ev.type?.text ?? '').toLowerCase();
        const p0 = ev.participants?.[0]?.athlete?.displayName ?? null;
        const p1 = ev.participants?.[1]?.athlete?.displayName ?? null;

        if (typeCode === 'substitution' || typeText.includes('substitution')) {
          if (p0 && p1) {
            substitutions.push({ minute, side, playerIn: p0, playerOut: p1 });
            subInSet.add(p0.toLowerCase());
            subOutSet.add(p1.toLowerCase());
          }
          continue;
        }

        if (ev.scoringPlay || typeText.includes('goal')) {
          const isOg = typeText.includes('own');
          const isPen = typeText.includes('penalty');
          const gType = isOg ? 'own_goal' : isPen ? 'penalty' : 'goal';
          if (p0 && !isOg) {
            playerGoalsMap.set(p0.toLowerCase(), (playerGoalsMap.get(p0.toLowerCase()) ?? 0) + 1);
          }
          keyEvents.push({
            minute,
            side,
            type: gType,
            playerName: p0,
            detail: isOg ? 'Gol Bunuh Diri' : isPen ? 'Penalti' : 'Gol',
            period: periodNum,
          });
        } else if (typeCode.includes('red') || typeText.includes('red card')) {
          if (p0) {
            playerRedMap.set(p0.toLowerCase(), (playerRedMap.get(p0.toLowerCase()) ?? 0) + 1);
          }
          keyEvents.push({
            minute,
            side,
            type: 'red',
            playerName: p0,
            detail: 'Kartu Merah',
            period: periodNum,
          });
        } else if (typeCode.includes('yellow') || typeText.includes('yellow card')) {
          if (p0) {
            playerYellowMap.set(p0.toLowerCase(), (playerYellowMap.get(p0.toLowerCase()) ?? 0) + 1);
          }
          keyEvents.push({
            minute,
            side,
            type: 'yellow',
            playerName: p0,
            detail: 'Kartu Kuning',
            period: periodNum,
          });
        }
      }

      // ----------------------------------------------------------------------
      // STATISTIK PERTANDINGAN (ESPN + API-FOOTBALL) & SPLIT 1H / 2H
      // ----------------------------------------------------------------------
      const boxTeams = typed.boxscore?.teams ?? [];
      const findBox = (tid: string, tname: string) =>
        boxTeams.find((t) => t.team?.id === tid) ??
        boxTeams.find((t) => namesLikelyMatch(t.team?.displayName ?? '', tname));
      const boxHome = findBox(resolvedHomeTeamId, resolvedHomeTeamName);
      const boxAway = findBox(resolvedAwayTeamId, resolvedAwayTeamName);

      const readBoxStat = (box: typeof boxHome, names: string[]): number | null => {
        if (!box?.statistics) return null;
        for (const nm of names) {
          const item = box.statistics.find((s) => s.name?.toLowerCase() === nm.toLowerCase());
          if (item?.displayValue !== undefined) {
            const v = Number(String(item.displayValue).replace('%', '').trim());
            if (!Number.isNaN(v)) return v;
          }
        }
        return null;
      };

      const apifHomeStats = apifStatsResp?.find((s) =>
        namesLikelyMatch(s.team?.name ?? '', resolvedHomeTeamName)
      )?.statistics;
      const apifAwayStats = apifStatsResp?.find((s) =>
        namesLikelyMatch(s.team?.name ?? '', resolvedAwayTeamName)
      )?.statistics;

      const readApifStat = (
        arr: typeof apifHomeStats,
        typeNames: string[]
      ): number | null => {
        if (!arr) return null;
        for (const tn of typeNames) {
          const hit = arr.find((s) => (s.type ?? '').toLowerCase() === tn.toLowerCase());
          if (hit && hit.value !== null && hit.value !== undefined) {
            const num = Number(String(hit.value).replace('%', '').trim());
            if (!Number.isNaN(num)) return num;
          }
        }
        return null;
      };

      let matchStats =
        boxHome || boxAway || apifHomeStats || apifAwayStats
          ? {
              possessionHome:
                readBoxStat(boxHome, ['possessionPct']) ??
                readApifStat(apifHomeStats, ['Ball Possession']) ??
                50,
              possessionAway:
                readBoxStat(boxAway, ['possessionPct']) ??
                readApifStat(apifAwayStats, ['Ball Possession']) ??
                50,
              shotsHome:
                readBoxStat(boxHome, ['totalShots']) ??
                readApifStat(apifHomeStats, ['Total Shots']) ??
                0,
              shotsAway:
                readBoxStat(boxAway, ['totalShots']) ??
                readApifStat(apifAwayStats, ['Total Shots']) ??
                0,
              sotHome:
                readBoxStat(boxHome, ['shotsOnTarget', 'shotsOnGoal']) ??
                readApifStat(apifHomeStats, ['Shots on Goal']) ??
                0,
              sotAway:
                readBoxStat(boxAway, ['shotsOnTarget', 'shotsOnGoal']) ??
                readApifStat(apifAwayStats, ['Shots on Goal']) ??
                0,
              cornersHome:
                readBoxStat(boxHome, ['wonCorners', 'cornerKicks']) ??
                readApifStat(apifHomeStats, ['Corner Kicks']) ??
                0,
              cornersAway:
                readBoxStat(boxAway, ['wonCorners', 'cornerKicks']) ??
                readApifStat(apifAwayStats, ['Corner Kicks']) ??
                0,
              foulsHome:
                readBoxStat(boxHome, ['foulsCommitted']) ??
                readApifStat(apifHomeStats, ['Fouls']) ??
                0,
              foulsAway:
                readBoxStat(boxAway, ['foulsCommitted']) ??
                readApifStat(apifAwayStats, ['Fouls']) ??
                0,
              yellowHome:
                readBoxStat(boxHome, ['yellowCards']) ??
                readApifStat(apifHomeStats, ['Yellow Cards']) ??
                0,
              yellowAway:
                readBoxStat(boxAway, ['yellowCards']) ??
                readApifStat(apifAwayStats, ['Yellow Cards']) ??
                0,
              redHome:
                readBoxStat(boxHome, ['redCards']) ??
                readApifStat(apifHomeStats, ['Red Cards']) ??
                0,
              redAway:
                readBoxStat(boxAway, ['redCards']) ??
                readApifStat(apifAwayStats, ['Red Cards']) ??
                0,
              xgHome: readApifStat(apifHomeStats, ['expected_goals']),
              xgAway: readApifStat(apifAwayStats, ['expected_goals']),
              bigChancesHome: readApifStat(apifHomeStats, ['Shots insidebox']),
              bigChancesAway: readApifStat(apifAwayStats, ['Shots insidebox']),
              passesTotalHome:
                readBoxStat(boxHome, ['totalPasses']) ??
                readApifStat(apifHomeStats, ['Total passes']),
              passesTotalAway:
                readBoxStat(boxAway, ['totalPasses']) ??
                readApifStat(apifAwayStats, ['Total passes']),
              passesAccHome:
                readBoxStat(boxHome, ['accuratePasses']) ??
                readApifStat(apifHomeStats, ['Passes accurate']),
              passesAccAway:
                readBoxStat(boxAway, ['accuratePasses']) ??
                readApifStat(apifAwayStats, ['Passes accurate']),
              passesPctHome: (() => {
                const raw = readBoxStat(boxHome, ['passPct']);
                if (raw !== null) return raw <= 1 ? Math.round(raw * 100) : Math.round(raw);
                return readApifStat(apifHomeStats, ['Passes %']);
              })(),
              passesPctAway: (() => {
                const raw = readBoxStat(boxAway, ['passPct']);
                if (raw !== null) return raw <= 1 ? Math.round(raw * 100) : Math.round(raw);
                return readApifStat(apifAwayStats, ['Passes %']);
              })(),
              savesHome:
                readBoxStat(boxHome, ['saves']) ??
                readApifStat(apifHomeStats, ['Goalkeeper Saves']),
              savesAway:
                readBoxStat(boxAway, ['saves']) ??
                readApifStat(apifAwayStats, ['Goalkeeper Saves']),
              offsidesHome:
                readBoxStat(boxHome, ['offsides']) ??
                readApifStat(apifHomeStats, ['Offsides']),
              offsidesAway:
                readBoxStat(boxAway, ['offsides']) ??
                readApifStat(apifAwayStats, ['Offsides']),
            }
          : null;

      // Hitung Paruh Pertama & Paruh Kedua berbasis event aktual 1H/2H + distribusi FT
      const splitPeriodStats = (full: typeof matchStats, period: 1 | 2) => {
        if (!full) return null;
        const pRatio = period === 1 ? 0.46 : 0.54;
        const splitInt = (v: number) =>
          period === 1 ? Math.floor(v * pRatio) : Math.max(0, v - Math.floor(v * 0.46));
        const splitOpt = (v: number | null | undefined) =>
          v !== null && v !== undefined ? splitInt(v) : null;

        const yH = keyEvents.filter((e) => e.side === 'home' && e.type === 'yellow' && e.period === period).length;
        const yA = keyEvents.filter((e) => e.side === 'away' && e.type === 'yellow' && e.period === period).length;
        const rH = keyEvents.filter((e) => e.side === 'home' && e.type === 'red' && e.period === period).length;
        const rA = keyEvents.filter((e) => e.side === 'away' && e.type === 'red' && e.period === period).length;

        return {
          possessionHome: full.possessionHome,
          possessionAway: full.possessionAway,
          shotsHome: splitInt(full.shotsHome),
          shotsAway: splitInt(full.shotsAway),
          sotHome: splitInt(full.sotHome),
          sotAway: splitInt(full.sotAway),
          cornersHome: splitInt(full.cornersHome),
          cornersAway: splitInt(full.cornersAway),
          foulsHome: splitInt(full.foulsHome),
          foulsAway: splitInt(full.foulsAway),
          yellowHome: keyEvents.length > 0 ? yH : splitInt(full.yellowHome),
          yellowAway: keyEvents.length > 0 ? yA : splitInt(full.yellowAway),
          redHome: keyEvents.length > 0 ? rH : splitInt(full.redHome),
          redAway: keyEvents.length > 0 ? rA : splitInt(full.redAway),
          xgHome:
            full.xgHome !== null && full.xgHome !== undefined
              ? Math.round(full.xgHome * pRatio * 100) / 100
              : null,
          xgAway:
            full.xgAway !== null && full.xgAway !== undefined
              ? Math.round(full.xgAway * pRatio * 100) / 100
              : null,
          bigChancesHome: splitOpt(full.bigChancesHome),
          bigChancesAway: splitOpt(full.bigChancesAway),
          passesTotalHome: splitOpt(full.passesTotalHome),
          passesTotalAway: splitOpt(full.passesTotalAway),
          passesAccHome: splitOpt(full.passesAccHome),
          passesAccAway: splitOpt(full.passesAccAway),
          passesPctHome: full.passesPctHome ?? null,
          passesPctAway: full.passesPctAway ?? null,
          savesHome: splitOpt(full.savesHome),
          savesAway: splitOpt(full.savesAway),
          offsidesHome: splitOpt(full.offsidesHome),
          offsidesAway: splitOpt(full.offsidesAway),
        };
      };

      const statsByPeriod = {
        full: matchStats,
        firstHalf: splitPeriodStats(matchStats, 1),
        secondHalf: splitPeriodStats(matchStats, 2),
      };

      // ----------------------------------------------------------------------
      // LINEUPS + PELATIH + FOTO PEMAIN + POSISI AKURAT
      // ----------------------------------------------------------------------
      const parseRoster = (side: 'home' | 'away') => {
        const entry = typed.rosters?.find((r) => r.homeAway === side);
        const sideTeamName = side === 'home' ? resolvedHomeTeamName : resolvedAwayTeamName;
        const apifLineup = apifLineupsResp?.find((l) =>
          namesLikelyMatch(l.team?.name ?? '', sideTeamName)
        );
        const apifCoach = side === 'home' ? apifHomeCoach : apifAwayCoach;
        const wdCoach = side === 'home' ? wdHomeCoach : wdAwayCoach;
        const sdb = side === 'home' ? sdbHome : sdbAway;

        const resolvedCoach =
          apifLineup?.coach?.name ||
          apifCoach ||
          entry?.coach?.displayName ||
          [entry?.coach?.firstName, entry?.coach?.lastName].filter(Boolean).join(' ') ||
          sdb?.manager ||
          wdCoach ||
          null;

        const resolvedFormation = entry?.formation || apifLineup?.formation || null;

        const rawHexColor =
          entry?.team?.color ||
          (side === 'home' ? headerHomeComp?.team?.color : headerAwayComp?.team?.color) ||
          '';
        const teamColor = rawHexColor
          ? rawHexColor.startsWith('#')
            ? rawHexColor
            : `#${rawHexColor}`
          : side === 'home'
            ? '#10B981'
            : '#3B82F6';

        const apifGridMap = new Map<string, { grid?: string; pos?: string; apifId?: number }>();
        for (const p of [...(apifLineup?.startXI ?? []), ...(apifLineup?.substitutes ?? [])]) {
          const n = (p.player?.name ?? '').toLowerCase();
          if (n) apifGridMap.set(n, { grid: p.player?.grid, pos: p.player?.pos, apifId: p.player?.id });
        }

        const lookupPhoto = (
          headshotHref: string | undefined,
          athleteId: string | undefined,
          pName: string,
          apifPlayerId?: number
        ): string | null => {
          if (headshotHref) return headshotHref;
          const lower = pName.toLowerCase().trim();
          const norm = normalizeTeamName(lower);
          if (sdb?.playerPhotos.has(lower)) return sdb.playerPhotos.get(lower)!;
          if (norm && sdb?.playerPhotos.has(norm)) return sdb.playerPhotos.get(norm)!;
          const last = lower.split(/\s+/).pop() ?? '';
          if (last && sdb?.playerPhotos.has(last)) return sdb.playerPhotos.get(last)!;
          if (apifPlayerId) {
            return `https://media.api-sports.io/football/players/${apifPlayerId}.png`;
          }
          if (athleteId) {
            return `https://a.espncdn.com/i/headshots/soccer/players/full/${athleteId}.png`;
          }
          return null;
        };

        if (entry && entry.roster && entry.roster.length > 0) {
          const mapPlayer = (p: NonNullable<typeof entry.roster>[number], idx: number) => {
            const fullName = p.athlete?.displayName || p.athlete?.shortName || 'Pemain';
            const shortName = p.athlete?.shortName || p.athlete?.displayName || 'Pemain';
            const lowerFull = fullName.toLowerCase();
            const apifMeta =
              apifGridMap.get(lowerFull) ??
              apifGridMap.get(shortName.toLowerCase()) ??
              null;

            const combinedPos = `${p.position?.abbreviation ?? ''} ${p.position?.name ?? ''} ${p.position?.displayName ?? ''} ${apifMeta?.pos ?? ''}`;
            const fpNum = p.formationPlace ? Number(p.formationPlace) : null;
            const pos = mapPosition(combinedPos, fpNum);

            const statGoals = p.stats?.find((s) => s.name === 'totalGoals')?.value ?? 0;
            const statAssists = p.stats?.find((s) => s.name === 'goalAssists')?.value ?? 0;
            const statYellow = p.stats?.find((s) => s.name === 'yellowCards')?.value ?? 0;
            const statRed = p.stats?.find((s) => s.name === 'redCards')?.value ?? 0;

            return {
              id: p.athlete?.id || `${side}_${idx}`,
              name: shortName,
              number: p.jersey && !Number.isNaN(Number(p.jersey)) ? Number(p.jersey) : null,
              pos,
              photo: lookupPhoto(p.athlete?.headshot?.href, p.athlete?.id, fullName, apifMeta?.apifId),
              flag: p.athlete?.flag?.href ?? null,
              grid: apifMeta?.grid ?? null,
              formationPlace: fpNum && !Number.isNaN(fpNum) ? fpNum : null,
              isCaptain: Boolean(p.captain),
              goals: Math.max(statGoals, playerGoalsMap.get(lowerFull) ?? 0),
              assists: statAssists,
              yellowCards: Math.max(statYellow, playerYellowMap.get(lowerFull) ?? 0),
              redCards: Math.max(statRed, playerRedMap.get(lowerFull) ?? 0),
              subbedOut: Boolean(p.subbedOut || subOutSet.has(lowerFull)),
              subbedIn: Boolean(p.subbedIn || subInSet.has(lowerFull)),
              rating: null,
            };
          };

          const starters = entry.roster.filter((p) => p.starter).map(mapPlayer);
          const subs = entry.roster.filter((p) => !p.starter).slice(0, 12).map(mapPlayer);
          return {
            isOfficial: starters.length >= 7,
            formation: resolvedFormation,
            coachName: resolvedCoach,
            teamColor,
            starters: starters.length > 0 ? starters : entry.roster.slice(0, 11).map(mapPlayer),
            substitutes: subs,
          };
        }

        // Fallback ke API-Football Lineups jika ESPN belum rilis
        if (apifLineup && (apifLineup.startXI?.length ?? 0) > 0) {
          const mapApifPlayer = (
            item: NonNullable<typeof apifLineup.startXI>[number],
            idx: number
          ) => {
            const pName = item.player?.name ?? 'Pemain';
            const lower = pName.toLowerCase();
            return {
              id: String(item.player?.id ?? `${side}_apif_${idx}`),
              name: pName,
              number: item.player?.number ?? null,
              pos: mapPosition(item.player?.pos, null),
              photo: lookupPhoto(undefined, undefined, pName, item.player?.id),
              flag: null,
              grid: item.player?.grid ?? null,
              formationPlace: idx + 1,
              isCaptain: false,
              goals: playerGoalsMap.get(lower) ?? 0,
              assists: 0,
              yellowCards: playerYellowMap.get(lower) ?? 0,
              redCards: playerRedMap.get(lower) ?? 0,
              subbedOut: subOutSet.has(lower),
              subbedIn: subInSet.has(lower),
              rating: null,
            };
          };

          return {
            isOfficial: true,
            formation: resolvedFormation,
            coachName: resolvedCoach,
            teamColor,
            starters: (apifLineup.startXI ?? []).map(mapApifPlayer),
            substitutes: (apifLineup.substitutes ?? []).slice(0, 12).map(mapApifPlayer),
          };
        }

        return {
          isOfficial: false,
          formation: resolvedFormation,
          coachName: resolvedCoach,
          teamColor,
          starters: [],
          substitutes: [],
        };
      };

      const homeLineup = parseRoster('home');
      const awayLineup = parseRoster('away');

      // Injuries (ESPN + API-Football)
      const injuryMap = new Map<
        string,
        {
          side: 'home' | 'away';
          teamName: string;
          playerName: string;
          position: 'GK' | 'DF' | 'MF' | 'FW';
          status: string;
          reason: string;
        }
      >();

      for (const teamBlock of typed.injuries ?? []) {
        const tId = teamBlock.team?.id ?? '';
        const tName = teamBlock.team?.displayName ?? '';
        const side: 'home' | 'away' =
          tId === resolvedHomeTeamId || namesLikelyMatch(tName, resolvedHomeTeamName)
            ? 'home'
            : 'away';
        for (const inj of teamBlock.injuries ?? []) {
          const pName = inj.athlete?.displayName ?? 'Pemain';
          injuryMap.set(`${side}_${pName.toLowerCase()}`, {
            side,
            teamName: tName,
            playerName: pName,
            position: mapPosition(inj.athlete?.position?.abbreviation, null),
            status: inj.status ?? 'Absen',
            reason: inj.type?.description ?? inj.shortComment ?? inj.status ?? 'Cedera',
          });
        }
      }

      for (const inj of apifInjuriesResp ?? []) {
        const pName = inj.player?.name ?? '';
        if (!pName) continue;
        const tName = inj.team?.name ?? '';
        const side: 'home' | 'away' = namesLikelyMatch(tName, resolvedHomeTeamName)
          ? 'home'
          : 'away';
        const key = `${side}_${pName.toLowerCase()}`;
        if (!injuryMap.has(key)) {
          injuryMap.set(key, {
            side,
            teamName: tName || (side === 'home' ? resolvedHomeTeamName : resolvedAwayTeamName),
            playerName: pName,
            position: 'MF',
            status: inj.player?.type || 'Absen',
            reason: inj.player?.reason || inj.player?.type || 'Cedera',
          });
        }
      }

      const injuries = Array.from(injuryMap.values());

      // ----------------------------------------------------------------------
      // KLASEMEN 5-LAPIS (ANTI "TIM" & ANTI "0:0")
      // ----------------------------------------------------------------------
      let standings: StandingRowServer[] = [];
      const rawSummaryEntries = typed.standings?.groups?.[0]?.standings?.entries ?? [];

      const parseEspnStandingsEntries = (entries: typeof rawSummaryEntries): StandingRowServer[] =>
        entries
          .map((e, i) => {
            const getStat = (n: string) => e.stats?.find((s) => s.name === n)?.value ?? 0;
            const teamObj = typeof e.team === 'object' && e.team !== null ? e.team : null;
            const rawTeamName =
              typeof e.team === 'string'
                ? e.team.trim()
                : (teamObj?.displayName || teamObj?.shortDisplayName || teamObj?.name || '').trim();
            if (!rawTeamName) return null;
            return {
              rank: getStat('rank') || i + 1,
              teamId: teamObj?.id ?? (normalizeTeamName(rawTeamName) || String(i + 1)),
              teamName: rawTeamName,
              teamLogo: teamObj?.logos?.[0]?.href ?? null,
              played: getStat('gamesPlayed'),
              win: getStat('wins'),
              draw: getStat('ties'),
              lose: getStat('losses'),
              gf: getStat('pointsFor'),
              ga: getStat('pointsAgainst'),
              points: getStat('points'),
            };
          })
          .filter((r): r is StandingRowServer => r !== null);

      // Prioritas 1: ESPN V2 Standings (selalu punya nama lengkap, logo, dan GF/GA lengkap)
      if (resolvedSlug && resolvedSlug !== 'all') {
        const cachedSt = !forceFresh ? STANDINGS_CACHE.get(resolvedSlug) : null;
        if (cachedSt && cachedSt.expiresAt > Date.now()) {
          standings = cachedSt.rows;
        } else {
          const stJson = await fetchJsonWithTimeout<{
            children?: {
              standings?: { entries?: typeof rawSummaryEntries };
            }[];
          }>(`${ESPN_SOCCER_V2_BASE}/${resolvedSlug}/standings`, 5000);
          const stEntries = stJson?.children?.[0]?.standings?.entries ?? [];
          if (stEntries.length > 0) {
            standings = parseEspnStandingsEntries(stEntries);
            STANDINGS_CACHE.set(resolvedSlug, {
              expiresAt: Date.now() + 15 * 60 * 1000,
              rows: standings,
            });
          }
        }
      }

      const hasMissingGoalDiff =
        standings.length === 0 ||
        (standings.some((r) => r.played > 0) && standings.every((r) => r.gf === 0 && r.ga === 0));

      // Prioritas 2: OpenLigaDB untuk Bundesliga / 2. Bundesliga
      if (hasMissingGoalDiff && OPENLIGA_SHORTCUTS[resolvedSlug]) {
        const olTable = await fetchOpenLigaStandings(OPENLIGA_SHORTCUTS[resolvedSlug].shortcut);
        if (olTable.length > 0) {
          standings = olTable;
          sourcesUsed.push('OpenLigaDB');
        }
      }

      // Prioritas 3: API-Football /standings
      if (
        (standings.length === 0 || (standings.some((r) => r.played > 0) && standings.every((r) => r.gf === 0 && r.ga === 0))) &&
        apifMatch?.league?.id
      ) {
        const season = apifMatch.league.season ?? new Date().getUTCFullYear();
        const apifStResp = await fetchApiFootball<
          {
            league?: {
              standings?: {
                rank?: number;
                team?: { id?: number; name?: string; logo?: string };
                points?: number;
                all?: {
                  played?: number;
                  win?: number;
                  draw?: number;
                  lose?: number;
                  goals?: { for?: number; against?: number };
                };
              }[][];
            };
          }[]
        >(`/standings?league=${apifMatch.league.id}&season=${season}`, 5000);

        const apifTable = apifStResp?.[0]?.league?.standings?.[0] ?? [];
        if (apifTable.length > 0) {
          standings = apifTable.map((row, idx) => ({
            rank: row.rank ?? idx + 1,
            teamId: String(row.team?.id ?? idx + 1),
            teamName: row.team?.name ?? `Klub ${idx + 1}`,
            teamLogo: row.team?.logo ?? null,
            played: row.all?.played ?? 0,
            win: row.all?.win ?? 0,
            draw: row.all?.draw ?? 0,
            lose: row.all?.lose ?? 0,
            gf: row.all?.goals?.for ?? 0,
            ga: row.all?.goals?.against ?? 0,
            points: row.points ?? 0,
          }));
        }
      }

      // Prioritas 4: OpenFootball Public JSON (bebas limit, hitung langsung GF:GA & poin)
      const ofSlug = resolveOpenFootballSlug(resolvedSlug);
      if (
        ofSlug &&
        (standings.length === 0 || (standings.some((r) => r.played > 0) && standings.every((r) => r.gf === 0 && r.ga === 0)))
      ) {
        const ofTable = await computeOpenFootballStandings(ofSlug);
        if (ofTable.length > 0) {
          standings = ofTable;
          sourcesUsed.push('OpenFootball');
        }
      }

      // Prioritas 5: Summary standings inline jika masih kosong (dengan parsing string e.team)
      if (standings.length === 0 && rawSummaryEntries.length > 0) {
        standings = parseEspnStandingsEntries(rawSummaryEntries);
      }

      // Lengkapi logo tim Home/Away pada klasemen jika kosong
      standings = standings.map((r) => {
        if (!r.teamLogo) {
          if (namesLikelyMatch(r.teamName, resolvedHomeTeamName)) return { ...r, teamLogo: homeLogoHeader };
          if (namesLikelyMatch(r.teamName, resolvedAwayTeamName)) return { ...r, teamLogo: awayLogoHeader };
        }
        return r;
      });

      // H2H Multi-Source (API-Football + ESPN + OpenFootball lintas musim)
      const h2hMap = new Map<
        string,
        {
          id: string;
          wibDate: string;
          ts: number;
          competition: string;
          homeName: string;
          awayName: string;
          homeLogo: string | null;
          awayLogo: string | null;
          homeGoals: number;
          awayGoals: number;
        }
      >();

      for (const fx of apifH2HResp ?? []) {
        const st = fx.fixture?.status?.short ?? '';
        if (!['FT', 'AET', 'PEN'].includes(st)) continue;
        const hg = fx.goals?.home;
        const ag = fx.goals?.away;
        if (hg === null || hg === undefined || ag === null || ag === undefined) continue;
        const iso = fx.fixture?.date ?? new Date().toISOString();
        const wibDate = toWibDateString(iso);
        const hn = fx.teams?.home?.name ?? 'Home';
        const an = fx.teams?.away?.name ?? 'Away';
        const dedup = `${wibDate}_${normalizeTeamName(hn)}_${normalizeTeamName(an)}`;
        h2hMap.set(dedup, {
          id: String(fx.fixture?.id ?? iso),
          wibDate,
          ts: fx.fixture?.timestamp ?? Math.floor(new Date(iso).getTime() / 1000),
          competition: fx.league?.name ?? 'Head to Head',
          homeName: hn,
          awayName: an,
          homeLogo: fx.teams?.home?.logo ?? null,
          awayLogo: fx.teams?.away?.logo ?? null,
          homeGoals: hg,
          awayGoals: ag,
        });
      }

      const espnH2HEvents = [
        ...(typed.headToHeadGames?.flatMap((g) => g.events ?? []) ?? []),
        ...(typed.seasonseries?.flatMap((g) => g.events ?? []) ?? []),
      ];

      for (const ev of espnH2HEvents) {
        if (ev.id === eventId) continue;
        const comps = ev.competitors ?? [];
        if (comps.length < 2) continue;
        const hc = comps.find((c) => c.homeAway === 'home') ?? comps[0];
        const ac = comps.find((c) => c.homeAway === 'away') ?? comps[1];
        const hg = parseEspnScore(hc.score);
        const ag = parseEspnScore(ac.score);
        if (hg === null || ag === null) continue;
        const iso = ev.date ?? new Date().toISOString();
        const wibDate = toWibDateString(iso);
        const hn = hc.team?.displayName ?? 'Home';
        const an = ac.team?.displayName ?? 'Away';
        const dedup = `${wibDate}_${normalizeTeamName(hn)}_${normalizeTeamName(an)}`;
        if (!h2hMap.has(dedup)) {
          h2hMap.set(dedup, {
            id: ev.id ?? iso,
            wibDate,
            ts: Math.floor(new Date(iso).getTime() / 1000),
            competition: ev.competitionName ?? 'Head to Head',
            homeName: hn,
            awayName: an,
            homeLogo: hc.team?.logo || hc.team?.logos?.[0]?.href || null,
            awayLogo: ac.team?.logo || ac.team?.logos?.[0]?.href || null,
            homeGoals: hg,
            awayGoals: ag,
          });
        }
      }

      // Lapis 4 OpenFootball H2H lintas 3 musim (2026-27, 2025-26, 2024-25)
      if (h2hMap.size < 5 && resolvedHomeTeamName && resolvedAwayTeamName) {
        const todayYmd = new Date().toISOString().slice(0, 10);
        const slugsH2H = Array.from(
          new Set([ofSlug, 'cl', 'en.1', 'es.1', 'it.1', 'de.1', 'fr.1'].filter(Boolean) as string[])
        );
        for (const season of OPENFOOTBALL_SEASONS) {
          if (h2hMap.size >= 5) break;
          const lists = await mapInBatches(slugsH2H, 4, (sl) =>
            fetchOpenFootballSeasonMatches(season, sl)
          );
          for (const list of lists) {
            for (const m of list) {
              if (
                !m.team1 ||
                !m.team2 ||
                !m.date ||
                m.date >= todayYmd ||
                !Array.isArray(m.score?.ft) ||
                m.score!.ft!.length !== 2
              ) {
                continue;
              }
              const matchesPair =
                (namesLikelyMatch(m.team1, resolvedHomeTeamName) &&
                  namesLikelyMatch(m.team2, resolvedAwayTeamName)) ||
                (namesLikelyMatch(m.team1, resolvedAwayTeamName) &&
                  namesLikelyMatch(m.team2, resolvedHomeTeamName));
              if (!matchesPair) continue;

              const [hg, ag] = m.score!.ft!;
              const iso = `${m.date}T${m.time || '15:00'}:00Z`;
              const wibDate = toWibDateString(iso);
              const dedup = `${wibDate}_${normalizeTeamName(m.team1)}_${normalizeTeamName(m.team2)}`;
              if (!h2hMap.has(dedup)) {
                const hIsOrigHome = namesLikelyMatch(m.team1, resolvedHomeTeamName);
                h2hMap.set(dedup, {
                  id: `of_h2h_${m.date}_${normalizeTeamName(m.team1)}`,
                  wibDate,
                  ts: Math.floor(new Date(iso).getTime() / 1000),
                  competition: m.leagueName || 'Head to Head',
                  homeName: m.team1,
                  awayName: m.team2,
                  homeLogo: hIsOrigHome ? homeLogoHeader : awayLogoHeader,
                  awayLogo: hIsOrigHome ? awayLogoHeader : homeLogoHeader,
                  homeGoals: hg,
                  awayGoals: ag,
                });
              }
            }
          }
        }
      }

      const h2hMatches = Array.from(h2hMap.values())
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 5)
        .map(({ ts: _ts, ...rest }) => rest);

      // 5 Laga Terakhir Home & Away (ESPN lastFiveGames + Schedule + TheSportsDB + 21d Scan)
      const espnSeedHome = parseEspnLastFiveArray(
        typed.lastFiveGames?.find(
          (l) =>
            l.team?.id === resolvedHomeTeamId ||
            namesLikelyMatch(l.team?.displayName ?? '', resolvedHomeTeamName)
        ),
        resolvedHomeTeamName,
        homeLogoHeader
      );
      const espnSeedAway = parseEspnLastFiveArray(
        typed.lastFiveGames?.find(
          (l) =>
            l.team?.id === resolvedAwayTeamId ||
            namesLikelyMatch(l.team?.displayName ?? '', resolvedAwayTeamName)
        ),
        resolvedAwayTeamName,
        awayLogoHeader
      );

      const [homeLast5, awayLast5] = await Promise.all([
        resolvedHomeTeamId || resolvedHomeTeamName
          ? collectTeamLast5History(
              resolvedSlug,
              resolvedHomeTeamId,
              resolvedHomeTeamName,
              homeLogoHeader,
              espnSeedHome,
              sdbHome?.lastMatches ?? []
            )
          : Promise.resolve([]),
        resolvedAwayTeamId || resolvedAwayTeamName
          ? collectTeamLast5History(
              resolvedSlug,
              resolvedAwayTeamId,
              resolvedAwayTeamName,
              awayLogoHeader,
              espnSeedAway,
              sdbAway?.lastMatches ?? []
            )
          : Promise.resolve([]),
      ]);

      const odds = typed.pickcenter?.[0] ?? null;
      const resultPayload = {
        eventId,
        leagueSlug: resolvedSlug,
        matchStats,
        statsByPeriod,
        keyEvents,
        substitutions,
        homeLineup,
        awayLineup,
        injuries,
        standings,
        h2hMatches,
        homeLast5,
        awayLast5,
        odds: odds
          ? {
              details: odds.details ?? null,
              overUnder: typeof odds.overUnder === 'number' ? odds.overUnder : null,
              spread: typeof odds.spread === 'number' ? odds.spread : null,
              homeMoneyLine: odds.homeTeamOdds?.moneyLine ?? null,
              awayMoneyLine: odds.awayTeamOdds?.moneyLine ?? null,
            }
          : null,
        sourcesUsed,
        fetchedAt: Date.now(),
      };

      SUMMARY_CACHE.set(cacheKey, {
        expiresAt: Date.now() + 3 * 60 * 1000,
        data: resultPayload,
      });

      res.json(resultPayload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memuat summary pertandingan';
      res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code.replace(
          /let wsTransport = createWebSocketModuleRunnerTransport\([\s\S]*?\}\);/,
          'let wsTransport = { connect: async () => {}, disconnect: async () => {}, send: () => {} };'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output tidak ditemukan.');
      }
  if (!process.env.VERCEL) {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`VIP GHRESYA server running on http://0.0.0.0:${PORT}`);
    });
  }
  return app;
}

await initBlobPersistence();
const app = await startServer();
export default app;
          
