import { useEffect, useRef, useState } from 'react';
import stadiumHeroImg from '../assets/images/stadium_night_hero_1797355245930.jpg';
import { BARCA_CREST_URL, TOP_5_EUROPE_GIANTS } from '../utils/clubMedia';
import { barcaAnthem } from '../utils/stadiumBgm';
import { ClubCrest } from './ClubCrest';

interface SplashScreenProps {
  onComplete: () => void;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [progress, setProgress] = useState(0);
  const [audioActive, setAudioActive] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const finishedRef = useRef(false);

  useEffect(() => {
    barcaAnthem.start();
    const start = performance.now();
    const durationMs = 3400;
    let raf = 0;
    let doneTimeout = 0;

    const tick = (now: number) => {
      if (finishedRef.current) return;
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / durationMs) * 100));

      setProgress((prev) => (pct > prev ? pct : prev));

      if (pct < 100) {
        raf = requestAnimationFrame(tick);
      } else {
        finishedRef.current = true;
        doneTimeout = window.setTimeout(() => {
          onCompleteRef.current();
        }, 200);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      if (doneTimeout) window.clearTimeout(doneTimeout);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const blades = Array.from({ length: 140 }, (_, i) => ({
      xFrac: i / 140,
      height: 22 + ((i * 37) % 44),
      phase: (i * 0.43) % (Math.PI * 2),
      width: 1.5 + (i % 3) * 0.6,
      hueShift: i % 2 === 0 ? '#10B981' : '#059669',
    }));

    const motes = Array.from({ length: 42 }, (_, i) => ({
      x: Math.random(),
      y: 0.45 + Math.random() * 0.52,
      vx: 0.00035 + Math.random() * 0.0005,
      vy: -0.0002 - Math.random() * 0.00035,
      r: 1 + (i % 3) * 0.7,
      alpha: 0.25 + (i % 5) * 0.12,
    }));

    let animId = 0;
    const render = (t: number) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const baseY = h;
      for (const b of blades) {
        const x = b.xFrac * w;
        const sway = Math.sin(t * 0.0022 + b.phase) * 9 + Math.sin(t * 0.0041 + b.phase * 1.5) * 3;
        ctx.beginPath();
        ctx.moveTo(x - b.width, baseY);
        ctx.quadraticCurveTo(x + sway * 0.4, baseY - b.height * 0.55, x + sway, baseY - b.height);
        ctx.lineTo(x + b.width, baseY);
        ctx.closePath();
        ctx.fillStyle = b.hueShift;
        ctx.globalAlpha = 0.55;
        ctx.fill();
      }

      for (const m of motes) {
        m.x += m.vx;
        m.y += m.vy;
        if (m.x > 1.05) m.x = -0.05;
        if (m.y < 0.25) m.y = 0.98;
        ctx.beginPath();
        ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
        ctx.fillStyle = '#34D399';
        ctx.globalAlpha = m.alpha;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const handleUnlockAudio = () => {
    barcaAnthem.start();
    barcaAnthem.playSfx('click');
    setAudioActive(true);
  };

  return (
    <div
      onPointerDown={handleUnlockAudio}
      className="fixed inset-0 z-50 w-screen h-dvh overflow-hidden bg-[#05070A] select-none flex flex-col justify-between"
    >
      <img
        src={stadiumHeroImg}
        alt="Stadion Camp Nou Malam"
        className="absolute inset-0 w-full h-full object-cover opacity-55 animate-stadium-zoom"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#040608]/85 via-[#070B10]/55 to-[#040608]/95" />

      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none animate-mist-drift"
        style={{
          background:
            'radial-gradient(ellipse 65% 32% at 25% 24%, rgba(0,77,152,0.24), transparent 70%), radial-gradient(ellipse 65% 30% at 75% 22%, rgba(165,0,68,0.22), transparent 70%)',
        }}
      />

      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      <div
        aria-hidden="true"
        className="absolute bottom-14 right-3 sm:right-12 pointer-events-none opacity-45 sm:opacity-60"
      >
        <div className="relative w-36 h-44 sm:w-48 sm:h-56 animate-player-breathe">
          <svg viewBox="0 0 180 210" fill="none" className="w-full h-full drop-shadow-[0_0_16px_rgba(16,185,129,0.4)]">
            <defs>
              <linearGradient id="rimGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.85" />
                <stop offset="60%" stopColor="#0F172A" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#05080C" stopOpacity="1" />
              </linearGradient>
            </defs>
            <circle cx="88" cy="36" r="14" fill="url(#rimGrad)" stroke="#34D399" strokeWidth="1.2" />
            <path
              d="M78 52 L106 54 L126 78 L116 86 L102 68 L98 112 L124 146 L112 154 L88 124 L68 158 L54 152 L74 108 L70 72 L46 86 L40 76 Z"
              fill="url(#rimGrad)"
              stroke="#10B981"
              strokeWidth="1"
            />
          </svg>
          <div className="absolute bottom-2 left-3 h-7 w-7 sm:h-9 sm:w-9 rounded-full border border-[#34D399]/70 bg-[#0A0F14] flex items-center justify-center animate-ball-spin shadow-[0_0_12px_rgba(16,185,129,0.5)]">
            <svg viewBox="0 0 24 24" className="w-5 h-5 text-[#10B981]" fill="none" stroke="currentColor" strokeWidth="1.7">
              <circle cx="12" cy="12" r="9.5" />
              <polygon points="12,7 16,10.2 14.5,15 9.5,15 8,10.2" />
            </svg>
          </div>
        </div>
      </div>

      {/* Center Stage: Logo FC Barcelona Dinaikkan + Grid 4 Klub Simetris Presisi */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 text-center">
        <div className="relative h-44 w-44 sm:h-52 sm:w-52 -mt-6 mb-4 flex items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-dashed border-[#10B981]/55 animate-aura-spin"
          />
          <div
            aria-hidden="true"
            className="absolute inset-4 rounded-full border-2 border-[#A50044]/60 border-t-[#004D98] border-r-[#10B981] animate-aura-spin-rev shadow-[0_0_45px_rgba(0,77,152,0.45)]"
          />
          <div className="relative z-10 animate-barca-entrance">
            <ClubCrest
              name="FC Barcelona"
              logo={BARCA_CREST_URL}
              size="xl"
              barcaGlow
            />
          </div>
        </div>

        <h1 className="graffiti-title text-4xl sm:text-5xl md:text-6xl leading-none tracking-wide">
          VIP GHRESYA
        </h1>
        <p className="mt-2.5 font-mono text-[11px] sm:text-xs uppercase tracking-[0.24em] text-[#D1D5DB]/85">
          Live Radar · Analisis 1xBet · Auto Bill
        </p>

        {/* Grid 4 Kolom Presisi dengan Kartu Badge Seragam */}
        <div className="mt-7 w-full max-w-[350px] sm:max-w-[400px] mx-auto grid grid-cols-4 gap-2.5">
          {TOP_5_EUROPE_GIANTS.map((club) => (
            <div
              key={club.name}
              className="flex flex-col items-center justify-between rounded-xl border border-[#1E293B]/80 bg-[#0A0F17]/75 backdrop-blur-sm py-2.5 px-1 shadow-md"
            >
              <div className="h-10 w-10 flex items-center justify-center">
                <ClubCrest name={club.name} logo={club.logo} size="md" />
              </div>
              <span className="mt-1.5 font-mono text-[8.5px] sm:text-[9px] leading-tight text-[#CBD5E1] uppercase tracking-wider text-center line-clamp-1 w-full">
                {club.name}
              </span>
            </div>
          ))}
        </div>

        {!audioActive && (
          <p className="mt-4 font-mono text-[10px] text-[#34D399]/80 animate-pulse">
            Ketuk layar untuk mengaktifkan audio stadion
          </p>
        )}
      </div>

      {/* Bottom Progress Bar 0% - 100% */}
      <div className="relative z-10 w-full px-6 sm:px-12 pb-8 pt-2">
        <div className="mx-auto max-w-md space-y-2">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-[#9CA3AF]">Memuat Arena Camp Nou &amp; Feed Real-Time</span>
            <span className="font-bold text-[#10B981] tabular-nums">{progress}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#0D131A] border border-[#1E2631] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#004D98] via-[#10B981] to-[#34D399] transition-[width] duration-75"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
