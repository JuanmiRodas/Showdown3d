/**
 * PS3D: the 3D battlefield behind Showdown Arena's battle HUD.
 *
 * The room's raw protocol lines are fed, incrementally, to the official
 * Showdown battle engine (window.PS3DEngine, built from vendor/showdown-client),
 * whose Scene3DAdapter drives the Three.js renderer. Arena keeps its own
 * @pkmn/client state for the HUD and controls; this layer is purely visual.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BattleRenderer } from '@ps3d/render/battle-renderer';
import { pickEnvironment } from '@ps3d/render/stage';
import { loadManifest, loadSettings3D, onSettings3D } from './settings-3d-store';
import './ps3d-battle.css';

type EngineGlobals = { Battle: any; Dex: any; Scene3DAdapter: any };
const engine = (): EngineGlobals | undefined => (window as any).PS3DEngine;

export const has3D = () => !!engine();

// In the app, long-press replaces every ⓘ button (see ps3d-battle.css).
if (typeof document !== 'undefined' && engine()) document.documentElement.classList.add('ps3d-app');

export function Battle3D({
  rawLog,
  perspective,
  roomKey,
  onPresented,
}: {
  rawLog: readonly string[];
  perspective: string | null;
  roomKey: string;
  /** Called with the raw-log index of the line whose animation is playing, so the HUD can follow the 3D scene. */
  onPresented?: (line: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const state = useRef<{ renderer: BattleRenderer; battle: any; fed: number; first: string; stepToRaw: number[] } | null>(null);
  const presented = useRef(onPresented);
  presented.current = onPresented;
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
      state.current = { renderer, battle: null, fed: 0, first: '', stepToRaw: [] };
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
      s.stepToRaw = [];
    }
    let turns = 0;
    for (let i = s.fed; i < rawLog.length; i++) {
      const line = rawLog[i];
      if (!line.startsWith('|') || line.startsWith('|request|')) continue;
      if (line.startsWith('|turn|')) turns++;
      const before = s.battle.stepQueue.length;
      s.battle.add(line);
      for (let k = before; k < s.battle.stepQueue.length; k++) s.stepToRaw[k] = i;
    }
    s.fed = rawLog.length;
    // Joining mid-battle or jumping several turns in a replay: catch up instantly
    // (the engine stops seeking by itself at the end of the queue). A normal turn
    // carries one |turn| line and animates — however many lines it has.
    if (turns >= 2) s.battle.seekTurn(Infinity);
  }, [rawLog, rawLog.length, perspective, ready]);

  // Report which line is on screen (the engine runs a line, then waits for its animation).
  useEffect(() => {
    let last = -2;
    const timer = window.setInterval(() => {
      const s = state.current;
      if (!s?.battle) return;
      const step = s.battle.atQueueEnd ? s.stepToRaw.length : s.battle.currentStep;
      const line = step > 0 ? (s.stepToRaw[Math.min(step, s.stepToRaw.length) - 1] ?? -1) : -1;
      const atEnd = s.battle.atQueueEnd && s.fed === rawLog.length;
      const value = atEnd ? Number.MAX_SAFE_INTEGER : line;
      if (value !== last) {
        last = value;
        presented.current?.(value);
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [ready, rawLog.length]);

  useEffect(() => {
    const s = state.current;
    if (s?.battle && perspective && s.battle.mySide?.sideid !== perspective) s.battle.setViewpoint(perspective);
  }, [perspective, ready]);

  // Long-press a Pokémon model → the same details panel as long-pressing its card.
  const press = useRef<{ timer?: number; x: number; y: number }>({ x: 0, y: 0 });
  const startPress = (event: ReactPointerEvent) => {
    window.clearTimeout(press.current.timer);
    const { clientX: x, clientY: y } = event;
    press.current = {
      x,
      y,
      timer: window.setTimeout(() => {
        const hit = state.current?.renderer.pickSlot(x, y);
        if (!hit) return;
        const field = canvasRef.current?.closest('.battle-field');
        const buttons = [...(field?.querySelectorAll<HTMLButtonElement>('button.touch-inspect') ?? [])];
        const target =
          buttons.find(b => b.getAttribute('aria-label') === `Inspect ${hit.name}`) ||
          buttons.find(b => b.getAttribute('aria-label') === `Inspect ${hit.speciesForme}`);
        if (target) {
          navigator.vibrate?.(12);
          target.click();
        }
      }, 450),
    };
  };
  const cancelPress = (event?: ReactPointerEvent) => {
    if (event && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) < 10 && event.type === 'pointermove') return;
    window.clearTimeout(press.current.timer);
  };

  return (
    <div className="ps3d-layer">
      <canvas
        ref={canvasRef}
        className="ps3d-canvas"
        onPointerDown={startPress}
        onPointerMove={cancelPress}
        onPointerUp={() => cancelPress()}
        onPointerCancel={() => cancelPress()}
        onContextMenu={event => event.preventDefault()}
      />
      <div ref={hudRef} hidden />
    </div>
  );
}
