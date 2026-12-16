import { list, put } from '@vercel/blob';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, 'data');

const MANAGED_FILES = [
  'vip-codes.json',
  'admin-pin.json',
  'owner-lock.json',
  'apif-keys.json',
  'system-settings.json',
  'system-logs.json',
];

async function uploadToBlob(fileName: string): Promise<void> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return;
  const fullPath = path.join(DATA_DIR, fileName);
  if (!fs.existsSync(fullPath)) return;
  try {
    const content = fs.readFileSync(fullPath, 'utf8');
    await put(`vip-data/${fileName}`, content, {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  } catch (err) {
    console.error(`[Blob Upload Error] ${fileName}:`, err);
  }
}

export async function initBlobPersistence(): Promise<void> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return;

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const { blobs } = await list({ prefix: 'vip-data/' });
    for (const fileName of MANAGED_FILES) {
      const found = blobs.find((b) => b.pathname === `vip-data/${fileName}`);
      if (found) {
        const res = await fetch(found.url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const text = await res.text();
          fs.writeFileSync(path.join(DATA_DIR, fileName), text, 'utf8');
        }
      }
    }

    fs.watch(DATA_DIR, (_event, filename) => {
      if (filename && MANAGED_FILES.includes(filename)) {
        void uploadToBlob(filename);
      }
    });
  } catch (err) {
    console.error('[Blob Init Error]:', err);
  }
    }
        
