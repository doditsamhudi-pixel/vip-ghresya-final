import { CalendarDays, Radio, Sparkles } from 'lucide-react';
import type { MainTab } from '../types/app';

interface BottomNavProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  liveCount: number;
  bojalSignalCount: number;
}

export function BottomNav({
  activeTab,
  onSelectTab,
  liveCount,
  bojalSignalCount,
}: BottomNavProps) {
  const tabs: {
    id: MainTab;
    label: string;
    icon: typeof CalendarDays;
    badge?: string;
    badgeAccent?: 'red' | 'green';
  }[] = [
    {
      id: 'jadwal',
      label: 'JADWAL',
      icon: CalendarDays,
    },
    {
      id: 'live_radar',
      label: 'LIVE RADAR',
      icon: Radio,
      badge: bojalSignalCount > 0 ? `${bojalSignalCount}` : liveCount > 0 ? `${liveCount}` : undefined,
      badgeAccent: bojalSignalCount > 0 ? 'green' : 'red',
    },
    {
      id: 'auto_bill',
      label: 'AUTO BILL',
      icon: Sparkles,
    },
  ];

  return (
    <nav
      aria-label="Navigasi Utama VIP GHRESYA"
      className="fixed bottom-0 inset-x-0 z-30 bg-[#0B0F14]/95 backdrop-blur-md border-t border-[#1E2631]"
    >
      <div className="w-full grid grid-cols-3 h-16">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] cursor-pointer transition-colors ${
                active
                  ? 'text-[#10B981] bg-[#10B981]/5'
                  : 'text-[#9CA3AF] hover:text-[#F4F5F6]'
              }`}
            >
              {active && (
                <span className="absolute top-0 inset-x-6 h-0.5 bg-[#10B981] rounded-b-full" />
              )}

              <div className="relative flex items-center justify-center">
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                {tab.badge && (
                  <span
                    className={`absolute -top-1.5 -right-3 px-1.5 min-w-[16px] h-4 rounded-full font-mono text-[9px] font-extrabold flex items-center justify-center ${
                      tab.badgeAccent === 'green'
                        ? 'bg-[#10B981] text-[#04120B]'
                        : 'bg-[#EF4444] text-white'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </div>

              <span className="font-display text-[11px] font-extrabold tracking-wide">
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
