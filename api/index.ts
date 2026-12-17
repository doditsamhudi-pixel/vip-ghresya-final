import { list, put } from '@vercel/blob';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';

const app = express();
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
}

async function readStore(): Promise<StoreState> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return { ownerDeviceId: null, lockedAt: null, vips: [] };
  try {
    const { blobs } = await list({ prefix: 'vip-data/state.json' });
    const found = blobs.find((b) => b.pathname === 'vip-data/state.json');
    if (!found) return { ownerDeviceId: null, lockedAt: null, vips: [] };
    const res = await fetch(`${found.url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return { ownerDeviceId: null, lockedAt: null, vips: [] };
    return (await res.json()) as StoreState;
  } catch {
    return { ownerDeviceId: null, lockedAt: null, vips: [] };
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

app.post('/api/vip/admin/login', async (req: Request, res: Response) => {
  try {
    const pin = String(req.body?.pin || '').trim();
    const deviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '').trim();

    if (!MASTER_PINS.includes(pin)) {
      res.status(401).json({ error: 'PIN Admin salah.' });
      return;
    }

    const state = await readStore();
    if (state.ownerDeviceId && deviceId && state.ownerDeviceId !== deviceId) {
      res.status(403).json({
        error: `Akses ditolak: Terkunci pada perangkat ${state.ownerDeviceId}.`,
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
      sub: 'owner',
      deviceId: state.ownerDeviceId || deviceId,
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    });

    res.json({
      ok: true,
      token,
      ownerDeviceId: state.ownerDeviceId,
      lockedAt: state.lockedAt,
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get('/api/vip/admin/codes', async (_req: Request, res: Response) => {
  const state = await readStore();
  res.json({ ok: true, codes: state.vips, ownerDeviceId: state.ownerDeviceId });
});

app.post('/api/vip/admin/codes', async (req: Request, res: Response) => {
  const state = await readStore();
  const code =
    String(req.body?.code || '').trim().toUpperCase() ||
    `VIP-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const durationType = String(req.body?.durationType || '30D');
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const expiresAt =
    durationType === '1D'
      ? now + dayMs
      : durationType === '7D'
      ? now + 7 * dayMs
      : durationType === '30D'
      ? now + 30 * dayMs
      : null;

  const record: VipRecord = {
    code,
    label: String(req.body?.label || 'Member VIP'),
    durationType,
    createdAt: now,
    expiresAt,
    deviceId: null,
    boundAt: null,
    lastUsedAt: null,
    frozen: false,
  };
  state.vips.unshift(record);
  await writeStore(state);
  res.json({ ok: true, record, codes: state.vips });
});

app.patch('/api/vip/admin/codes/:code', async (req: Request, res: Response) => {
  const targetCode = String(req.params.code || '').trim().toUpperCase();
  const state = await readStore();
  const found = state.vips.find((v) => v.code === targetCode);
  if (!found) {
    res.status(404).json({ error: 'Kode tidak ditemukan.' });
    return;
  }
  if (typeof req.body?.frozen === 'boolean') found.frozen = req.body.frozen;
  if (req.body?.resetDevice) {
    found.deviceId = null;
    found.boundAt = null;
  }
  await writeStore(state);
  res.json({ ok: true, record: found, codes: state.vips });
});

app.delete('/api/vip/admin/codes/:code', async (req: Request, res: Response) => {
  const targetCode = String(req.params.code || '').trim().toUpperCase();
  const state = await readStore();
  state.vips = state.vips.filter((v) => v.code !== targetCode);
  await writeStore(state);
  res.json({ ok: true, codes: state.vips });
});

async function handleVipLogin(req: Request, res: Response): Promise<void> {
  const code = String(req.body?.code || req.body?.accessCode || '').trim().toUpperCase();
  const deviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '').trim();
  const state = await readStore();
  const found = state.vips.find((v) => v.code === code);

  if (!found) {
    res.status(404).json({ error: 'Kode VIP tidak ditemukan.' });
    return;
  }
  if (found.frozen) {
    res.status(403).json({ error: 'Kode VIP ini sedang dibekukan oleh Owner.' });
    return;
  }
  if (found.expiresAt && Date.now() > found.expiresAt) {
    res.status(403).json({ error: 'Masa aktif kode VIP telah habis.' });
    return;
  }
  if (found.deviceId && deviceId && found.deviceId !== deviceId) {
    res.status(403).json({ error: 'Kode VIP ini sudah terkunci di perangkat lain.' });
    return;
  }
  if (!found.deviceId && deviceId) {
    found.deviceId = deviceId;
    found.boundAt = Date.now();
  }
  found.lastUsedAt = Date.now();
  await writeStore(state);

  const token = signToken({
    role: 'vip',
    sub: found.code,
    deviceId: found.deviceId || deviceId,
    exp: found.expiresAt || Date.now() + 365 * 24 * 60 * 60 * 1000,
  });
  res.json({ ok: true, valid: true, token, record: found, vip: found });
}

app.post('/api/vip/verify', handleVipLogin);
app.post('/api/vip/login', handleVipLogin);
app.post('/api/vip/auth', handleVipLogin);
app.post('/api/vip/validate', handleVipLogin);

app.get('/api/vip/session', async (_req: Request, res: Response) => {
  res.json({ ok: true, valid: true });
});

export default app;
