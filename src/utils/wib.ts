import type { MatchItem } from '../types/app';

const WIB_TZ = 'Asia/Jakarta';

export function getWibDateString(offsetDays = 0): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: WIB_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const y = Number(parts.find((p) => p.type === 'year')?.value ?? '2026');
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? '01');
  const d = Number(parts.find((p) => p.type === 'day')?.value ?? '01');

  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatWibTime(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: WIB_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(isoDate));
  } catch {
    return '--:--';
  }
}

export function formatWibReadableDate(ymd: string): string {
  try {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: WIB_TZ,
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dt);
  } catch {
    return ymd;
  }
}

export function formatWibShortDate(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: WIB_TZ,
      day: '2-digit',
      month: 'short',
    }).format(new Date(isoDate));
  } catch {
    return isoDate.slice(5, 10);
  }
}

export function formatWibShortDateYear(isoOrYmd: string): string {
  try {
    const raw = isoOrYmd.trim();
    const dt = /^\d{4}-\d{2}-\d{2}$/.test(raw)
      ? new Date(`${raw}T12:00:00Z`)
      : new Date(raw);
    if (Number.isNaN(dt.getTime())) return raw;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: WIB_TZ,
      day: '2-digit',
      month: 'short',
      year: '2-digit',
    }).formatToParts(dt);
    const day = parts.find((p) => p.type === 'day')?.value ?? '';
    const month = parts.find((p) => p.type === 'month')?.value ?? '';
    const year = parts.find((p) => p.type === 'year')?.value ?? '';
    if (day && month && year) return `${day} ${month} ${year}`;
    return raw;
  } catch {
    return isoOrYmd;
  }
}

export function isActiveLiveMatch(match: MatchItem): boolean {
  const s = match.status.short;
  return (
    match.status.state === 'in' &&
    ['1H', 'HT', '2H', 'ET', 'LIVE'].includes(s)
  );
}

export function isFinishedMatch(match: MatchItem): boolean {
  const s = match.status.short;
  return match.status.state === 'post' || ['FT', 'AET', 'PEN', 'PST', 'CANC'].includes(s);
}
