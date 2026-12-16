import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sliders,
  Smartphone,
  Snowflake,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  adminAddApiKey,
  adminChangePin,
  adminClearAllCaches,
  adminClearLogs,
  adminCreateCode,
  adminDeleteApiKey,
  adminDeleteCode,
  adminFetchApiKeys,
  adminFetchCodes,
  adminFetchHealth,
  adminFetchOwnerLock,
  adminFetchSystemSettingsAndLogs,
  adminPruneBlockedApiKeys,
  adminResetOwnerLock,
  adminTestHealthConnections,
  adminUpdateCode,
  adminUpdateSystemSettings,
  clearAdminToken,
  getOrCreateDeviceId,
  hasAdminToken,
  loginAdminWithPin,
} from '../services/vipAuth';
import type {
  AdminVipRecord,
  ApiKeyPoolStatus,
  CacheStatsInfo,
  DataLayerHealth,
  OwnerLockInfo,
  SystemLogEntry,
  SystemSettings,
  VipDurationType,
} from '../types/app';
import { formatWibTime } from '../utils/wib';

interface AdminPanelModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type AdminTab = 'users' | 'apikeys' | 'layers' | 'settings';

export function AdminPanelModal({ isOpen, onClose }: AdminPanelModalProps) {
  const [unlocked, setUnlocked] = useState<boolean>(hasAdminToken);
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Tab 1: Users
  const [codes, setCodes] = useState<AdminVipRecord[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [memberLabel, setMemberLabel] = useState('');
  const [durationType, setDurationType] = useState<VipDurationType>('7D');
  const [customDays, setCustomDays] = useState('0');
  const [customHours, setCustomHours] = useState('12');
  const [customDateTime, setCustomDateTime] = useState('');
  const [extendingCode, setExtendingCode] = useState<string | null>(null);
  const [extDays, setExtDays] = useState('7');
  const [extHours, setExtHours] = useState('0');

  // Tab 2: API Keys
  const [apiPool, setApiPool] = useState<ApiKeyPoolStatus | null>(null);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [pruningKeys, setPruningKeys] = useState(false);

  // Tab 3: Data Layers & Cache
  const [layers, setLayers] = useState<DataLayerHealth[]>([]);
  const [cacheStats, setCacheStats] = useState<CacheStatsInfo | null>(null);
  const [testingHealth, setTestingHealth] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  // Tab 4: Settings & Logs
  const [settings, setSettings] = useState<SystemSettings>({
    bojalMaxMinute: 78,
    bojalHtMaxMinute: 35,
  });
  const [logs, setLogs] = useState<SystemLogEntry[]>([]);
  const [ownerLock, setOwnerLock] = useState<OwnerLockInfo | null>(null);
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');

  const currentDeviceId = getOrCreateDeviceId();

  const setFeedback = (type: 'ok' | 'err', text: string) => {
    setActionMsg({ type, text });
    setTimeout(() => {
      setActionMsg((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const loadAllData = useCallback(async () => {
    setLoading(true);
    try {
      const [codesData, poolData, healthData, setLogsData, lockData] = await Promise.all([
        adminFetchCodes().catch(() => []),
        adminFetchApiKeys().catch(() => null),
        adminFetchHealth().catch(() => null),
        adminFetchSystemSettingsAndLogs().catch(() => null),
        adminFetchOwnerLock().catch(() => null),
      ]);

      setCodes(codesData);
      if (poolData) setApiPool(poolData);
      if (healthData) {
        setLayers(healthData.layers);
        setCacheStats(healthData.cache);
      }
      if (setLogsData) {
        setSettings(setLogsData.settings);
        setLogs(setLogsData.logs);
      }
      if (lockData) setOwnerLock(lockData);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal memuat data admin.');
      setUnlocked(false);
      clearAdminToken();
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && unlocked) {
      void loadAllData();
    }
  }, [isOpen, unlocked, loadAllData]);

  if (!isOpen) return null;

  // Master PIN Submit
  const handlePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPinError(null);
    setLoading(true);
    const res = await loginAdminWithPin(pinInput);
    setLoading(false);
    if (!res.ok) {
      setPinError(res.error || 'Master PIN salah.');
      return;
    }
    setPinInput('');
    setUnlocked(true);
    if (res.ownerLock) setOwnerLock(res.ownerLock);
    await loadAllData();
  };

  // Tab 1 Handlers: Users
  const handleCreateCode = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await adminCreateCode({
        code: manualCode.trim() || undefined,
        label: memberLabel.trim() || 'Member VIP',
        durationType,
        customDays: Number(customDays) || 0,
        customHours: Number(customHours) || 0,
        customExpiresAt: customDateTime || undefined,
      });
      setManualCode('');
      setMemberLabel('');
      setFeedback('ok', `Kode ${created.code} berhasil dibuat.`);
      const updated = await adminFetchCodes();
      setCodes(updated);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal membuat kode.');
    }
  };

  const handleQuickExtend = async (code: string, preset: VipDurationType) => {
    try {
      await adminUpdateCode(code, { extendDurationType: preset });
      setFeedback('ok', `Masa aktif ${code} diperpanjang (${preset}).`);
      const updated = await adminFetchCodes();
      setCodes(updated);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal memperpanjang.');
    }
  };

  const handleCustomExtend = async (code: string) => {
    try {
      await adminUpdateCode(code, {
        extendDurationType: 'CUSTOM',
        customDays: Number(extDays) || 0,
        customHours: Number(extHours) || 0,
      });
      setExtendingCode(null);
      setFeedback('ok', `Masa aktif ${code} diperpanjang (+${extDays}h ${extHours}j).`);
      const updated = await adminFetchCodes();
      setCodes(updated);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal memperpanjang.');
    }
  };

  const handleToggleFreeze = async (rec: AdminVipRecord) => {
    try {
      await adminUpdateCode(rec.code, { frozen: !rec.frozen });
      setFeedback(
        'ok',
        rec.frozen ? `Kode ${rec.code} diaktifkan kembali.` : `Kode ${rec.code} dibekukan.`
      );
      const updated = await adminFetchCodes();
      setCodes(updated);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal mengubah status.');
    }
  };

  const handleResetDevice = async (code: string) => {
    try {
      await adminUpdateCode(code, { resetDevice: true });
      setFeedback('ok', `Device lock ${code} direset. Member dapat login dari perangkat baru.`);
      const updated = await adminFetchCodes();
      setCodes(updated);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal reset device.');
    }
  };

  const handleDeleteCode = async (code: string) => {
    try {
      await adminDeleteCode(code);
      setFeedback('ok', `Akses ${code} dicabut & dihapus.`);
      const updated = await adminFetchCodes();
      setCodes(updated);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal menghapus kode.');
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1500);
    } catch {
      // Ignore
    }
  };

  // Tab 2 Handlers: API Keys
  const handleAddApiKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!newKeyInput.trim()) return;
    try {
      const updatedPool = await adminAddApiKey(newKeyInput.trim());
      setApiPool(updatedPool);
      setNewKeyInput('');
      setFeedback('ok', 'API Key baru berhasil didaftarkan ke pool.');
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal mendaftarkan API Key.');
    }
  };

  const handleDeleteApiKey = async (idx: number) => {
    try {
      const updatedPool = await adminDeleteApiKey(idx);
      setApiPool(updatedPool);
      setFeedback('ok', `Key slot #${idx} dihapus dari pool.`);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal menghapus API Key.');
    }
  };

  const handlePruneBlockedApiKeys = async () => {
    setPruningKeys(true);
    try {
      const res = await adminPruneBlockedApiKeys();
      setApiPool(res.pool);
      setFeedback(
        'ok',
        res.removedCount > 0
          ? `${res.removedCount} API Key terblokir berhasil dihapus.`
          : 'Semua API Key di pool aktif dan tidak ada yang terblokir.'
      );
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal membersihkan key terblokir.');
    } finally {
      setPruningKeys(false);
    }
  };

  // Tab 3 Handlers: Layers & Cache
  const handleTestHealth = async () => {
    setTestingHealth(true);
    try {
      const res = await adminTestHealthConnections();
      setLayers(res.layers);
      setCacheStats(res.cache);
      setFeedback('ok', 'Pengujian koneksi 5-lapis selesai.');
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal menguji koneksi.');
    } finally {
      setTestingHealth(false);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const res = await adminClearAllCaches();
      setFeedback('ok', `Berhasil membersihkan ${res.cleared} entri cache.`);
      const health = await adminFetchHealth();
      setLayers(health.layers);
      setCacheStats(health.cache);
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal membersihkan cache.');
    } finally {
      setClearingCache(false);
    }
  };

  // Tab 4 Handlers: Settings & Logs
  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const updated = await adminUpdateSystemSettings(settings);
      setSettings(updated);
      setFeedback('ok', 'Pengaturan batas menit BOJAL berhasil disimpan.');
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    }
  };

  const handleResetOwnerDevice = async () => {
    try {
      await adminResetOwnerLock();
      const lock = await adminFetchOwnerLock();
      setOwnerLock(lock);
      setFeedback('ok', 'Kunci perangkat Owner berhasil direset.');
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal reset kunci perangkat.');
    }
  };

  const handleChangePin = async (e: FormEvent) => {
    e.preventDefault();
    if (newPinInput !== confirmPinInput) {
      setFeedback('err', 'Konfirmasi PIN baru tidak cocok.');
      return;
    }
    try {
      const res = await adminChangePin(currentPinInput, newPinInput);
      if (!res.ok) {
        setFeedback('err', res.error || 'Gagal mengubah PIN.');
        return;
      }
      setCurrentPinInput('');
      setNewPinInput('');
      setConfirmPinInput('');
      setFeedback('ok', 'Master PIN Admin baru berhasil disimpan.');
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal mengubah PIN.');
    }
  };

  const handleClearLogs = async () => {
    try {
      await adminClearLogs();
      setLogs([]);
      setFeedback('ok', 'Catatan log aktivitas sistem dibersihkan.');
    } catch (err) {
      setFeedback('err', err instanceof Error ? err.message : 'Gagal membersihkan log.');
    }
  };

  // Helper remaining format
  const formatRemaining = (exp: number | null, isFrozen: boolean) => {
    if (isFrozen) return 'Dibekukan';
    if (exp === null) return 'Permanen';
    const diff = exp - Date.now();
    if (diff <= 0) return 'Kadaluarsa';
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    if (days > 0) return `${days}h ${hours}j lagi`;
    if (hours > 0) return `${hours}j ${mins}m lagi`;
    return `${mins}m lagi`;
  };

  const filteredCodes = codes.filter(
    (c) =>
      c.code.toLowerCase().includes(userSearch.toLowerCase()) ||
      c.label.toLowerCase().includes(userSearch.toLowerCase()) ||
      (c.deviceId && c.deviceId.toLowerCase().includes(userSearch.toLowerCase()))
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-0 sm:p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Owner Command Center VIP GHRESYA"
    >
      <div className="w-full h-dvh sm:h-auto sm:max-h-[94dvh] sm:max-w-4xl bg-[#0B0F14] sm:rounded-2xl border-0 sm:border border-[#1E2631] flex flex-col overflow-hidden shadow-2xl">
        {/* Header Utama Owner Command Center */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#1E2631] bg-[#0D1218] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#0B291E] to-[#10B981]/25 border border-[#10B981]/50 flex items-center justify-center shadow-md">
              <ShieldCheck className="h-5 w-5 text-[#10B981]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-black tracking-wide text-[#F4F5F6]">
                  OWNER COMMAND CENTER
                </h2>
                <span className="font-mono text-[10px] font-extrabold px-2 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/35">
                  VIP GHRESYA
                </span>
              </div>
              <p className="font-mono text-[10px] text-[#9CA3AF]">
                Device ID: <span className="text-[#F4F5F6]">{currentDeviceId}</span>
                {ownerLock?.locked && (
                  <span className="ml-1.5 text-[#10B981]">
                    {ownerLock.isCurrentDeviceOwner ? '• Owner Terikat' : '• Perangkat Lain'}
                  </span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Command Center"
            className="h-9 w-9 rounded-xl bg-[#131A23] border border-[#1E2631] flex items-center justify-center text-[#9CA3AF] hover:text-[#F4F5F6] cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Feedback Bar */}
        {actionMsg && (
          <div
            className={`px-4 py-2 text-xs font-medium flex items-center gap-2 border-b transition-colors ${
              actionMsg.type === 'ok'
                ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]'
                : 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#EF4444]'
            }`}
          >
            {actionMsg.type === 'ok' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">{actionMsg.text}</span>
          </div>
        )}

        {/* 4-Tab Navigation Bar */}
        {unlocked && (
          <div className="flex border-b border-[#1E2631] bg-[#07090C] overflow-x-auto scrollbar-none">
            {[
              { id: 'users', label: 'User & Akses', icon: Users, count: codes.length },
              {
                id: 'apikeys',
                label: 'Pool API Key',
                icon: KeyRound,
                badge: apiPool ? `${apiPool.totalUsed}/${apiPool.totalLimit}` : '100/hari',
              },
              {
                id: 'layers',
                label: '5 Sumber Data',
                icon: Layers,
                badge: layers.length > 0 ? `${layers.length} Lapis` : '5 Lapis',
              },
              { id: 'settings', label: 'Pengaturan & Log', icon: Sliders },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as AdminTab)}
                  className={`flex items-center gap-2 px-3.5 py-2.5 font-display text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer transition-all ${
                    isActive
                      ? 'border-[#10B981] text-[#10B981] bg-[#10B981]/10'
                      : 'border-transparent text-[#9CA3AF] hover:text-[#F4F5F6] hover:bg-[#131A23]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-[#131A23] border border-[#1E2631] text-[#D1D5DB]">
                      {tab.badge}
                    </span>
                  )}
                  {tab.count !== undefined && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#10B981]/20 text-[#10B981]">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {!unlocked ? (
            /* PIN Screen */
            <div className="max-w-sm mx-auto py-10 space-y-5 text-center">
              <div className="h-16 w-16 mx-auto rounded-2xl bg-gradient-to-br from-[#10B981]/20 to-[#07090C] border-2 border-[#10B981]/50 flex items-center justify-center shadow-lg">
                <Shield className="h-8 w-8 text-[#10B981]" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-display text-lg font-black text-[#F4F5F6]">
                  Akses Terkunci: Pemilik Tunggal
                </h3>
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  Masukkan Master PIN Admin (<span className="text-[#10B981]">GHRESYA2026</span>)
                  untuk mengelola aplikasi. Perangkat pertama akan terikat permanen.
                </p>
              </div>

              <form onSubmit={handlePinSubmit} className="space-y-3 pt-2">
                <input
                  type="password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Master PIN Admin"
                  autoFocus
                  className="w-full h-12 rounded-xl bg-[#07090C] border border-[#1E2631] px-4 font-mono text-sm text-center text-[#F4F5F6] tracking-widest focus:outline-none focus:border-[#10B981]"
                />
                {pinError && (
                  <p className="text-xs text-[#EF4444] font-medium leading-relaxed">{pinError}</p>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120B] font-display font-black text-sm cursor-pointer shadow-lg disabled:opacity-50"
                >
                  {loading ? 'Memverifikasi...' : 'Buka Command Center'}
                </button>
              </form>

              {pinError && pinError.includes('Device') && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleResetOwnerDevice}
                    className="text-xs font-bold text-[#F59E0B] hover:underline cursor-pointer"
                  >
                    Reset Device Lock Owner (Ganti Perangkat)
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* TAB 1: USER & AKSES */}
              {activeTab === 'users' && (
                <div className="space-y-4">
                  {/* Summary Cards */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-3 text-center">
                      <p className="font-mono text-xl font-black text-[#F4F5F6]">{codes.length}</p>
                      <p className="text-[10px] text-[#9CA3AF] uppercase font-bold">Total Member</p>
                    </div>
                    <div className="rounded-xl bg-[#0D1218] border border-[#10B981]/30 p-3 text-center">
                      <p className="font-mono text-xl font-black text-[#10B981]">
                        {
                          codes.filter(
                            (c) =>
                              !c.frozen && (c.expiresAt === null || c.expiresAt > Date.now())
                          ).length
                        }
                      </p>
                      <p className="text-[10px] text-[#10B981] uppercase font-bold">Aktif</p>
                    </div>
                    <div className="rounded-xl bg-[#0D1218] border border-[#EF4444]/30 p-3 text-center">
                      <p className="font-mono text-xl font-black text-[#EF4444]">
                        {
                          codes.filter(
                            (c) => c.frozen || (c.expiresAt !== null && c.expiresAt <= Date.now())
                          ).length
                        }
                      </p>
                      <p className="text-[10px] text-[#EF4444] uppercase font-bold">Kadaluarsa</p>
                    </div>
                  </div>

                  {/* Form Buat Kode Akses */}
                  <form
                    onSubmit={handleCreateCode}
                    className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3.5 shadow-sm"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-sm font-black text-[#F4F5F6] flex items-center gap-1.5">
                        <Plus className="h-4 w-4 text-[#10B981]" />
                        <span>Buat Kode Akses VIP Baru</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => void loadAllData()}
                        className="text-xs text-[#10B981] flex items-center gap-1 cursor-pointer hover:underline"
                      >
                        <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                        <span>Sinkron</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-[#9CA3AF] mb-1 font-semibold">
                          Kode Akses (Kosongkan = Acak Otomatis)
                        </label>
                        <input
                          type="text"
                          value={manualCode}
                          onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                          placeholder="Misal: VIP-GHRESYA-01"
                          className="w-full h-10 rounded-xl bg-[#07090C] border border-[#1E2631] px-3 font-mono text-xs text-[#F4F5F6] focus:outline-none focus:border-[#10B981]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#9CA3AF] mb-1 font-semibold">
                          Nama Member / Catatan
                        </label>
                        <input
                          type="text"
                          value={memberLabel}
                          onChange={(e) => setMemberLabel(e.target.value)}
                          placeholder="Misal: Member Dani (Jakarta)"
                          className="w-full h-10 rounded-xl bg-[#07090C] border border-[#1E2631] px-3 text-xs text-[#F4F5F6] focus:outline-none focus:border-[#10B981]"
                        />
                      </div>
                    </div>

                    {/* Presets Durasi */}
                    <div>
                      <span className="block text-[11px] text-[#9CA3AF] mb-1.5 font-semibold">
                        Durasi Akses
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {(['1D', '7D', '30D', 'PERMANEN', 'CUSTOM'] as VipDurationType[]).map(
                          (dt) => (
                            <button
                              key={dt}
                              type="button"
                              onClick={() => setDurationType(dt)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border cursor-pointer transition-colors ${
                                durationType === dt
                                  ? 'bg-[#10B981] border-[#10B981] text-[#04120B]'
                                  : 'bg-[#07090C] border-[#1E2631] text-[#D1D5DB] hover:border-[#10B981]/50'
                              }`}
                            >
                              {dt === '1D'
                                ? '1 Hari'
                                : dt === '7D'
                                  ? '7 Hari'
                                  : dt === '30D'
                                    ? '30 Hari'
                                    : dt === 'PERMANEN'
                                      ? 'Permanen'
                                      : 'Custom'}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {durationType === 'CUSTOM' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 bg-[#07090C] p-3 rounded-xl border border-[#1E2631]">
                        <div>
                          <label className="block text-[10px] text-[#9CA3AF] mb-1">
                            Jumlah Hari
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={customDays}
                            onChange={(e) => setCustomDays(e.target.value)}
                            className="w-full h-9 rounded-lg bg-[#0B0F14] border border-[#1E2631] px-3 font-mono text-xs text-[#F4F5F6]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-[#9CA3AF] mb-1">
                            Jumlah Jam
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={customHours}
                            onChange={(e) => setCustomHours(e.target.value)}
                            className="w-full h-9 rounded-lg bg-[#0B0F14] border border-[#1E2631] px-3 font-mono text-xs text-[#F4F5F6]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-[#9CA3AF] mb-1">
                            Atau Pilih Tanggal
                          </label>
                          <input
                            type="datetime-local"
                            value={customDateTime}
                            onChange={(e) => setCustomDateTime(e.target.value)}
                            className="w-full h-9 rounded-lg bg-[#0B0F14] border border-[#1E2631] px-2 font-mono text-[10px] text-[#F4F5F6]"
                          />
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full sm:w-auto px-5 h-10 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120B] font-display font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{manualCode.trim() ? 'Buat Kode Manual' : 'Generate Kode Acak'}</span>
                    </button>
                  </form>

                  {/* Filter Pencarian & List User */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Cari kode, nama member, atau device..."
                        className="flex-1 h-9 rounded-xl bg-[#0D1218] border border-[#1E2631] px-3 text-xs text-[#F4F5F6] focus:outline-none focus:border-[#10B981]"
                      />
                      <span className="font-mono text-xs text-[#9CA3AF] shrink-0">
                        {filteredCodes.length} member
                      </span>
                    </div>

                    {filteredCodes.length === 0 ? (
                      <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-6 text-center text-xs text-[#6B7280]">
                        Tidak ada kode VIP yang sesuai pencarian.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {filteredCodes.map((rec) => {
                          const isExpired = rec.expiresAt !== null && Date.now() > rec.expiresAt;
                          const statusLabel = rec.frozen
                            ? 'DIBEKUKAN'
                            : isExpired
                              ? 'KADALUARSA'
                              : 'AKTIF';
                          const remainingText = formatRemaining(rec.expiresAt, rec.frozen);

                          return (
                            <div
                              key={rec.code}
                              className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-3.5 space-y-3"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono text-sm font-black text-[#F4F5F6]">
                                      {rec.code}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => void copyCode(rec.code)}
                                      className="p-1 rounded bg-[#131A23] text-[#9CA3AF] hover:text-[#10B981] cursor-pointer"
                                      title="Salin Kode"
                                    >
                                      {copiedCode === rec.code ? (
                                        <Check className="h-3.5 w-3.5 text-[#10B981]" />
                                      ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                    <span
                                      className={`font-mono text-[9px] font-extrabold px-2 py-0.5 rounded ${
                                        statusLabel === 'AKTIF'
                                          ? 'bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30'
                                          : statusLabel === 'DIBEKUKAN'
                                            ? 'bg-[#3B82F6]/15 text-[#3B82F6] border border-[#3B82F6]/30'
                                            : 'bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/30'
                                      }`}
                                    >
                                      {statusLabel}
                                    </span>
                                  </div>
                                  <p className="text-xs text-[#D1D5DB] mt-0.5">{rec.label}</p>
                                </div>

                                <div className="text-right font-mono text-[11px]">
                                  <p className="text-[#10B981] font-bold flex items-center justify-end gap-1">
                                    <Clock className="h-3 w-3" />
                                    <span>{remainingText}</span>
                                  </p>
                                  <p className="text-[10px] text-[#6B7280] flex items-center justify-end gap-1 mt-0.5">
                                    <Smartphone className="h-3 w-3" />
                                    <span>{rec.deviceId ?? 'Belum Terikat HP'}</span>
                                  </p>
                                </div>
                              </div>

                              {/* Aksi Cepat Admin */}
                              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#1E2631]">
                                <span className="text-[10px] text-[#6B7280] mr-1">Perpanjang:</span>
                                <button
                                  type="button"
                                  onClick={() => void handleQuickExtend(rec.code, '1D')}
                                  className="px-2 py-1 rounded-lg bg-[#131A23] hover:bg-[#1B2430] border border-[#1E2631] font-mono text-[10px] text-[#D1D5DB] cursor-pointer"
                                >
                                  +1D
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleQuickExtend(rec.code, '7D')}
                                  className="px-2 py-1 rounded-lg bg-[#131A23] hover:bg-[#1B2430] border border-[#1E2631] font-mono text-[10px] text-[#D1D5DB] cursor-pointer"
                                >
                                  +7D
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleQuickExtend(rec.code, '30D')}
                                  className="px-2 py-1 rounded-lg bg-[#131A23] hover:bg-[#1B2430] border border-[#1E2631] font-mono text-[10px] text-[#D1D5DB] cursor-pointer"
                                >
                                  +30D
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExtendingCode(extendingCode === rec.code ? null : rec.code)
                                  }
                                  className="px-2 py-1 rounded-lg bg-[#131A23] hover:bg-[#1B2430] border border-[#1E2631] font-mono text-[10px] text-[#10B981] cursor-pointer"
                                >
                                  Custom
                                </button>

                                {rec.deviceId && (
                                  <button
                                    type="button"
                                    onClick={() => void handleResetDevice(rec.code)}
                                    className="px-2 py-1 rounded-lg bg-[#131A23] hover:bg-[#1B2430] border border-[#1E2631] text-[10px] text-[#F59E0B] font-semibold cursor-pointer"
                                    title="Lepaskan kaitan device agar member bisa login di HP baru"
                                  >
                                    Reset HP
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => void handleToggleFreeze(rec)}
                                  className="px-2 py-1 rounded-lg bg-[#131A23] hover:bg-[#1B2430] border border-[#1E2631] text-[10px] text-[#3B82F6] flex items-center gap-1 cursor-pointer"
                                >
                                  <Snowflake className="h-3 w-3" />
                                  <span>{rec.frozen ? 'Aktifkan' : 'Bekukan'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCode(rec.code)}
                                  className="ml-auto px-2 py-1 rounded-lg bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/35 text-[10px] text-[#EF4444] flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  <span>Cabut</span>
                                </button>
                              </div>

                              {/* Form Custom Extend Bar */}
                              {extendingCode === rec.code && (
                                <div className="flex flex-wrap items-center gap-2 pt-2 bg-[#07090C] p-2.5 rounded-lg border border-[#1E2631]">
                                  <span className="text-[10px] text-[#9CA3AF]">Tambah:</span>
                                  <input
                                    type="number"
                                    min={0}
                                    value={extDays}
                                    onChange={(e) => setExtDays(e.target.value)}
                                    className="w-16 h-7 rounded bg-[#0B0F14] border border-[#1E2631] px-2 font-mono text-xs text-[#F4F5F6]"
                                  />
                                  <span className="text-[10px] text-[#9CA3AF]">hari</span>
                                  <input
                                    type="number"
                                    min={0}
                                    value={extHours}
                                    onChange={(e) => setExtHours(e.target.value)}
                                    className="w-16 h-7 rounded bg-[#0B0F14] border border-[#1E2631] px-2 font-mono text-xs text-[#F4F5F6]"
                                  />
                                  <span className="text-[10px] text-[#9CA3AF]">jam</span>
                                  <button
                                    type="button"
                                    onClick={() => void handleCustomExtend(rec.code)}
                                    className="px-3 h-7 rounded bg-[#10B981] text-[#04120B] font-bold text-xs cursor-pointer ml-auto"
                                  >
                                    Terapkan
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: KUOTA & 8 API KEY POOL */}
              {activeTab === 'apikeys' && (
                <div className="space-y-4">
                  {/* Kuota Ringkasan */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-3 text-center">
                      <p className="font-mono text-lg font-black text-[#F4F5F6]">
                        {apiPool?.totalLimit ?? 800}
                      </p>
                      <p className="text-[10px] text-[#9CA3AF] uppercase font-bold">
                        Total Kuota / Hari
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#0D1218] border border-[#10B981]/30 p-3 text-center">
                      <p className="font-mono text-lg font-black text-[#10B981]">
                        {apiPool?.totalUsed ?? 0}
                      </p>
                      <p className="text-[10px] text-[#10B981] uppercase font-bold">
                        Terpakai Hari Ini
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#0D1218] border border-[#3B82F6]/30 p-3 text-center">
                      <p className="font-mono text-lg font-black text-[#3B82F6]">
                        {apiPool?.totalRemaining ?? 800}
                      </p>
                      <p className="text-[10px] text-[#3B82F6] uppercase font-bold">Sisa Kuota</p>
                    </div>
                    <div className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-3 text-center">
                      <p className="font-mono text-sm font-bold text-[#F59E0B]">
                        {apiPool?.nextResetWib ?? '07:00 WIB'}
                      </p>
                      <p className="text-[10px] text-[#9CA3AF] uppercase font-bold">Reset Kuota</p>
                    </div>
                  </div>

                  {/* Form Tambah API Key */}
                  <form
                    onSubmit={handleAddApiKey}
                    className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3"
                  >
                    <h3 className="font-display text-sm font-black text-[#F4F5F6] flex items-center gap-1.5">
                      <KeyRound className="h-4 w-4 text-[#10B981]" />
                      <span>Tambah API-Football Key Baru</span>
                    </h3>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">
                      Tambahkan key baru dari HP tanpa perlu deploy ulang. Tiap key otomatis
                      menambahkan +100 request/hari ke rotasi.
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newKeyInput}
                        onChange={(e) => setNewKeyInput(e.target.value.trim())}
                        placeholder="Paste API-Football Key (32 digit hex)..."
                        className="flex-1 h-10 rounded-xl bg-[#07090C] border border-[#1E2631] px-3 font-mono text-xs text-[#F4F5F6] focus:outline-none focus:border-[#10B981]"
                      />
                      <button
                        type="submit"
                        className="px-4 h-10 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120B] font-display font-black text-xs cursor-pointer shrink-0"
                      >
                        Tambah Key
                      </button>
                    </div>
                  </form>

                  {/* Daftar Slot Key */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9CA3AF]">
                      <span>Daftar Slot Key ({apiPool?.slots.length ?? 0} Aktif)</span>
                      <button
                        type="button"
                        onClick={() => void handlePruneBlockedApiKeys()}
                        disabled={pruningKeys}
                        className="px-2.5 py-1 rounded-lg bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/35 text-[11px] font-bold text-[#EF4444] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${pruningKeys ? 'animate-spin' : ''}`} />
                        <span>{pruningKeys ? 'Memeriksa...' : 'Cek & Hapus Key Terblokir'}</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      {apiPool?.slots.map((slot) => {
                        const pct = Math.min(100, Math.round((slot.used / slot.limit) * 100));
                        return (
                          <div
                            key={`slot_${slot.index}`}
                            className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-black text-[#10B981]">
                                  #{slot.index}
                                </span>
                                <span className="font-mono text-xs text-[#F4F5F6]">
                                  {slot.maskedKey}
                                </span>
                                <span
                                  className={`font-mono text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                    slot.status === 'ACTIVE'
                                      ? 'bg-[#10B981]/15 text-[#10B981]'
                                      : slot.status === 'LIMIT_EXHAUSTED'
                                        ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                                        : 'bg-[#EF4444]/15 text-[#EF4444]'
                                  }`}
                                >
                                  {slot.status}
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs text-[#D1D5DB]">
                                  {slot.used}/{slot.limit}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteApiKey(slot.index)}
                                  className="p-1.5 rounded-lg bg-[#EF4444]/10 hover:bg-[#EF4444]/20 text-[#EF4444] cursor-pointer"
                                  title="Hapus Key"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>

                            {/* Meter Bar */}
                            <div className="h-1.5 w-full rounded-full bg-[#07090C] overflow-hidden">
                              <div
                                className={`h-full transition-all ${
                                  pct >= 90
                                    ? 'bg-[#EF4444]'
                                    : pct >= 70
                                      ? 'bg-[#F59E0B]'
                                      : 'bg-[#10B981]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>

                            {slot.lastError && (
                              <p className="text-[10px] text-[#EF4444] truncate">
                                Terakhir: {slot.lastError}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: STATUS 5 SUMBER DATA (5-LAYER HEALTH MONITOR) */}
              {activeTab === 'layers' && (
                <div className="space-y-4">
                  {/* Actions Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-black text-[#F4F5F6]">
                        5-Layer Multi-Source Data Architecture
                      </h3>
                      <p className="text-xs text-[#9CA3AF]">
                        Sistem anti-kosong &amp; hemat kuota lintas 5 provider data sepak bola.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleTestHealth}
                        disabled={testingHealth}
                        className="px-3 h-9 rounded-xl bg-[#131A23] hover:bg-[#1B2430] border border-[#1E2631] text-xs font-bold text-[#10B981] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Activity className={`h-3.5 w-3.5 ${testingHealth ? 'animate-spin' : ''}`} />
                        <span>{testingHealth ? 'Menguji...' : 'Uji Koneksi'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleClearCache}
                        disabled={clearingCache}
                        className="px-3 h-9 rounded-xl bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/35 text-xs font-bold text-[#EF4444] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className={`h-3.5 w-3.5 ${clearingCache ? 'animate-spin' : ''}`} />
                        <span>{clearingCache ? 'Membersihkan...' : 'Bersihkan Cache'}</span>
                      </button>
                    </div>
                  </div>

                  {/* 5-Layer Cards */}
                  <div className="space-y-2.5">
                    {layers.map((layer) => (
                      <div
                        key={layer.id}
                        className="rounded-xl bg-[#0D1218] border border-[#1E2631] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-display text-sm font-bold text-[#F4F5F6]">
                              {layer.name}
                            </span>
                            <span
                              className={`font-mono text-[9px] font-black px-2 py-0.5 rounded ${
                                layer.status === 'OK'
                                  ? 'bg-[#10B981]/15 text-[#10B981]'
                                  : layer.status === 'DEGRADED'
                                    ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                                    : 'bg-[#EF4444]/15 text-[#EF4444]'
                              }`}
                            >
                              {layer.status}
                            </span>
                          </div>

                          {layer.latencyMs !== null && (
                            <span className="font-mono text-xs font-bold text-[#10B981]">
                              {layer.latencyMs} ms
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#9CA3AF] leading-relaxed">{layer.detail}</p>
                      </div>
                    ))}
                  </div>

                  {/* Cache Stats */}
                  {cacheStats && (
                    <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-2.5">
                      <h4 className="font-display text-xs font-black uppercase text-[#9CA3AF] tracking-wider flex items-center gap-1.5">
                        <Database className="h-3.5 w-3.5 text-[#10B981]" />
                        <span>Statistik Cache Memori Aktif</span>
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs text-center">
                        <div className="p-2 rounded-lg bg-[#07090C] border border-[#1E2631]">
                          <p className="font-bold text-[#F4F5F6]">{cacheStats.scheduleEntries}</p>
                          <p className="text-[9px] text-[#9CA3AF]">Jadwal</p>
                        </div>
                        <div className="p-2 rounded-lg bg-[#07090C] border border-[#1E2631]">
                          <p className="font-bold text-[#F4F5F6]">{cacheStats.liveEntries}</p>
                          <p className="text-[9px] text-[#9CA3AF]">Live Stats</p>
                        </div>
                        <div className="p-2 rounded-lg bg-[#07090C] border border-[#1E2631]">
                          <p className="font-bold text-[#F4F5F6]">{cacheStats.summaryEntries}</p>
                          <p className="text-[9px] text-[#9CA3AF]">Summary</p>
                        </div>
                        <div className="p-2 rounded-lg bg-[#07090C] border border-[#1E2631]">
                          <p className="font-bold text-[#F4F5F6]">{cacheStats.standingsEntries}</p>
                          <p className="text-[9px] text-[#9CA3AF]">Klasemen</p>
                        </div>
                        <div className="p-2 rounded-lg bg-[#07090C] border border-[#1E2631]">
                          <p className="font-bold text-[#F4F5F6]">
                            {cacheStats.openFootballEntries}
                          </p>
                          <p className="text-[9px] text-[#9CA3AF]">OpenFootball</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: PENGATURAN SISTEM & LOG */}
              {activeTab === 'settings' && (
                <div className="space-y-4">
                  {/* Form Batas Menit BOJAL */}
                  <form
                    onSubmit={handleSaveSettings}
                    className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3.5"
                  >
                    <h3 className="font-display text-sm font-black text-[#F4F5F6] flex items-center gap-1.5">
                      <Sliders className="h-4 w-4 text-[#10B981]" />
                      <span>Pengaturan Batas Menit Sinyal BOJAL Live</span>
                    </h3>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">
                      Sinyal baru dilarang keras muncul jika menit pertandingan telah mencapai atau
                      melewati batas ini.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label className="text-[#D1D5DB] font-semibold">
                            Batas Maksimal FT (Full Time)
                          </label>
                          <span className="font-mono font-bold text-[#10B981]">
                            {settings.bojalMaxMinute}&apos;
                          </span>
                        </div>
                        <input
                          type="range"
                          min={60}
                          max={85}
                          value={settings.bojalMaxMinute}
                          onChange={(e) =>
                            setSettings({ ...settings, bojalMaxMinute: Number(e.target.value) })
                          }
                          className="w-full accent-[#10B981] cursor-pointer"
                        />
                        <p className="text-[10px] text-[#6B7280]">
                          Default 78&apos; (Maksimal sinyal muncul di menit 77&apos;).
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label className="text-[#D1D5DB] font-semibold">
                            Batas Maksimal Babak 1 (HT)
                          </label>
                          <span className="font-mono font-bold text-[#10B981]">
                            {settings.bojalHtMaxMinute}&apos;
                          </span>
                        </div>
                        <input
                          type="range"
                          min={25}
                          max={42}
                          value={settings.bojalHtMaxMinute}
                          onChange={(e) =>
                            setSettings({ ...settings, bojalHtMaxMinute: Number(e.target.value) })
                          }
                          className="w-full accent-[#10B981] cursor-pointer"
                        />
                        <p className="text-[10px] text-[#6B7280]">
                          Default 35&apos; (Maksimal sinyal HT muncul di menit 35&apos;).
                        </p>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="px-5 h-9 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120B] font-display font-black text-xs cursor-pointer shadow-md"
                    >
                      Simpan Batas Menit
                    </button>
                  </form>

                  {/* Owner Device Lock Management */}
                  <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3">
                    <h3 className="font-display text-sm font-black text-[#F4F5F6] flex items-center gap-1.5">
                      <Smartphone className="h-4 w-4 text-[#10B981]" />
                      <span>Status Kunci Perangkat Pemilik (Single-Device Lock)</span>
                    </h3>
                    <div className="p-3 rounded-xl bg-[#07090C] border border-[#1E2631] space-y-1 text-xs">
                      <p className="text-[#D1D5DB]">
                        Device ID Terkunci:{' '}
                        <span className="font-mono font-bold text-[#10B981]">
                          {ownerLock?.ownerDeviceId ?? 'Belum Ada'}
                        </span>
                      </p>
                      <p className="text-[#9CA3AF]">
                        Device Anda Saat Ini:{' '}
                        <span className="font-mono text-[#F4F5F6]">{currentDeviceId}</span>{' '}
                        {ownerLock?.isCurrentDeviceOwner && (
                          <span className="text-[#10B981] font-bold">(Cocok / Sah)</span>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetOwnerDevice}
                      className="px-4 h-9 rounded-xl bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border border-[#F59E0B]/40 text-[#F59E0B] font-bold text-xs cursor-pointer"
                    >
                      Reset Device Lock Owner (Ganti HP)
                    </button>
                  </div>

                  {/* Form Ubah Master PIN Admin */}
                  <form
                    onSubmit={handleChangePin}
                    className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3"
                  >
                    <h3 className="font-display text-sm font-black text-[#F4F5F6] flex items-center gap-1.5">
                      <KeyRound className="h-4 w-4 text-[#10B981]" />
                      <span>Ubah Master PIN Admin</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="password"
                        value={currentPinInput}
                        onChange={(e) => setCurrentPinInput(e.target.value)}
                        placeholder="PIN Saat Ini"
                        className="h-10 rounded-xl bg-[#07090C] border border-[#1E2631] px-3 font-mono text-xs text-[#F4F5F6]"
                      />
                      <input
                        type="password"
                        value={newPinInput}
                        onChange={(e) => setNewPinInput(e.target.value)}
                        placeholder="PIN Baru"
                        className="h-10 rounded-xl bg-[#07090C] border border-[#1E2631] px-3 font-mono text-xs text-[#F4F5F6]"
                      />
                      <input
                        type="password"
                        value={confirmPinInput}
                        onChange={(e) => setConfirmPinInput(e.target.value)}
                        placeholder="Ulangi PIN Baru"
                        className="h-10 rounded-xl bg-[#07090C] border border-[#1E2631] px-3 font-mono text-xs text-[#F4F5F6]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 h-9 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120B] font-display font-black text-xs cursor-pointer shadow-md"
                    >
                      Simpan PIN Baru
                    </button>
                  </form>

                  {/* Catatan Log Aktivitas Sistem */}
                  <div className="rounded-2xl bg-[#0D1218] border border-[#1E2631] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-sm font-black text-[#F4F5F6] flex items-center gap-1.5">
                        <Activity className="h-4 w-4 text-[#10B981]" />
                        <span>Catatan Log Aktivitas Sistem ({logs.length})</span>
                      </h3>
                      <button
                        type="button"
                        onClick={handleClearLogs}
                        className="text-xs text-[#EF4444] hover:underline cursor-pointer"
                      >
                        Bersihkan Log
                      </button>
                    </div>

                    <div className="max-h-60 overflow-y-auto space-y-1.5 font-mono text-xs pr-1">
                      {logs.length === 0 ? (
                        <p className="text-xs text-[#6B7280]">Belum ada aktivitas tercatat.</p>
                      ) : (
                        logs.map((log) => (
                          <div
                            key={log.id}
                            className="p-2 rounded-lg bg-[#07090C] border border-[#1E2631] flex items-start gap-2"
                          >
                            <span className="text-[10px] text-[#6B7280] shrink-0">
                              {formatWibTime(new Date(log.timestamp).toISOString())}
                            </span>
                            <span
                              className={`text-[9px] font-bold px-1 rounded shrink-0 ${
                                log.level === 'INFO'
                                  ? 'bg-[#10B981]/15 text-[#10B981]'
                                  : log.level === 'WARN'
                                    ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                                    : 'bg-[#EF4444]/15 text-[#EF4444]'
                              }`}
                            >
                              {log.level}
                            </span>
                            <span className="text-[10px] text-[#9CA3AF] shrink-0">
                              [{log.source}]
                            </span>
                            <span className="text-[#D1D5DB] truncate flex-1">{log.message}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
