import { useState } from 'react';
import { Clock, LogOut } from 'lucide-react';
import { BARCA_CREST_URL } from '../utils/clubMedia';
import type { VipAccessInfo } from '../types/app';
import { ClubCrest } from './ClubCrest';
import { PWAInstallButton } from './PWAInstallButton';

interface AppHeaderProps {
  access: VipAccessInfo;
  onOpenAdminSecret: () => void;
  onLogoutVip: () => void;
}

function formatVipRemaining(expiresAt: number | null): string {
  if (expiresAt === null) return 'PERMANEN';
  const diff = expiresAt - Date.now();
  if (diff <= 0) return 'EXPIRED';
  const hours = Math.floor(diff / (60 * 60 * 1000));
  if (hours >= 48) {
    const days = Math.ceil(hours / 24);
    return `${days} Hari`;
  }
  const mins = Math.floor((diff % (60 * 60 * 1000)) / (60 * 1000));
  return `${hours}j ${mins}m`;
}

export function AppHeader({
  access,
  onOpenAdminSecret,
  onLogoutVip,
}: AppHeaderProps) {
  const [tapCount, setTapCount] = useState(0);

  const handleBarcaTap = () => {
    const next = tapCount + 1;
    if (next >= 5) {
      setTapCount(0);
      onOpenAdminSecret();
    } else {
      setTapCount(next);
    }
  };

  return (
    <header className="w-full h-14 px-3 sm:px-5 border-b border-[#1E2631] bg-[#0B0F14]/95 backdrop-blur-md sticky top-0 z-30 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={handleBarcaTap}
          aria-label="Logo VIP GHRESYA"
          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full cursor-pointer focus:outline-none active:scale-95 transition-transform"
        >
          <ClubCrest name="FC Barcelona" logo={BARCA_CREST_URL} size="md" barcaGlow />
        </button>
        <div className="min-w-0">
          <span className="graffiti-header text-lg sm:text-xl leading-none block truncate">
            VIP GHRESYA
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <PWAInstallButton />
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#11161D] border border-[#1E2631]">
          <Clock className="h-3.5 w-3.5 text-[#10B981] shrink-0" />
          <div className="text-right leading-tight">
            <span className="block font-mono text-[10px] font-bold text-[#F4F5F6]">
              {access.code}
            </span>
            <span className="block font-mono text-[9px] text-[#10B981]">
              {formatVipRemaining(access.expiresAt)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogoutVip}
          aria-label="Keluar Kode VIP"
          title="Ganti Kode VIP"
          className="min-h-[38px] min-w-[38px] rounded-lg bg-[#11161D] hover:bg-[#19212B] border border-[#1E2631] flex items-center justify-center text-[#9CA3AF] hover:text-[#EF4444] cursor-pointer transition-colors"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
