import { useState, type FormEvent } from 'react';
import { Lock, Smartphone, ShieldAlert } from 'lucide-react';
import { BARCA_CREST_URL } from '../utils/clubMedia';
import { getOrCreateDeviceId, verifyVipCodeWithDevice } from '../services/vipAuth';
import type { VipAccessInfo } from '../types/app';
import { ClubCrest } from './ClubCrest';

interface VipGateScreenProps {
  initialNotice?: string | null;
  onUnlocked: (access: VipAccessInfo) => void;
  onOpenAdminSecret: () => void;
}

export function VipGateScreen({
  initialNotice,
  onUnlocked,
  onOpenAdminSecret,
}: VipGateScreenProps) {
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialNotice ?? null);
  const [tapCount, setTapCount] = useState(0);
  const deviceId = getOrCreateDeviceId();

  const handleBarcaTap = () => {
    const next = tapCount + 1;
    if (next >= 5) {
      setTapCount(0);
      onOpenAdminSecret();
    } else {
      setTapCount(next);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim().toUpperCase();
    if (!cleaned) {
      setError('Masukkan Kode Akses VIP terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    setError(null);
    const res = await verifyVipCodeWithDevice(cleaned);
    setSubmitting(false);

    if (!res.valid || !res.access) {
      setError(res.error || 'Kode VIP tidak valid atau terkunci di perangkat lain.');
      return;
    }

    onUnlocked(res.access);
  };

  return (
    <div className="w-screen min-h-dvh bg-[#07090C] text-[#F4F5F6] flex flex-col justify-between">
      {/* Header Full-Width dengan Gesture Admin Rahasia 5x Ketuk Logo FC Barcelona */}
      <header className="w-full h-14 px-4 sm:px-6 border-b border-[#1E2631] bg-[#0B0F14] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleBarcaTap}
            aria-label="Logo VIP GHRESYA"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full cursor-pointer focus:outline-none"
          >
            <ClubCrest name="FC Barcelona" logo={BARCA_CREST_URL} size="md" barcaGlow />
          </button>
          <span className="graffiti-header text-lg sm:text-xl leading-none">
            VIP GHRESYA
          </span>
        </div>

        <span className="font-mono text-[11px] text-[#9CA3AF] tabular-nums">
          {deviceId}
        </span>
      </header>

      {/* Gerbang Kunci Total */}
      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md rounded-2xl bg-[#0D1218] border border-[#1E2631] p-6 sm:p-7 space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="h-12 w-12 rounded-2xl bg-[#10B981]/15 border border-[#10B981]/40 flex items-center justify-center">
              <Lock className="h-6 w-6 text-[#10B981]" />
            </div>
            <div>
              <h1 className="font-display text-xl font-extrabold text-[#F4F5F6]">
                Verifikasi Kode Akses VIP
              </h1>
              <p className="mt-1 text-xs text-[#9CA3AF] leading-relaxed">
                Akses terminal Jadwal, Live Radar BOJAL, dan Auto Bill terkunci. Satu kode VIP otomatis terikat pada satu Device ID HP pertama.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#07090C] border border-[#1E2631] px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-[#9CA3AF]">
              <Smartphone className="h-4 w-4 text-[#10B981]" />
              <span>Device ID Perangkat</span>
            </span>
            <span className="font-mono font-bold text-[#F4F5F6] tabular-nums">{deviceId}</span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="vip-code-input" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                Kode Akses VIP
              </label>
              <input
                id="vip-code-input"
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="Contoh: VIP-ABCD-1234"
                autoComplete="off"
                spellCheck={false}
                className="w-full h-12 rounded-xl bg-[#07090C] border border-[#1E2631] px-4 font-mono text-sm font-bold tracking-wider text-[#F4F5F6] placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-[#4B5563] focus:outline-none focus:border-[#10B981]"
              />
            </div>

            {error && (
              <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/35 px-3.5 py-2.5 flex items-start gap-2 text-xs text-red-200">
                <ShieldAlert className="h-4 w-4 text-[#EF4444] shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#04120B] font-display font-extrabold text-sm tracking-wide transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Memverifikasi Perangkat...' : 'Buka Akses VIP'}
            </button>
          </form>

          <p className="text-[11px] text-center text-[#6B7280]">
            Belum punya kode akses? Hubungi Admin Owner VIP GHRESYA.
          </p>
        </div>
      </main>

      <footer className="py-3 px-4 text-center text-[11px] font-mono text-[#4B5563] border-t border-[#1E2631]/60">
        VIP GHRESYA · Device-Locked Security System
      </footer>
    </div>
  );
}
