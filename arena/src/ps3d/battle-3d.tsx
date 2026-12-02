/**
 * PS3D: the 3D battlefield behind Showdown Arena's battle HUD.
 *
 * The room's raw protocol lines are fed, incrementally, to the official
 * Showdown battle engine (window.PS3DEngine, built from vendor/showdown-client),
 * whose Scene3DAdapter drives the Three.js renderer. Arena keeps its own
 * @pkmn/client state for the HUD and controls; this layer is purely visual.
 */
import { useEffect, useRef, useState } from 'react';
import { BattleRenderer } from '@ps3d/render/battle-renderer';
import { pickEnvironment } from '@ps3d/render/stage';
import { loadManifest, loadSettings3D, onSettings3D } from './settings-3d-store';

type EngineGlobals = { Battle: any; Dex: any; Scene3DAdapter: any };
const engine = (): EngineGlobals | undefined => (window as any).PS3DEngine;

export const has3D = () => !!engine();

export function Battle3D({ rawLog, perspective, roomKey }: { rawLog: readonly string[]; perspective: string | null; roomKey: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const state = useRef<{ renderer: BattleRenderer; battle: any; fed: number; first: string } | null>(null);
  const [ready, setReady] = useState(0);

  // One renderer (one WebGL context) per battle room.
  useEffect(() => {
    const E = engine();
    if (!E || !canvasRef.current || !hudRef.current) return;
    let cancelled = false;
    const settings = loadSettings3D();
    const renderer = new BattleRenderer({
      canvas: canvasRef.current,
      hudRoot: hudRef.current,
      dex: E.Dex,
      packRoot: './pack/',
      manifest: null,
      dracoPath: './ps3d/draco/',
      quality: settings.quality,
      animationSpeed: settings.speed,
      cinematic: settings.cinematic,
    });
    renderer.setEnvironment(settings.field === 'auto' ? pickEnvironment(roomKey) : settings.field);
    const off = onSettings3D(s => {
      renderer.setQuality(s.quality);
      renderer.setSpeed(s.speed);
      renderer.cinematic = s.cinematic;
      if (s.field !== 'auto') renderer.setEnvironment(s.field);
    });
    const resize = new ResizeObserver(() => renderer.resize());
    resize.observe(canvasRef.current);
    void loadManifest().then(manifest => {
      if (cancelled) return;
      renderer.setManifest(manifest);
      state.current = { renderer, battle: null, fed: 0, first: '' };
      setReady(n => n + 1);
    });
    return () => {
      cancelled = true;
      off();
      resize.disconnect();
      state.current?.battle?.pause?.();
      state.current = null;
      renderer.dispose();
    };
  }, [roomKey]);

  // Feed new protocol lines; start over if the log was replaced (replay seek, rejoin).
  useEffect(() => {
    const s = state.current;
    const E = engine();
    if (!s || !E) return;
    if (!s.battle || rawLog.length < s.fed || (rawLog[0] || '') !== s.first) {
      s.battle?.pause?.();
      s.renderer.clear();
      s.battle = new E.Battle({ debug: false });
      E.Scene3DAdapter.attach(s.battle, s.renderer);
      if (perspective) s.battle.setViewpoint(perspective);
      s.fed = 0;
      s.first = rawLog[0] || '';
    }
    const added = rawLog.length - s.fed;
    for (let i = s.fed; i < rawLog.length; i++) {
      const line = rawLog[i];
      if (!line.startsWith('|') || line.startsWith('|request|')) continue;
      s.battle.add(line);
    }
    s.fed = rawLog.length;
    // Joining mid-battle or jumping ahead in a replay: catch up instantly instead
    // of playing every earlier animation, then animate normally again.
    if (added > 40) {
      const battle = s.battle;
      battle.seekTurn(Infinity);
      const settle = () => {
        if (state.current?.battle !== battle) return;
        if (battle.atQueueEnd) battle.stopSeeking();
        else setTimeout(settle, 50);
      };
      setTimeout(settle, 50);
    }
  }, [rawLog, rawLog.length, perspective, ready]);

  useEffect(() => {
    const s = state.current;
    if (s?.battle && perspective && s.battle.mySide?.sideid !== perspective) s.battle.setViewpoint(perspective);
  }, [perspective, ready]);

  return (
    <div className="ps3d-layer" aria-hidden>
      <canvas ref={canvasRef} className="ps3d-canvas" />
      <div ref={hudRef} hidden />
    </div>
  );
}
