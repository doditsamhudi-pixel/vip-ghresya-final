import { useState } from 'react';
import type { LineupPlayer, TeamLineup } from '../types/app';

interface PitchFormationViewProps {
  homeName: string;
  awayName: string;
  homeLineup: TeamLineup;
  awayLineup: TeamLineup;
}

function getShortSurname(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return name;
  return parts[parts.length - 1];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Susun pemain starter menjadi baris-baris taktis dari GK -> garis depan.
 * Memprioritaskan `grid` ("row:col" dari API-Football), lalu `formation`,
 * dan fallback terstruktur berdasarkan posisi GK / DF / MF / FW + formationPlace.
 */
function buildFormationRows(
  starters: LineupPlayer[],
  formation: string | null,
  reverseRows: boolean
): LineupPlayer[][] {
  if (!starters || starters.length === 0) return [];

  // 1. Cek jika mayoritas starter memiliki koordinat grid API-Football ("1:1", "2:3", ...)
  const withGrid = starters.filter((p) => p.grid && /^\d+:\d+$/.test(p.grid));
  if (withGrid.length >= Math.min(8, starters.length)) {
    const rowMap = new Map<number, { col: number; player: LineupPlayer }[]>();
    for (const p of starters) {
      if (p.grid && /^\d+:\d+$/.test(p.grid)) {
        const [r, c] = p.grid.split(':').map(Number);
        const list = rowMap.get(r) ?? [];
        list.push({ col: c, player: p });
        rowMap.set(r, list);
      } else {
        const fallbackRow = p.pos === 'GK' ? 1 : p.pos === 'DF' ? 2 : p.pos === 'MF' ? 3 : 4;
        const list = rowMap.get(fallbackRow) ?? [];
        list.push({ col: 99, player: p });
        rowMap.set(fallbackRow, list);
      }
    }
    const sortedRows = Array.from(rowMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, arr]) => arr.sort((a, b) => a.col - b.col).map((x) => x.player));
    return reverseRows ? [...sortedRows].reverse() : sortedRows;
  }

  // 2. Urutkan starter menurut posisi + formationPlace agar rapi
  const posRank: Record<LineupPlayer['pos'], number> = { GK: 0, DF: 1, MF: 2, FW: 3 };
  const sorted = [...starters].sort((a, b) => {
    const rDiff = posRank[a.pos] - posRank[b.pos];
    if (rDiff !== 0) return rDiff;
    return (a.formationPlace ?? 99) - (b.formationPlace ?? 99);
  });

  // 3. Jika ada string formasi valid misal "4-2-3-1" atau "5-3-2", bagi persis per baris
  const formNums = (formation ?? '')
    .split(/[^0-9]+/)
    .map((n) => parseInt(n, 10))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 6);

  const outfieldSum = formNums.reduce((s, n) => s + n, 0);
  if (formNums.length >= 2 && outfieldSum === sorted.length - 1) {
    const gk = sorted[0];
    const outfield = sorted.slice(1);
    const rows: LineupPlayer[][] = [[gk]];
    let cursor = 0;
    for (const count of formNums) {
      rows.push(outfield.slice(cursor, cursor + count));
      cursor += count;
    }
    return reverseRows ? [...rows].reverse() : rows;
  }

  // 4. Fallback grouping berdasarkan GK / DF / MF / FW
  const gkRow = sorted.filter((p) => p.pos === 'GK');
  const dfRow = sorted.filter((p) => p.pos === 'DF');
  const mfRow = sorted.filter((p) => p.pos === 'MF');
  const fwRow = sorted.filter((p) => p.pos === 'FW');

  const rows = [gkRow, dfRow, mfRow, fwRow].filter((r) => r.length > 0);
  return reverseRows ? [...rows].reverse() : rows;
}

function PitchPlayerNode({
  player,
  side,
  teamColor,
}: {
  player: LineupPlayer;
  side: 'home' | 'away';
  teamColor?: string;
}) {
  const [imgErr, setImgErr] = useState(false);
  const defaultColor = side === 'home' ? '#10B981' : '#3B82F6';
  const effectiveColor =
    teamColor && /^#[0-9A-Fa-f]{3,8}$/.test(teamColor) ? teamColor : defaultColor;

  return (
    <div className="flex flex-col items-center w-14 sm:w-16 shrink-0 select-none">
      <div className="relative">
        {/* Avatar lingkaran dengan foto pemain atau nomor/inisial */}
        <div
          className="h-9 w-9 sm:h-10 sm:w-10 rounded-full border-2 overflow-hidden flex items-center justify-center shadow-lg bg-[#07090C]"
          style={{ borderColor: effectiveColor }}
        >
          {player.photo && !imgErr ? (
            <img
              src={player.photo}
              alt={player.name}
              referrerPolicy="no-referrer"
              onError={() => setImgErr(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <span
              className="font-mono text-[10px] font-extrabold"
              style={{ color: effectiveColor }}
            >
              {player.number ?? getInitials(player.name)}
            </span>
          )}
        </div>

        {/* Nomor punggung mini di sudut kiri bawah */}
        {player.number !== null && (
          <span className="absolute -bottom-1 -left-1 min-w-[16px] h-4 px-1 rounded-full bg-[#07090C] border border-[#2B3748] font-mono text-[9px] font-extrabold text-[#F4F5F6] flex items-center justify-center">
            {player.number}
          </span>
        )}

        {/* Indikator Gol / Assist / Kartu / Sub */}
        {(player.goals ?? 0) > 0 && (
          <span className="absolute -top-1 -right-1 px-1 h-4 rounded-full bg-[#10B981] text-[#04120B] font-mono text-[9px] font-black flex items-center justify-center shadow">
            ⚽{player.goals && player.goals > 1 ? player.goals : ''}
          </span>
        )}

        {(player.redCards ?? 0) > 0 ? (
          <span className="absolute -top-1 -left-1 h-3.5 w-2.5 rounded-[2px] bg-[#EF4444] border border-black/60 shadow" />
        ) : (player.yellowCards ?? 0) > 0 ? (
          <span className="absolute -top-1 -left-1 h-3.5 w-2.5 rounded-[2px] bg-[#FACC15] border border-black/60 shadow" />
        ) : null}

        {player.subbedOut && (
          <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-[#EF4444] text-white font-mono text-[9px] font-black flex items-center justify-center shadow">
            ↓
          </span>
        )}

        {player.rating && (
          <span className="absolute -right-3 top-3 px-1 rounded bg-[#10B981] text-[#04120B] font-mono text-[8px] font-black">
            {player.rating}
          </span>
        )}
      </div>

      <span className="mt-1 px-1.5 py-0.5 rounded bg-[#07090C]/85 text-[10px] font-semibold text-[#F4F5F6] leading-none truncate max-w-[66px] text-center shadow">
        {player.isCaptain ? '(C) ' : ''}
        {getShortSurname(player.name)}
      </span>
    </div>
  );
}

export function PitchFormationView({
  homeName,
  awayName,
  homeLineup,
  awayLineup,
}: PitchFormationViewProps) {
  const homeRows = buildFormationRows(homeLineup.starters, homeLineup.formation, false);
  const awayRows = buildFormationRows(awayLineup.starters, awayLineup.formation, true);

  if (homeRows.length === 0 && awayRows.length === 0) return null;

  return (
    <div className="rounded-2xl overflow-hidden border border-[#1E2631] bg-[#0B2618]">
      {/* Header Formasi Atas (Home) */}
      <div className="px-4 py-2 bg-[#0B0F14]/90 border-b border-white/10 flex items-center justify-between text-xs">
        <span className="font-display font-bold text-[#10B981] truncate">
          {homeName}
        </span>
        <span className="font-mono font-extrabold text-[#F4F5F6] bg-[#10B981]/15 border border-[#10B981]/35 px-2 py-0.5 rounded">
          {homeLineup.formation || 'XI Awal'}
        </span>
      </div>

      {/* Area Lapangan Hijau */}
      <div className="relative w-full py-4 px-2 sm:px-4 bg-gradient-to-b from-[#0E3B23] via-[#114529] to-[#0E3B23]">
        {/* Garis Lapangan SVG */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none opacity-30"
          viewBox="0 0 400 640"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect
            x="10"
            y="10"
            width="380"
            height="620"
            fill="none"
            stroke="#E5E7EB"
            strokeWidth="2"
          />
          {/* Garis Tengah & Lingkaran Tengah */}
          <line x1="10" y1="320" x2="390" y2="320" stroke="#E5E7EB" strokeWidth="2" />
          <circle cx="200" cy="320" r="48" fill="none" stroke="#E5E7EB" strokeWidth="2" />
          <circle cx="200" cy="320" r="3" fill="#E5E7EB" />
          {/* Kotak Penalti Atas (Home) */}
          <rect x="95" y="10" width="210" height="84" fill="none" stroke="#E5E7EB" strokeWidth="2" />
          <rect x="145" y="10" width="110" height="32" fill="none" stroke="#E5E7EB" strokeWidth="2" />
          {/* Kotak Penalti Bawah (Away) */}
          <rect x="95" y="546" width="210" height="84" fill="none" stroke="#E5E7EB" strokeWidth="2" />
          <rect x="145" y="598" width="110" height="32" fill="none" stroke="#E5E7EB" strokeWidth="2" />
        </svg>

        {/* Setengah Lapangan Atas: Home */}
        <div className="relative z-10 space-y-3 pb-4 border-b border-dashed border-white/15">
          {homeRows.map((row, idx) => (
            <div
              key={`home_row_${idx}`}
              className="flex items-center justify-around gap-1 sm:gap-2"
            >
              {row.map((p) => (
                <PitchPlayerNode
                  key={`h_${p.id}_${p.name}`}
                  player={p}
                  side="home"
                  teamColor={homeLineup.teamColor ?? undefined}
                />
              ))}
            </div>
          ))}
        </div>

        {/* Setengah Lapangan Bawah: Away */}
        <div className="relative z-10 space-y-3 pt-4">
          {awayRows.map((row, idx) => (
            <div
              key={`away_row_${idx}`}
              className="flex items-center justify-around gap-1 sm:gap-2"
            >
              {row.map((p) => (
                <PitchPlayerNode
                  key={`a_${p.id}_${p.name}`}
                  player={p}
                  side="away"
                  teamColor={awayLineup.teamColor ?? undefined}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Footer Formasi Bawah (Away) */}
      <div className="px-4 py-2 bg-[#0B0F14]/90 border-t border-white/10 flex items-center justify-between text-xs">
        <span className="font-display font-bold text-[#3B82F6] truncate">
          {awayName}
        </span>
        <span className="font-mono font-extrabold text-[#F4F5F6] bg-[#3B82F6]/15 border border-[#3B82F6]/35 px-2 py-0.5 rounded">
          {awayLineup.formation || 'XI Awal'}
        </span>
      </div>
    </div>
  );
}
