import { useState } from 'react';
import { getTeamInitials } from '../utils/clubMedia';

interface ClubCrestProps {
  name: string;
  logo?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  barcaGlow?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<ClubCrestProps['size']>, string> = {
  xs: 'h-5 w-5 text-[8px]',
  sm: 'h-6 w-6 text-[9px]',
  md: 'h-8 w-8 text-[10px]',
  lg: 'h-12 w-12 text-xs',
  xl: 'h-24 w-24 sm:h-28 sm:w-28 text-base',
};

export function ClubCrest({
  name,
  logo,
  size = 'sm',
  barcaGlow = false,
  className = '',
}: ClubCrestProps) {
  const [failed, setFailed] = useState(false);

  if (!logo || failed) {
    return (
      <span
        aria-label={name}
        className={`inline-flex items-center justify-center rounded-full bg-[#131A23] border border-[#263140] font-mono font-bold text-[#E5E7EB] shrink-0 select-none ${SIZE_MAP[size]} ${className}`}
      >
        {getTeamInitials(name)}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full shrink-0 overflow-hidden ${
        barcaGlow
          ? 'bg-white/10 p-1.5 ring-2 ring-[#10B981]/60 shadow-[0_0_24px_rgba(16,185,129,0.35)]'
          : 'bg-white/90 p-0.5 border border-white/20'
      } ${SIZE_MAP[size]} ${className}`}
    >
      <img
        src={logo}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </span>
  );
}
