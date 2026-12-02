/** PS3D: 3D presentation preferences, kept per device. */
import type { QualityName } from '@ps3d/render/quality';
import type { EnvironmentName } from '@ps3d/render/stage';

export type Settings3D = {
  quality: QualityName;
  speed: number;
  cinematic: boolean;
  field: 'auto' | EnvironmentName;
};

const KEY = 'ps3d-settings-arena-v1';
const DEFAULTS: Settings3D = { quality: 'medium', speed: 1, cinematic: true, field: 'auto' };

export function loadSettings3D(): Settings3D {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings3D(settings: Settings3D) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable: settings last for this session only */
  }
  listeners.forEach(listener => listener(settings));
}

const listeners = new Set<(s: Settings3D) => void>();
export function onSettings3D(listener: (s: Settings3D) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The installed asset pack's manifest (null = none: placeholders only). Cached per page load. */
let manifest: Promise<any | null> | null = null;
export function loadManifest(force = false): Promise<any | null> {
  if (!manifest || force) {
    manifest = fetch('./pack/asset-manifest.json', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return manifest;
}
