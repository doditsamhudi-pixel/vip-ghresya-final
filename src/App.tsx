import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, CheckCircle2, Flame, Volume2, VolumeX, X } from 'lucide-react';
import stadiumHeroImg from './assets/images/stadium_night_hero_1797355245930.jpg';
import { AdminPanelModal } from './components/AdminPanelModal';
import { AppHeader } from './components/AppHeader';
import { AutoBillView } from './components/AutoBillView';
import { BottomNav } from './components/BottomNav';
import { LiveRadarView } from './components/LiveRadarView';
import { MatchAnalysisModal } from './components/MatchAnalysisModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ScheduleView } from './components/ScheduleView';
import { SplashScreen } from './components/SplashScreen';
import { VipGateScreen } from './components/VipGateScreen';
import { fetchLiveWorldMatches, fetchScheduleWib } from './services/espnApi';
import { checkActiveVipSession, clearVipSession, fetchPublicSystemConfig } from './services/vipAuth';
import type {
  BojalDailyRecord,
  BojalSignalEvaluation,
  MainTab,
  MatchItem,
  VipAccessInfo,
} from './types/app';
import {
  evaluateLiveBojalSignal,
  loadDailyBojalHistory,
  reconcileDailyHistory,
  saveDailyBojalHistory,
} from './utils/bojalEngine';
import {
  initRadarServiceWorker,
  playRadarTone,
  requestBrowserNotificationPermission,
  sendRadarBrowserNotification,
} from './utils/soundAndNotify';
import { barcaAnthem } from './utils/stadiumBgm';
import { getWibDateString } from './utils/wib';

interface ToastBanner {
  id: string;
  kind: 'SIGNAL' | 'GOAL' | 'WIN';
  title: string;
  body: string;
}

export default function App() {
  const [splashDone, setSplashDone] = useState(false);
  const [vipChecking, setVipChecking] = useState(true);
  const [vipAccess, setVipAccess] = useState<VipAccessInfo | null>(null);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [bgmMuted, setBgmMuted] = useState<boolean>(() => barcaAnthem.isMuted());

  const [activeTab, setActiveTab] = useState<MainTab>('jadwal');
  const [selectedMatch, setSelectedMatch] = useState<MatchItem | null>(null);

  const [todayMatches, setTodayMatches] = useState<MatchItem[]>([]);
  const [liveMatches, setLiveMatches] = useState<MatchItem[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveLastUpdated, setLiveLastUpdated] = useState<number | null>(null);

  const [bojalHistory, setBojalHistory] = useState<BojalDailyRecord[]>(() =>
    loadDailyBojalHistory()
  );
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    return Notification.permission === 'granted';
  });
  const [bojalConfig, setBojalConfig] = useState<{ bojalMaxMinute: number; bojalHtMaxMinute: number }>({
    bojalMaxMinute: 78,
    bojalHtMaxMinute: 35,
  });
  const [toast, setToast] = useState<ToastBanner | null>(null);

  const historyRef = useRef<BojalDailyRecord[]>(bojalHistory);
  historyRef.current = bojalHistory;

  useEffect(() => {
    barcaAnthem.start();
    const unlockAudio = () => barcaAnthem.start();
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  const pushToast = useCallback(
    (kind: ToastBanner['kind'], title: string, body: string) => {
      const id = `${kind}_${Date.now()}`;
      setToast({ id, kind, title, body });
      playRadarTone(kind);
      void sendRadarBrowserNotification(title, body);
      window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 6500);
    },
    []
  );

  useEffect(() => {
    initRadarServiceWorker();
    void fetchPublicSystemConfig().then(setBojalConfig);
  }, []);

  useEffect(() => {
    if (!adminOpen) {
      void fetchPublicSystemConfig().then(setBojalConfig);
    }
  }, [adminOpen]);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      const res = await checkActiveVipSession();
      if (cancelled) return;
      if (res.valid && res.access) {
        setVipAccess(res.access);
        const granted = await requestBrowserNotificationPermission();
        if (!cancelled) setNotifEnabled(granted);
      } else {
        setVipAccess(null);
        if (res.error) setGateNotice(res.error);
      }
      setVipChecking(false);
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!vipAccess) return;
    const interval = window.setInterval(async () => {
      const res = await checkActiveVipSession();
      if (!res.valid) {
        clearVipSession();
        setVipAccess(null);
        setGateNotice(res.error || 'Sesi VIP Anda telah berakhir atau dicabut Admin.');
      } else if (res.access) {
        setVipAccess(res.access);
      }
    }, 30 * 1000);
    return () => window.clearInterval(interval);
  }, [vipAccess]);

  const bojalSignals = useMemo<BojalSignalEvaluation[]>(() => {
    const list: BojalSignalEvaluation[] = [];
    for (const m of liveMatches) {
      const evalRes = evaluateLiveBojalSignal(
        m,
        bojalConfig.bojalMaxMinute,
        bojalConfig.bojalHtMaxMinute
      );
      if (evalRes) list.push(evalRes);
    }
    return list.sort((a, b) => b.score - a.score);
  }, [liveMatches, bojalConfig]);

  const pollLiveAndReconcile = useCallback(
    async (forceFresh = false) => {
      if (!vipAccess) return;
      setLiveLoading(true);
      try {
        const todayWib = getWibDateString(0);
        const [liveList, todaySched] = await Promise.all([
          fetchLiveWorldMatches(forceFresh),
          fetchScheduleWib(todayWib, false).catch(() => todayMatches),
        ]);

        setLiveMatches(liveList);
        if (todaySched.length > 0) setTodayMatches(todaySched);
        setLiveLastUpdated(Date.now());

        const baseHistory = loadDailyBojalHistory();
        const existingMap = new Map(baseHistory.map((r) => [r.matchId, r]));
        const nextHistory = [...baseHistory];

        for (const m of liveList) {
          const sig = evaluateLiveBojalSignal(
            m,
            bojalConfig.bojalMaxMinute,
            bojalConfig.bojalHtMaxMinute
          );
          if (sig && !existingMap.has(m.id)) {
            const newRec: BojalDailyRecord = {
              id: `bojal_${m.id}_${Date.now()}`,
              matchId: m.id,
              leagueName: m.league.name,
              homeName: m.home.name,
              awayName: m.away.name,
              tier: sig.tier,
              recommendation: sig.recommendation,
              marketKind: sig.marketKind,
              targetLine: sig.targetLine,
              targetSide: sig.targetSide,
              triggerMinute: m.status.elapsed ?? 1,
              initialHomeGoals: m.goals.home ?? 0,
              initialAwayGoals: m.goals.away ?? 0,
              initialCorners: m.liveStats
                ? m.liveStats.cornersHome + m.liveStats.cornersAway
                : 0,
              lastScore: `${m.goals.home ?? 0}-${m.goals.away ?? 0}`,
              status: 'PENDING',
              createdAt: Date.now(),
            };
            nextHistory.unshift(newRec);
            existingMap.set(m.id, newRec);

            pushToast(
              'SIGNAL',
              `SINYAL BOJAL (${sig.tier === 'BIG_BET' ? 'BIG BET' : 'MID BET'})`,
              `${m.home.shortName} vs ${m.away.shortName} (${m.status.elapsed ?? 1}') · ${sig.recommendation}`
            );
          }
        }

        const { records, newlyWon, goalScoredOnRadar } = reconcileDailyHistory(
          nextHistory,
          liveList,
          todaySched
        );
        saveDailyBojalHistory(records);
        setBojalHistory(records);

        if (newlyWon.length > 0) {
          const w = newlyWon[0];
          pushToast(
            'WIN',
            'BOJAL WIN ✅',
            `${w.homeName} vs ${w.awayName} · ${w.recommendation} TEMBUS (${w.lastScore})`
          );
        } else if (goalScoredOnRadar.length > 0) {
          const g = goalScoredOnRadar[0];
          pushToast(
            'GOAL',
            'GOL RADAR BOJAL ⚽',
            `${g.match.home.shortName} vs ${g.match.away.shortName} (${g.match.status.elapsed ?? 1}') · Skor ${g.scoreLabel}`
          );
        }
      } catch {
        // Silent retry
      } finally {
        setLiveLoading(false);
      }
    },
    [vipAccess, todayMatches, pushToast, bojalConfig]
  );

  useEffect(() => {
    if (!vipAccess) return;
    void pollLiveAndReconcile(false);
    const id = window.setInterval(() => {
      void pollLiveAndReconcile(true);
    }, 25 * 1000);
    return () => window.clearInterval(id);
  }, [vipAccess, pollLiveAndReconcile]);

  const handleEnableNotifications = async () => {
    const granted = await requestBrowserNotificationPermission();
    setNotifEnabled(granted);
    if (granted) {
      pushToast(
        'SIGNAL',
        'Notifikasi Radar BOJAL Aktif',
        'Suara dan notifikasi instan aktif untuk sinyal baru, gol radar, dan BOJAL WIN.'
      );
    }
  };
  const bgmButton = (
    <button
      type="button"
      onClick={() => setBgmMuted(barcaAnthem.toggleMute())}
      aria-label={bgmMuted ? 'Nyalakan Lagu Barca' : 'Matikan Lagu Barca'}
      title={bgmMuted ? 'Nyalakan Lagu Barca' : 'Matikan Lagu Barca'}
      className="fixed bottom-20 right-3.5 z-50 h-9 w-9 rounded-full bg-[#0D131C]/90 border border-[#004D98]/65 shadow-[0_0_15px_rgba(0,77,152,0.35)] flex items-center justify-center text-[#9CA3AF] hover:text-[#10B981] backdrop-blur-md cursor-pointer"
    >
      {bgmMuted ? (
        <VolumeX className="h-4 w-4 text-[#A50044]" />
      ) : (
        <Volume2 className="h-4 w-4 text-[#10B981]" />
      )}
    </button>
  );

  if (!splashDone) {
    return (
      <>
        <SplashScreen onComplete={() => setSplashDone(true)} />
        {bgmButton}
      </>
    );
  }

  if (vipChecking) {
    return (
      <div className="w-screen min-h-dvh bg-[#07090C] flex items-center justify-center text-xs font-mono text-[#9CA3AF]">
        Memeriksa akses perangkat VIP GHRESYA...
        {bgmButton}
      </div>
    );
  }

  if (!vipAccess) {
    return (
      <>
        <VipGateScreen
          initialNotice={gateNotice}
          onUnlocked={(access) => {
            setGateNotice(null);
            setVipAccess(access);
            void requestBrowserNotificationPermission().then((granted) => {
              setNotifEnabled(granted);
            });
          }}
          onOpenAdminSecret={() => setAdminOpen(true)}
        />
        <AdminPanelModal isOpen={adminOpen} onClose={() => setAdminOpen(false)} />
        {bgmButton}
      </>
    );
  }

  return (
    <div className="relative w-screen min-h-dvh bg-[#07090C] text-[#F4F5F6] flex flex-col">
      {/* Lapisan Tema FC Barcelona Halus (Camp Nou + Blaugrana Aura + Siluet Messi #10) */}
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <img
          src={stadiumHeroImg}
          alt=""
          className="w-full h-full object-cover opacity-[0.07] mix-blend-luminosity"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 12% 15%, rgba(0, 77, 152, 0.16), transparent 45%), radial-gradient(circle at 88% 82%, rgba(165, 0, 68, 0.14), transparent 45%)',
          }}
        />
        <svg
          viewBox="0 0 220 260"
          fill="none"
          className="absolute bottom-14 right-2 w-44 h-52 sm:w-56 sm:h-64 opacity-[0.06] text-[#38BDF8]"
        >
          <circle cx="110" cy="44" r="16" fill="currentColor" />
          <path
            d="M95 64 L125 64 L152 26 L164 34 L136 78 L132 136 L148 214 L130 218 L112 152 L94 218 L76 214 L92 136 L88 78 L60 34 L72 26 Z"
            fill="currentColor"
          />
          <text
            x="110"
            y="112"
            textAnchor="middle"
            fill="#07090C"
            fontSize="18"
            fontWeight="900"
            fontFamily="monospace"
          >
            10
          </text>
        </svg>
      </div>

      <AppHeader
        access={vipAccess}
        onOpenAdminSecret={() => setAdminOpen(true)}
        onLogoutVip={() => {
          clearVipSession();
          setVipAccess(null);
          setGateNotice(null);
        }}
      />

      {toast && (
        <div className="fixed top-16 inset-x-3 sm:left-auto sm:right-5 sm:w-96 z-50">
          <div
            className={`rounded-2xl border p-3.5 shadow-2xl flex items-start justify-between gap-2.5 backdrop-blur-md ${
              toast.kind === 'WIN'
                ? 'bg-[#072318]/95 border-[#10B981]'
                : toast.kind === 'GOAL'
                  ? 'bg-[#221906]/95 border-[#F59E0B]'
                  : 'bg-[#0D1622]/95 border-[#10B981]/70'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {toast.kind === 'WIN' ? (
                <CheckCircle2 className="h-5 w-5 text-[#10B981] shrink-0 mt-0.5" />
              ) : toast.kind === 'GOAL' ? (
                <Flame className="h-5 w-5 text-[#F59E0B] shrink-0 mt-0.5" />
              ) : (
                <BellRing className="h-5 w-5 text-[#10B981] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="font-display text-xs font-extrabold text-[#F4F5F6]">
                  {toast.title}
                </p>
                <p className="text-[11px] text-[#D1D5DB] leading-snug mt-0.5">
                  {toast.body}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Tutup notifikasi"
              className="p-1 text-[#9CA3AF] hover:text-[#F4F5F6] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="relative z-10 flex-1 w-full">
        {activeTab === 'jadwal' && (
          <ScheduleView
            onSelectMatch={setSelectedMatch}
            onScheduleLoaded={(ymd, list) => {
              if (ymd === getWibDateString(0)) {
                setTodayMatches(list);
              }
            }}
          />
        )}

        {activeTab === 'live_radar' && (
          <LiveRadarView
            liveMatches={liveMatches}
            bojalSignals={bojalSignals}
            bojalHistory={bojalHistory}
            loading={liveLoading}
            lastUpdated={liveLastUpdated}
            notifEnabled={notifEnabled}
            bojalMaxMinute={bojalConfig.bojalMaxMinute}
            bojalHtMaxMinute={bojalConfig.bojalHtMaxMinute}
            onEnableNotifications={() => void handleEnableNotifications()}
            onRefresh={() => void pollLiveAndReconcile(true)}
            onSelectMatch={setSelectedMatch}
          />
        )}

        {activeTab === 'auto_bill' && <AutoBillView todayMatches={todayMatches} />}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        liveCount={liveMatches.length}
        bojalSignalCount={bojalSignals.length}
      />

      <MatchAnalysisModal
        match={selectedMatch}
        onClose={() => setSelectedMatch(null)}
      />

      <AdminPanelModal isOpen={adminOpen} onClose={() => setAdminOpen(false)} />
      <OfflineIndicator />
      {bgmButton}
    </div>
  );
}
