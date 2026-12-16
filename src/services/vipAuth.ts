import type {
  AdminVipRecord,
  ApiKeyPoolStatus,
  CacheStatsInfo,
  DataLayerHealth,
  OwnerLockInfo,
  SystemLogEntry,
  SystemSettings,
  VipAccessInfo,
  VipDurationType,
} from '../types/app';

const DEVICE_ID_STORAGE = 'vip_ghresya_device_id_v1';
const SAVED_VIP_CODE_STORAGE = 'vip_ghresya_bound_code_v1';

// Bearer token disimpan strictly di JS memory (tidak di localStorage)
let memoryVipToken = '';
let memoryAdminToken = '';

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE);
    if (existing && existing.startsWith('DEV-')) return existing;
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const rand = (len: number) =>
      Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    const id = `DEV-${rand(4)}-${rand(4)}`;
    localStorage.setItem(DEVICE_ID_STORAGE, id);
    return id;
  } catch {
    return 'DEV-WEB-0001';
  }
}

export function getSavedVipCode(): string {
  try {
    return localStorage.getItem(SAVED_VIP_CODE_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveVipCodeLocally(code: string): void {
  try {
    if (code) {
      localStorage.setItem(SAVED_VIP_CODE_STORAGE, code.trim().toUpperCase());
    } else {
      localStorage.removeItem(SAVED_VIP_CODE_STORAGE);
    }
  } catch {
    // Ignore
  }
}

export function clearVipSession(): void {
  memoryVipToken = '';
  saveVipCodeLocally('');
}

export function hasAdminToken(): boolean {
  return Boolean(memoryAdminToken);
}

export function clearAdminToken(): void {
  memoryAdminToken = '';
}

function adminHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: `Bearer ${memoryAdminToken}`,
    'X-Device-Id': getOrCreateDeviceId(),
    ...extra,
  };
}

export async function verifyVipCodeWithDevice(
  code: string
): Promise<{ valid: boolean; access?: VipAccessInfo; error?: string }> {
  const deviceId = getOrCreateDeviceId();
  try {
    const res = await fetch('/api/vip/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code.trim().toUpperCase(), deviceId }),
    });
    const json = (await res.json()) as {
      valid?: boolean;
      token?: string;
      access?: VipAccessInfo;
      error?: string;
    };
    if (!res.ok || !json.valid || !json.token || !json.access) {
      return { valid: false, error: json.error || 'Kode VIP tidak valid.' };
    }
    memoryVipToken = json.token;
    saveVipCodeLocally(json.access.code);
    return { valid: true, access: json.access };
  } catch {
    return { valid: false, error: 'Gagal menghubungi server verifikasi.' };
  }
}

export async function checkActiveVipSession(): Promise<{
  valid: boolean;
  access?: VipAccessInfo;
  error?: string;
}> {
  const deviceId = getOrCreateDeviceId();
  if (memoryVipToken) {
    try {
      const res = await fetch(`/api/vip/session?deviceId=${encodeURIComponent(deviceId)}`, {
        headers: { Authorization: `Bearer ${memoryVipToken}` },
      });
      const json = (await res.json()) as {
        valid?: boolean;
        access?: VipAccessInfo;
        error?: string;
      };
      if (res.ok && json.valid && json.access) {
        return { valid: true, access: json.access };
      }
      memoryVipToken = '';
      return { valid: false, error: json.error };
    } catch {
      return { valid: false };
    }
  }

  const savedCode = getSavedVipCode();
  if (!savedCode) return { valid: false };
  const verified = await verifyVipCodeWithDevice(savedCode);
  if (!verified.valid) {
    saveVipCodeLocally('');
  }
  return verified;
}

export async function loginAdminWithPin(
  pin: string
): Promise<{ ok: boolean; error?: string; ownerLock?: OwnerLockInfo }> {
  const deviceId = getOrCreateDeviceId();
  try {
    const res = await fetch('/api/vip/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin, deviceId }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      token?: string;
      error?: string;
      ownerLock?: OwnerLockInfo;
    };
    if (!res.ok || !json.ok || !json.token) {
      return { ok: false, error: json.error || 'Master PIN Admin salah.' };
    }
    memoryAdminToken = json.token;
    return { ok: true, ownerLock: json.ownerLock };
  } catch {
    return { ok: false, error: 'Gagal verifikasi Master PIN Admin.' };
  }
}

export async function adminFetchCodes(): Promise<AdminVipRecord[]> {
  const res = await fetch('/api/vip/admin/codes', {
    headers: adminHeaders(),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error || 'Gagal memuat daftar kode VIP.');
  }
  const json = (await res.json()) as { codes?: AdminVipRecord[] };
  return json.codes ?? [];
}

export async function adminCreateCode(input: {
  code?: string;
  label?: string;
  durationType: VipDurationType;
  customDays?: number;
  customHours?: number;
  customExpiresAt?: string;
}): Promise<AdminVipRecord> {
  const res = await fetch('/api/vip/admin/codes', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(input),
  });
  const json = (await res.json()) as { record?: AdminVipRecord; error?: string };
  if (!res.ok || !json.record) {
    throw new Error(json.error || 'Gagal membuat kode VIP.');
  }
  return json.record;
}

export async function adminUpdateCode(
  code: string,
  updates: {
    frozen?: boolean;
    resetDevice?: boolean;
    label?: string;
    extendDurationType?: VipDurationType;
    customDays?: number;
    customHours?: number;
    customExpiresAt?: string;
  }
): Promise<AdminVipRecord> {
  const res = await fetch(`/api/vip/admin/codes/${encodeURIComponent(code)}`, {
    method: 'PATCH',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(updates),
  });
  const json = (await res.json()) as { record?: AdminVipRecord; error?: string };
  if (!res.ok || !json.record) {
    throw new Error(json.error || 'Gagal memperbarui kode VIP.');
  }
  return json.record;
}

export async function adminDeleteCode(code: string): Promise<void> {
  const res = await fetch(`/api/vip/admin/codes/${encodeURIComponent(code)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(json.error || 'Gagal menghapus kode VIP.');
  }
}

export async function adminChangePin(
  currentPin: string,
  newPin: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/vip/admin/change-pin', {
      method: 'POST',
      headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPin, newPin }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || 'Gagal mengubah PIN Admin.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Gagal menghubungi server saat mengubah PIN.' };
  }
}

export async function adminFetchOwnerLock(): Promise<OwnerLockInfo> {
  const res = await fetch('/api/vip/admin/owner-lock', {
    headers: adminHeaders(),
  });
  const json = (await res.json()) as OwnerLockInfo & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || 'Gagal memuat status kunci perangkat Owner.');
  }
  return json;
}

export async function adminResetOwnerLock(): Promise<void> {
  const res = await fetch('/api/vip/admin/reset-owner-device', {
    method: 'POST',
    headers: adminHeaders(),
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(json.error || 'Gagal mereset Device Lock Owner.');
  }
}

export async function adminFetchApiKeys(): Promise<ApiKeyPoolStatus> {
  const res = await fetch('/api/vip/admin/apif-keys', {
    headers: adminHeaders(),
  });
  const json = (await res.json()) as ApiKeyPoolStatus & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || 'Gagal memuat pool API Key.');
  }
  return json;
}

export async function adminAddApiKey(apiKey: string): Promise<ApiKeyPoolStatus> {
  const res = await fetch('/api/vip/admin/apif-keys', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ apiKey }),
  });
  const json = (await res.json()) as ApiKeyPoolStatus & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || 'Gagal menambahkan API Key.');
  }
  return json;
}

export async function adminDeleteApiKey(index: number): Promise<ApiKeyPoolStatus> {
  const res = await fetch(`/api/vip/admin/apif-keys/${index}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  const json = (await res.json()) as ApiKeyPoolStatus & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || 'Gagal menghapus API Key.');
  }
  return json;
}

export async function adminPruneBlockedApiKeys(): Promise<{
  removedCount: number;
  pool: ApiKeyPoolStatus;
}> {
  const res = await fetch('/api/vip/admin/apif-keys/prune-blocked', {
    method: 'POST',
    headers: adminHeaders(),
  });
  const json = (await res.json()) as {
    removedCount?: number;
    pool?: ApiKeyPoolStatus;
    error?: string;
  };
  if (!res.ok || !json.pool) {
    throw new Error(json.error || 'Gagal membersihkan API Key terblokir.');
  }
  return {
    removedCount: json.removedCount ?? 0,
    pool: json.pool,
  };
}

export async function adminFetchHealth(): Promise<{
  layers: DataLayerHealth[];
  cache: CacheStatsInfo;
}> {
  const res = await fetch('/api/vip/admin/health', {
    headers: adminHeaders(),
  });
  const json = (await res.json()) as {
    layers?: DataLayerHealth[];
    cache?: CacheStatsInfo;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(json.error || 'Gagal memuat status 5-lapis.');
  }
  return {
    layers: json.layers ?? [],
    cache: json.cache ?? {
      scheduleEntries: 0,
      liveEntries: 0,
      summaryEntries: 0,
      standingsEntries: 0,
      openFootballEntries: 0,
    },
  };
}

export async function adminTestHealthConnections(): Promise<{
  layers: DataLayerHealth[];
  cache: CacheStatsInfo;
}> {
  const res = await fetch('/api/vip/admin/health/test', {
    method: 'POST',
    headers: adminHeaders(),
  });
  const json = (await res.json()) as {
    layers?: DataLayerHealth[];
    cache?: CacheStatsInfo;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(json.error || 'Gagal menguji koneksi 5-lapis.');
  }
  return {
    layers: json.layers ?? [],
    cache: json.cache ?? {
      scheduleEntries: 0,
      liveEntries: 0,
      summaryEntries: 0,
      standingsEntries: 0,
      openFootballEntries: 0,
    },
  };
}

export async function adminClearAllCaches(): Promise<{ cleared: number }> {
  const res = await fetch('/api/vip/admin/cache/clear', {
    method: 'POST',
    headers: adminHeaders(),
  });
  const json = (await res.json()) as { cleared?: number; error?: string };
  if (!res.ok) {
    throw new Error(json.error || 'Gagal membersihkan cache.');
  }
  return { cleared: json.cleared ?? 0 };
}

export async function adminFetchSystemSettingsAndLogs(): Promise<{
  settings: SystemSettings;
  logs: SystemLogEntry[];
}> {
  const [setRes, logRes] = await Promise.all([
    fetch('/api/vip/admin/settings', { headers: adminHeaders() }),
    fetch('/api/vip/admin/logs', { headers: adminHeaders() }),
  ]);
  if (!setRes.ok || !logRes.ok) {
    throw new Error('Gagal memuat pengaturan & log sistem.');
  }
  const setJson = (await setRes.json()) as { settings: SystemSettings };
  const logJson = (await logRes.json()) as { logs: SystemLogEntry[] };
  return {
    settings: setJson.settings,
    logs: logJson.logs ?? [],
  };
}

export async function adminUpdateSystemSettings(
  updates: Partial<SystemSettings>
): Promise<SystemSettings> {
  const res = await fetch('/api/vip/admin/settings', {
    method: 'PATCH',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(updates),
  });
  const json = (await res.json()) as { settings?: SystemSettings; error?: string };
  if (!res.ok || !json.settings) {
    throw new Error(json.error || 'Gagal menyimpan pengaturan sistem.');
  }
  return json.settings;
}

export async function adminClearLogs(): Promise<void> {
  const res = await fetch('/api/vip/admin/logs', {
    method: 'DELETE',
    headers: adminHeaders(),
  });
  if (!res.ok) {
    throw new Error('Gagal membersihkan log sistem.');
  }
}

export async function fetchPublicSystemConfig(): Promise<SystemSettings> {
  try {
    const res = await fetch('/api/system/config');
    if (!res.ok) return { bojalMaxMinute: 78, bojalHtMaxMinute: 35 };
    const json = (await res.json()) as Partial<SystemSettings>;
    return {
      bojalMaxMinute: typeof json.bojalMaxMinute === 'number' ? json.bojalMaxMinute : 78,
      bojalHtMaxMinute: typeof json.bojalHtMaxMinute === 'number' ? json.bojalHtMaxMinute : 35,
    };
  } catch {
    return { bojalMaxMinute: 78, bojalHtMaxMinute: 35 };
  }
}
