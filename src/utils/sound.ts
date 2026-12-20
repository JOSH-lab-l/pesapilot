export type AlertSoundKind = 'low_stock' | 'out_of_stock' | 'sale';

let audioCtx: AudioContext | null = null;
let unlocked = false;
let listenersInstalled = false;
let lastPlayedAt = 0;

const MIN_PLAY_INTERVAL_MS = 1200;

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function ensureAudioContext(): AudioContext | null {
  if (!unlocked) return null;
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {
      // Autoplay blocked until next legitimate gesture
    });
  }
  return audioCtx;
}

/**
 * Unlocks Web Audio API safely after a user gesture (pointerdown, click, keydown).
 * Respects mobile browser autoplay restrictions.
 */
export function unlockAudio(): void {
  unlocked = true;
  const ctx = ensureAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore if still blocked
    });
  }
}

export function installAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || listenersInstalled) {
    return () => {};
  }
  listenersInstalled = true;

  const handleGesture = () => {
    unlockAudio();
  };

  window.addEventListener('pointerdown', handleGesture, { passive: true, once: true });
  window.addEventListener('keydown', handleGesture, { passive: true, once: true });

  return () => {
    listenersInstalled = false;
    window.removeEventListener('pointerdown', handleGesture);
    window.removeEventListener('keydown', handleGesture);
  };
}

interface ToneStep {
  freq: number;
  startOffset: number;
  duration: number;
  gain: number;
  type: OscillatorType;
}

const SOUND_PATTERNS: Record<AlertSoundKind, ToneStep[]> = {
  // Warm gentle two-note warning chime
  low_stock: [
    { freq: 523.25, startOffset: 0, duration: 0.14, gain: 0.08, type: 'triangle' },
    { freq: 440.0, startOffset: 0.13, duration: 0.22, gain: 0.07, type: 'triangle' },
  ],
  // Crisp urgent three-note alert
  out_of_stock: [
    { freq: 587.33, startOffset: 0, duration: 0.11, gain: 0.09, type: 'sine' },
    { freq: 493.88, startOffset: 0.11, duration: 0.11, gain: 0.09, type: 'sine' },
    { freq: 392.0, startOffset: 0.22, duration: 0.24, gain: 0.1, type: 'triangle' },
  ],
  // Bright pleasant confirmation ding
  sale: [
    { freq: 587.33, startOffset: 0, duration: 0.1, gain: 0.07, type: 'sine' },
    { freq: 880.0, startOffset: 0.09, duration: 0.22, gain: 0.06, type: 'sine' },
  ],
};

function renderPattern(ctx: AudioContext, kind: AlertSoundKind): void {
  const now = ctx.currentTime;
  const steps = SOUND_PATTERNS[kind];

  for (const step of steps) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = step.type;
    osc.frequency.setValueAtTime(step.freq, now + step.startOffset);

    env.gain.setValueAtTime(0.0001, now + step.startOffset);
    env.gain.exponentialRampToValueAtTime(step.gain, now + step.startOffset + 0.015);
    env.gain.exponentialRampToValueAtTime(
      0.0001,
      now + step.startOffset + step.duration
    );

    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(now + step.startOffset);
    osc.stop(now + step.startOffset + step.duration + 0.02);
  }
}

/**
 * Plays a throttled notification chime when audio is unlocked.
 * Never throws and avoids overlapping bursts.
 */
export function playAlertSound(kind: AlertSoundKind, options?: { force?: boolean }): boolean {
  const nowMs = Date.now();
  if (!options?.force && nowMs - lastPlayedAt < MIN_PLAY_INTERVAL_MS) {
    return false;
  }

  if (options?.force) {
    unlocked = true;
  }

  const ctx = ensureAudioContext();
  if (!ctx || ctx.state === 'closed') return false;

  try {
    renderPattern(ctx, kind);
    lastPlayedAt = nowMs;
    return true;
  } catch {
    return false;
  }
}
