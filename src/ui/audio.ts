/**
 * Procedural Web Audio API synthesizer producing 7 distinct tactile chess sounds.
 * Zero external audio files; unlocks safely on first user gesture.
 */
export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'castle'
  | 'check'
  | 'promote'
  | 'illegal'
  | 'gameOver';

export class ChessAudio {
  private ctx: AudioContext | null = null;
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
        } catch {
          this.ctx = null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay rejections until next user gesture
      });
    }
  }

  public play(kind: ChessSoundKind): void {
    if (!this.enabled) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    switch (kind) {
      case 'move':
        this.woodenThud(ctx, now, 185, 0.22, 0.065);
        break;
      case 'capture':
        this.woodenThud(ctx, now, 220, 0.24, 0.055);
        this.noiseBurst(ctx, now + 0.01, 1600, 0.14, 0.045);
        this.woodenThud(ctx, now + 0.05, 130, 0.16, 0.06);
        break;
      case 'castle':
        this.woodenThud(ctx, now, 175, 0.2, 0.06);
        this.woodenThud(ctx, now + 0.11, 210, 0.2, 0.065);
        break;
      case 'check':
        this.woodenThud(ctx, now, 195, 0.16, 0.05);
        this.tone(ctx, now + 0.02, 587.33, 'triangle', 0.12, 0.14);
        this.tone(ctx, now + 0.08, 880, 'sine', 0.08, 0.22);
        break;
      case 'promote':
        this.tone(ctx, now, 523.25, 'triangle', 0.14, 0.14);
        this.tone(ctx, now + 0.08, 659.25, 'triangle', 0.14, 0.16);
        this.tone(ctx, now + 0.16, 783.99, 'triangle', 0.15, 0.26);
        break;
      case 'illegal':
        this.tone(ctx, now, 130, 'sine', 0.14, 0.12);
        break;
      case 'gameOver':
        this.tone(ctx, now, 392.0, 'triangle', 0.14, 0.35);
        this.tone(ctx, now + 0.12, 493.88, 'triangle', 0.12, 0.38);
        this.tone(ctx, now + 0.24, 587.33, 'triangle', 0.13, 0.55);
        this.tone(ctx, now + 0.24, 293.66, 'sine', 0.1, 0.65);
        break;
    }
  }

  private woodenThud(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    gainPeak: number,
    duration: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.4, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private noiseBurst(
    ctx: AudioContext,
    startTime: number,
    filterFreq: number,
    gainPeak: number,
    duration: number
  ): void {
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, startTime);
    filter.Q.setValueAtTime(2.2, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(startTime);
  }

  private tone(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    type: OscillatorType,
    gainPeak: number,
    duration: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}
