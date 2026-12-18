import { list, put } from '@vercel/blob';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';

const app = express();
app.set('trust proxy', 1);
app.use(express.json());

const SESSION_SECRET = process.env.VIP_SESSION_SECRET || 'ghresya-vip-permanent-secret-2026';
const MASTER_PINS = [process.env.VIP_ADMIN_PIN?.trim(), '040708', 'GHRESYA2026'].filter(Boolean);

interface VipRecord {
  code: string;
  label: string;
  durationType: string;
  createdAt: number;
  expiresAt: number | null;
  deviceId: string | null;
  boundAt: number | null;
  lastUsedAt: number | null;
  frozen: boolean;
}

interface StoreState {
  ownerDeviceId: string | null;
  lockedAt: number | null;
  vips: VipRecord[];
  bojalMaxMinute: number;
  bojalHtMaxMinute: number;
}

const DEFAULT_STATE: StoreState = {
  ownerDeviceId: null,
  lockedAt: null,
  vips: [],
  bojalMaxMinute: 78,
  bojalHtMaxMinute: 35,
};

async function readStore(): Promise<StoreState> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return { ...DEFAULT_STATE };
  try {
    const { blobs } = await list({ prefix: 'vip-data/state.json' });
    const found = blobs.find((b) => b.pathname === 'vip-data/state.json');
    if (!found) return { ...DEFAULT_STATE };
    const res = await fetch(`${found.url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return { ...DEFAULT_STATE };
    const data = (await res.json()) as Partial<StoreState>;
    return {
      ownerDeviceId: data.ownerDeviceId ?? null,
      lockedAt: data.lockedAt ?? null,
      vips: Array.isArray(data.vips) ? data.vips : [],
      bojalMaxMinute: typeof data.bojalMaxMinute === 'number' ? data.bojalMaxMinute : 78,
      bojalHtMaxMinute: typeof data.bojalHtMaxMinute === 'number' ? data.bojalHtMaxMinute : 35,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

async function writeStore(state: StoreState): Promise<void> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return;
  await put('vip-data/state.json', JSON.stringify(state), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}

function signToken(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    if (sig !== expected) return null;
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof decoded.exp === 'number' && Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

function computeExpiration(
  durationType: string,
  customDays?: number,
  customHours?: number,
  customExpiresAt?: number | string | null,
  fromMs = Date.now()
): number | null {
  if (durationType === '1D') return fromMs + 1 * 24 * 60 * 60 * 1000;
  if (durationType === '7D') return fromMs + 7 * 24 * 60 * 60 * 1000;
  if (durationType === '30D') return fromMs + 30 * 24 * 60 * 60 * 1000;
  if (durationType === 'PERMANEN') return null;
  if (typeof customExpiresAt === 'number' && customExpiresAt > Date.now()) return customExpiresAt;
  if (typeof customExpiresAt === 'string' && customExpiresAt.trim()) {
    const ts = new Date(customExpiresAt).getTime();
    if (!Number.isNaN(ts) && ts > Date.now()) return ts;
  }
  const totalMs = ((Number(customDays) || 0) * 24 + (Number(customHours) || 0)) * 3600 * 1000;
  return totalMs > 0 ? fromMs + totalMs : fromMs + 24 * 3600 * 1000;
}

app.post('/api/vip/verify', async (req: Request, res: Response) => {
  const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';

  if (!rawCode || !deviceId) {
    res.status(400).json({ error: 'Kode VIP dan Device ID wajib diisi.' });
    return;
  }

  const state = await readStore();
  const record = state.vips.find((r) => r.code.toUpperCase() === rawCode);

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
  await writeStore(state);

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

app.get('/api/vip/session', async (req: Request, res: Response) => {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
  const payload = verifyToken(token);

  if (!payload || payload.role !== 'vip') {
    res.status(401).json({ valid: false, error: 'Sesi tidak valid.' });
    return;
  }
  const state = await readStore();
  const record = state.vips.find((r) => r.code === payload.sub);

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
app.get('/api/system/config', async (_req: Request, res: Response) => {
  const state = await readStore();
  res.json({
    bojalMaxMinute: state.bojalMaxMinute,
    bojalHtMaxMinute: state.bojalHtMaxMinute,
  });
});

app.post('/api/vip/admin/login', async (req: Request, res: Response) => {
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  const deviceId =
    typeof req.body?.deviceId === 'string'
      ? req.body.deviceId.trim()
      : typeof req.headers['x-device-id'] === 'string'
      ? req.headers['x-device-id'].trim()
      : '';

  if (!MASTER_PINS.includes(pin)) {
    res.status(401).json({ error: 'Master PIN Admin salah.' });
    return;
  }

  const state = await readStore();
  if (state.ownerDeviceId && deviceId && state.ownerDeviceId !== deviceId) {
    res.status(403).json({
      error: `Akses ditolak! Owner Command Center dikunci khusus pada 1 perangkat pertama (${state.ownerDeviceId}).`,
    });
    return;
  }

  if (!state.ownerDeviceId && deviceId) {
    state.ownerDeviceId = deviceId;
    state.lockedAt = Date.now();
    await writeStore(state);
  }

  const token = signToken({
    role: 'admin',
    sub: 'admin',
    deviceId: state.ownerDeviceId || deviceId,
    exp: Date.now() + 6 * 60 * 60 * 1000,
  });

  res.json({
    ok: true,
    token,
    ownerLock: {
      locked: Boolean(state.ownerDeviceId),
      ownerDeviceId: state.ownerDeviceId,
      lockedAt: state.lockedAt,
      currentDeviceId: deviceId,
      isCurrentDeviceOwner: state.ownerDeviceId === deviceId,
    },
  });
});

app.get('/api/vip/admin/owner-lock', async (req: Request, res: Response) => {
  const currentDeviceId =
    typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : '';
  const state = await readStore();
  res.json({
    locked: Boolean(state.ownerDeviceId),
    ownerDeviceId: state.ownerDeviceId,
    lockedAt: state.lockedAt,
    currentDeviceId,
    isCurrentDeviceOwner: !state.ownerDeviceId || state.ownerDeviceId === currentDeviceId,
  });
});

app.post('/api/vip/admin/reset-owner-device', async (_req: Request, res: Response) => {
  const state = await readStore();
  state.ownerDeviceId = null;
  state.lockedAt = null;
  await writeStore(state);
  res.json({ ok: true });
});

app.get('/api/vip/admin/codes', async (_req: Request, res: Response) => {
  const state = await readStore();
  const sorted = [...state.vips].sort((a, b) => b.createdAt - a.createdAt);
  res.json({ codes: sorted });
});

app.post('/api/vip/admin/codes', async (req: Request, res: Response) => {
  const state = await readStore();
  const rawManualCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const code =
    rawManualCode ||
    `VIP-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  if (state.vips.some((c) => c.code.toUpperCase() === code)) {
    res.status(409).json({ error: `Kode "${code}" sudah ada.` });
    return;
  }

  const durationType = String(req.body?.durationType || '7D');
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() || 'Member VIP' : 'Member VIP';
  const now = Date.now();
  const expiresAt = computeExpiration(
    durationType,
    req.body?.customDays,
    req.body?.customHours,
    req.body?.customExpiresAt,
    now
  );

  const record: VipRecord = {
    code,
    label,
    durationType,
    createdAt: now,
    expiresAt,
    deviceId: null,
    boundAt: null,
    lastUsedAt: null,
    frozen: false,
  };

  state.vips.push(record);
  await writeStore(state);
  res.status(201).json({ record });
});

app.patch('/api/vip/admin/codes/:code', async (req: Request, res: Response) => {
  const targetCode = String(req.params.code || '').trim().toUpperCase();
  const state = await readStore();
  const record = state.vips.find((c) => c.code.toUpperCase() === targetCode);

  if (!record) {
    res.status(404).json({ error: 'Kode tidak ditemukan.' });
    return;
  }

  if (typeof req.body?.frozen === 'boolean') record.frozen = req.body.frozen;
  if (req.body?.resetDevice === true) {
    record.deviceId = null;
    record.boundAt = null;
  }
  if (typeof req.body?.label === 'string') {
    record.label = req.body.label.trim() || record.label;
  }
  if (req.body?.extendDurationType) {
    const extType = String(req.body.extendDurationType);
    if (extType === 'PERMANEN') {
      record.durationType = 'PERMANEN';
      record.expiresAt = null;
    } else {
      const base = record.expiresAt && record.expiresAt > Date.now() ? record.expiresAt : Date.now();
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

  await writeStore(state);
  res.json({ record });
});

app.delete('/api/vip/admin/codes/:code', async (req: Request, res: Response) => {
  const targetCode = String(req.params.code || '').trim().toUpperCase();
  const state = await readStore();
  const idx = state.vips.findIndex((c) => c.code.toUpperCase() === targetCode);
  if (idx === -1) {
    res.status(404).json({ error: 'Kode tidak ditemukan.' });
    return;
  }
  state.vips.splice(idx, 1);
  await writeStore(state);
  res.json({ ok: true });
});

export default app;
