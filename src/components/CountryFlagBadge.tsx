import { useState } from 'react';
import { getCountryFlagUrl } from '../utils/clubMedia';

interface CountryFlagBadgeProps {
  country: string;
  size?: 'sm' | 'md';
}

export function CountryFlagBadge({ country, size = 'sm' }: CountryFlagBadgeProps) {
  const [failed, setFailed] = useState(false);
  const url = getCountryFlagUrl(country);
  const dim = size === 'md' ? 'h-5 w-7' : 'h-4 w-5';

  if (!url || failed) {
    return (
      <span className="inline-flex items-center justify-center px-1.5 h-4 rounded bg-[#18212C] border border-[#283445] font-mono text-[9px] font-bold uppercase text-[#9CA3AF] shrink-0">
        {country.slice(0, 3).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={url}
      alt={country}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dim} rounded-[3px] object-cover border border-white/15 shrink-0`}
    />
  );
}
