import { useEffect, useState } from 'react';

export type AnimationTier = 'high' | 'medium' | 'low';

let cachedTier: AnimationTier | null = null;
let measuringPromise: Promise<AnimationTier> | null = null;
const listeners = new Set<(tier: AnimationTier) => void>();

function getBaselineTier(): AnimationTier {
  if (typeof window === 'undefined') return 'high';
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return 'low';
  }
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  if (cores <= 2 || mem <= 2) return 'low';
  return 'high';
}

/**
 * Samples real frame rate over ~400ms via requestAnimationFrame and classifies
 * the device into 'high' (>=48fps), 'medium' (30-47fps), or 'low' (<30fps).
 */
export function measureAnimationTier(): Promise<AnimationTier> {
  if (cachedTier) return Promise.resolve(cachedTier);
  if (measuringPromise) return measuringPromise;

  const baseline = getBaselineTier();
  if (baseline === 'low' || typeof window === 'undefined' || !window.requestAnimationFrame) {
    cachedTier = baseline;
    return Promise.resolve(baseline);
  }

  measuringPromise = new Promise<AnimationTier>((resolve) => {
    let frames = 0;
    let startTs = 0;
    const sample = (ts: number) => {
      if (!startTs) startTs = ts;
      frames += 1;
      const elapsed = ts - startTs;
      if (elapsed >= 420) {
        const fps = (frames * 1000) / Math.max(1, elapsed);
        const tier: AnimationTier =
          fps >= 48 ? 'high' : fps >= 30 ? 'medium' : 'low';
        cachedTier = tier;
        listeners.forEach((cb) => cb(tier));
        resolve(tier);
        return;
      }
      window.requestAnimationFrame(sample);
    };
    window.requestAnimationFrame(sample);
  });

  return measuringPromise;
}

export function useAnimationTier(): AnimationTier {
  const [tier, setTier] = useState<AnimationTier>(() => cachedTier ?? getBaselineTier());

  useEffect(() => {
    listeners.add(setTier);
    void measureAnimationTier().then(setTier);
    return () => {
      listeners.delete(setTier);
    };
  }, []);

  return tier;
}
