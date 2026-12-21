let sharedAudioCtx: AudioContext | null = null;
let unlockListenersInstalled = false;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtor();
  }
  return sharedAudioCtx;
}

export function unlockAlertAudio(): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // ignore
  }
}

function ensureUnlockListeners(): void {
  if (unlockListenersInstalled || typeof window === 'undefined') return;
  unlockListenersInstalled = true;
  const unlock = () => {
    unlockAlertAudio();
    if (sharedAudioCtx?.state === 'running') {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      window.removeEventListener('touchstart', unlock, true);
    }
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  window.addEventListener('touchstart', unlock, true);
}

ensureUnlockListeners();

function playToneSequence(
  notes: number[],
  type: OscillatorType,
  stepSec: number,
  durSec: number,
  peakGain: number,
): void {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const schedule = () => {
      const now = ctx.currentTime;
      notes.forEach((freq, idx) => {
        const start = now + idx * stepSec;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + durSec);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + durSec + 0.02);
      });
    };
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(schedule)
        .catch(() => {});
    } else {
      schedule();
    }
  } catch {
    // ignore autoplay restriction before first user gesture
  }
}

export function playKitchenChime(): void {
  playToneSequence([587.33, 880], 'triangle', 0.14, 0.28, 0.24);
}

export function playWaiterChime(): void {
  playToneSequence([659.25, 783.99, 1046.5], 'sine', 0.11, 0.26, 0.22);
}
