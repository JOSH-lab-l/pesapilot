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
}

// One shared, soft, polished two-tone low-stock chime (~0.40s total duration)
const LOW_STOCK_CHIME: ToneStep[] = [
  { freq: 523.25, startOffset: 0, duration: 0.17, gain: 0.055 }, // C5
  { freq: 659.25, startOffset: 0.11, duration: 0.27, gain: 0.048 }, // E5
];

function renderLowStockChime(ctx: AudioContext): void {
  const now = ctx.currentTime;

  for (const step of LOW_STOCK_CHIME) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const start = now + step.startOffset;
    const end = start + step.duration;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(step.freq, start);

    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(step.gain, start + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

/**
 * Plays the shared two-tone low-stock notification chime when audio is unlocked.
 * Never throws and throttles rapid overlapping triggers.
 */
export function playLowStockSound(options?: { force?: boolean }): boolean {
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
    renderLowStockChime(ctx);
    lastPlayedAt = nowMs;
    return true;
  } catch {
    return false;
  }
}
