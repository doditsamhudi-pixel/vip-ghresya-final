// src/utils/stadiumBgm.ts
// Lagu "Cant del Barça" permanen dengan efek Fade-In (gradasi suara tipis lalu membesar) + SFX Menu

type SfxType = 'click' | 'tab' | 'card' | 'success';

class BarcaAnthemEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private isPlaying = false;
  private muted = false; // Selalu reset ke false (aktif) setiap kali aplikasi dibuka
  private hasFadedIn = false;
  private loopTimer: number | null = null;
  private stepIndex = 0;

  // Target volume puncak BGM (0.32 = megah tapi tidak menutupi SFX)
  private readonly TARGET_VOLUME = 0.32;
  // Durasi gradasi suara dari tipis ke besar (3.5 detik)
  private readonly FADE_IN_SECONDS = 3.5;

  private readonly melody: Array<{ freq: number; beats: number }> = [
    // "Tot el camp, és un clam..."
    { freq: 392.0, beats: 1.0 },  // G4
    { freq: 523.25, beats: 1.5 }, // C5
    { freq: 523.25, beats: 0.5 }, // C5
    { freq: 587.33, beats: 1.0 }, // D5
    { freq: 659.25, beats: 1.5 }, // E5
    { freq: 587.33, beats: 0.5 }, // D5
    { freq: 523.25, beats: 1.0 }, // C5
    { freq: 440.0, beats: 1.0 },  // A4
    { freq: 392.0, beats: 2.0 },  // G4

    // "Som la gent blaugrana..."
    { freq: 392.0, beats: 1.0 },  // G4
    { freq: 440.0, beats: 1.0 },  // A4
    { freq: 493.88, beats: 1.0 }, // B4
    { freq: 523.25, beats: 1.5 }, // C5
    { freq: 587.33, beats: 0.5 }, // D5
    { freq: 659.25, beats: 1.5 }, // E5
    { freq: 587.33, beats: 0.5 }, // D5
    { freq: 523.25, beats: 2.0 }, // C5

    // "Tant se val d'on venim..."
    { freq: 659.25, beats: 1.0 }, // E5
    { freq: 698.46, beats: 1.0 }, // F5
    { freq: 783.99, beats: 1.5 }, // G5
    { freq: 659.25, beats: 0.5 }, // E5
    { freq: 587.33, beats: 1.0 }, // D5
    { freq: 523.25, beats: 1.0 }, // C5
    { freq: 587.33, beats: 2.0 }, // D5

    // "Barça! Barça! Baaarça!"
    { freq: 523.25, beats: 1.0 }, // C5
    { freq: 659.25, beats: 1.0 }, // E5
    { freq: 783.99, beats: 1.5 }, // G5
    { freq: 659.25, beats: 0.5 }, // E5
    { freq: 587.33, beats: 1.0 }, // D5
    { freq: 493.88, beats: 1.0 }, // B4
    { freq: 523.25, beats: 2.5 }, // C5
    { freq: 0, beats: 0.5 },      // Jeda napas
  ];

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      // Mulai dari volume super tipis (0.015) untuk persiapan gradasi fade-in
      this.masterGain.gain.setValueAtTime(0.015, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private triggerFadeIn(ctx: AudioContext): void {
    if (!this.masterGain || this.muted || this.hasFadedIn) return;
    if (ctx.state !== 'running') return;

    this.hasFadedIn = true;
    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    // Mulai tipis sekali (0.015), lalu naik bertahap (gradasi) selama 3.5 detik ke volume puncak
    this.masterGain.gain.setValueAtTime(0.015, now);
    this.masterGain.gain.linearRampToValueAtTime(0.09, now + this.FADE_IN_SECONDS * 0.45);
    this.masterGain.gain.exponentialRampToValueAtTime(
      this.TARGET_VOLUME,
      now + this.FADE_IN_SECONDS
    );
  }

  public start(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const bootPlayback = () => {
      if (ctx.state === 'running') {
        this.triggerFadeIn(ctx);
      }
      if (!this.isPlaying) {
        this.isPlaying = true;
        this.stepIndex = 0; // Selalu mulai dari nada pembuka lagu saat aplikasi dibuka
        this.scheduleNextNote();
      }
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(bootPlayback);
    } else {
      bootPlayback();
    }
  }

  private scheduleNextNote(): void {
    if (!this.isPlaying) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    // Jika baru saja ter-unlock setelah sentuhan layar, jalankan gradasi fade-in sekarang
    if (ctx.state === 'running' && !this.hasFadedIn && !this.muted) {
      this.triggerFadeIn(ctx);
    }

    const note = this.melody[this.stepIndex % this.melody.length];
    this.stepIndex++;

    const tempoMs = 340;
    const durationSec = (note.beats * tempoMs) / 1000;

    if (note.freq > 0 && !this.muted && ctx.state === 'running') {
      const now = ctx.currentTime;

      const oscMain = ctx.createOscillator();
      const oscHarmony = ctx.createOscillator();
      const noteGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      // Paduan gelombang triangle + sine memberi nuansa hangat seperti organ/brass stadion Camp Nou
      oscMain.type = 'triangle';
      oscMain.frequency.setValueAtTime(note.freq, now);

      oscHarmony.type = 'sine';
      oscHarmony.frequency.setValueAtTime(note.freq * 0.5, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1750, now);

      noteGain.gain.setValueAtTime(0.001, now);
      noteGain.gain.linearRampToValueAtTime(0.32, now + 0.05);
      noteGain.gain.exponentialRampToValueAtTime(0.001, now + durationSec * 0.96);

      oscMain.connect(filter);
      oscHarmony.connect(filter);
      filter.connect(noteGain);
      noteGain.connect(this.masterGain);

      oscMain.start(now);
      oscHarmony.start(now);
      oscMain.stop(now + durationSec);
      oscHarmony.stop(now + durationSec);
    }

    this.loopTimer = window.setTimeout(() => {
      this.scheduleNextNote();
    }, note.beats * tempoMs);
  }

  public playSfx(type: SfxType = 'click'): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const playTone = () => {
      if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
      if (!this.hasFadedIn) this.triggerFadeIn(this.ctx);

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      if (type === 'tab') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(780, now + 0.09);
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      } else if (type === 'card') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(660, now + 0.08);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      } else if (type === 'success') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.setValueAtTime(880, now + 0.08);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(680, now);
        osc.frequency.exponentialRampToValueAtTime(420, now + 0.055);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      }

      osc.connect(gain);
      // SFX langsung ke destination agar tetap jernih meskipun BGM sedang fase awal fade-in
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (!this.isPlaying) this.start();
        playTone();
      });
    } else {
      if (!this.isPlaying) this.start();
      playTone();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    const ctx = this.ensureContext();
    if (ctx && this.masterGain) {
      const now = ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      if (this.muted) {
        this.masterGain.gain.setValueAtTime(0, now);
      } else {
        this.hasFadedIn = false;
        this.start();
        this.triggerFadeIn(ctx);
      }
    }
    return this.muted;
  }
}

export const barcaAnthem = new BarcaAnthemEngine();
