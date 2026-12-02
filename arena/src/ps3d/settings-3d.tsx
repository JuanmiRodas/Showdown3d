/** PS3D: "3D battles" section of the settings screen — graphics and the 3D model pack. */
import { useEffect, useState } from 'react';
import { ENVIRONMENT_NAMES } from '@ps3d/render/stage';
import { bridge, type PackProgress } from './native';
import { loadManifest, loadSettings3D, saveSettings3D, type Settings3D } from './settings-3d-store';

export function Settings3DSection() {
  const [settings, setSettings] = useState<Settings3D>(loadSettings3D);
  const [pack, setPack] = useState<{ packId: string; models: number } | null | undefined>(undefined);
  const [progress, setProgress] = useState<PackProgress | null>(null);
  const native = bridge();

  const refreshPack = (force = false) =>
    void loadManifest(force).then(m => setPack(m ? { packId: m.packId, models: Object.keys(m.models || {}).length } : null));

  useEffect(() => {
    refreshPack();
    window.__ps3dPackProgress = p => {
      setProgress(p);
      if (p.phase === 'done') refreshPack(true);
    };
    return () => {
      window.__ps3dPackProgress = undefined;
    };
  }, []);

  const update = (patch: Partial<Settings3D>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings3D(next);
  };

  return (
    <section className="settings-section" aria-labelledby="ps3d-settings">
      <h2 id="ps3d-settings">3D battles</h2>
      <div className="ps3d-settings-grid">
        <label>
          Graphics quality
          <select value={settings.quality} onChange={e => update({ quality: e.target.value as Settings3D['quality'] })}>
            <option value="low">Low (battery saver)</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="ultra">Ultra</option>
          </select>
        </label>
        <label>
          Battlefield
          <select value={settings.field} onChange={e => update({ field: e.target.value as Settings3D['field'] })}>
            <option value="auto">Random each battle</option>
            {ENVIRONMENT_NAMES.map(env => (
              <option key={env} value={env}>
                {env[0].toUpperCase() + env.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Animation speed ({settings.speed}×)
          <input type="range" min={0.5} max={3} step={0.25} value={settings.speed} onChange={e => update({ speed: Number(e.target.value) })} />
        </label>
        <label className="ps3d-check">
          <input type="checkbox" checked={settings.cinematic} onChange={e => update({ cinematic: e.target.checked })} />
          Camera follows the action
        </label>
      </div>

      <h3>3D model pack</h3>
      <p>
        {pack === undefined
          ? 'Checking…'
          : pack
            ? `Installed: ${pack.packId} (${pack.models} models).`
            : 'No pack installed — Pokémon appear as simple placeholders.'}
      </p>
      {native ? (
        <div className="ps3d-actions">
          <button type="button" onClick={() => native.importAssetPackZip()}>
            Import pack (.zip)…
          </button>
          <button
            type="button"
            onClick={() => {
              const url = prompt('URL of your asset pack manifest (asset-manifest.json):');
              if (url) native.startAssetDownload(url);
            }}
          >
            Download pack…
          </button>
          {pack && (
            <button type="button" onClick={() => native.verifyAssetPack()}>
              Verify files
            </button>
          )}
        </div>
      ) : (
        <p>Packs are installed from the Android app.</p>
      )}
      {progress && (
        <p role="status">
          {progress.error
            ? `⚠ ${progress.error}`
            : progress.total
              ? `${progress.phase} ${Math.round((progress.done / progress.total) * 100)}%`
              : `${progress.phase} ${progress.file || ''}`}
        </p>
      )}
    </section>
  );
}
