// PS3D: battle action history (below the bench) and the field toast feed
// (right edge of the 3D battlefield, up to 5 at a time, oldest leaves first).
import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownUp,
  ArrowDown,
  ArrowUp,
  CloudRain,
  Flame,
  Heart,
  MessageSquare,
  Moon,
  Shield,
  Skull,
  Snowflake,
  Sparkles,
  Swords,
  Target,
  Trophy,
  Zap,
  Droplet,
  Clock,
  Info,
  type LucideIcon,
} from 'lucide-react';
import type { BattleHistoryPoint } from '../battle/engine';

export type ActionKind =
  | 'turn' | 'move' | 'switch' | 'faint' | 'brn' | 'par' | 'psn' | 'slp' | 'frz'
  | 'boost' | 'unboost' | 'heal' | 'damage' | 'weather' | 'field' | 'protect'
  | 'crit' | 'effective' | 'tera' | 'win' | 'cant' | 'other';

const ICONS: Record<ActionKind, LucideIcon> = {
  turn: Clock, move: Swords, switch: ArrowDownUp, faint: Skull, brn: Flame, par: Zap,
  psn: Droplet, slp: Moon, frz: Snowflake, boost: ArrowUp, unboost: ArrowDown, heal: Heart,
  damage: Target, weather: CloudRain, field: Sparkles, protect: Shield, crit: Target,
  effective: Zap, tera: Sparkles, win: Trophy, cant: Info, other: Info,
};

/** Classify one raw protocol line ("|move|p1a: X|Tackle|…") into an icon kind. */
export function classifyAction(raw = ''): ActionKind {
  const [, cmd = '', ...args] = raw.split('|');
  switch (cmd) {
    case 'turn': return 'turn';
    case 'move': return 'move';
    case 'switch': case 'drag': case 'replace': return 'switch';
    case 'faint': return 'faint';
    case 'win': case 'tie': return 'win';
    case 'cant': return 'cant';
    case '-status': {
      const s = args[1] || '';
      return s === 'tox' ? 'psn' : (['brn', 'par', 'psn', 'slp', 'frz'].includes(s) ? (s as ActionKind) : 'other');
    }
    case '-boost': case '-setboost': return 'boost';
    case '-unboost': return 'unboost';
    case '-heal': return 'heal';
    case '-damage': {
      const from = args.join('|');
      if (/brn/.test(from)) return 'brn';
      if (/psn|tox/.test(from)) return 'psn';
      return 'damage';
    }
    case '-weather': return 'weather';
    case '-fieldstart': case '-fieldend': case '-sidestart': case '-sideend': case '-fieldactivate': return 'field';
    case '-activate': return /Protect|Detect|Substitute/.test(args[1] || '') ? 'protect' : 'other';
    case '-crit': return 'crit';
    case '-supereffective': return 'effective';
    case '-terastallize': return 'tera';
    default: return 'other';
  }
}

type Entry = { key: number; kind: ActionKind; label: string; turn: number };

function toEntries(points: readonly BattleHistoryPoint[], rawLog: readonly string[] | undefined, upTo: number): Entry[] {
  const out: Entry[] = [];
  for (const p of points) {
    if (p.line > upTo) break;
    if (!p.label) continue;
    out.push({ key: p.line, kind: classifyAction(rawLog?.[p.line]), label: p.label, turn: p.turn });
  }
  return out;
}

function EntryIcon({ kind }: { kind: ActionKind }) {
  const Icon = ICONS[kind];
  return (
    <span className="ps3d-act-icon" data-kind={kind} aria-hidden="true">
      <Icon size={13} strokeWidth={2.4} />
    </span>
  );
}

/** Scrollable read-only history under the bench, with a button to open the full chat. */
export function ActionHistory({
  points, rawLog, upTo, onOpenChat,
}: {
  points: readonly BattleHistoryPoint[];
  rawLog: readonly string[] | undefined;
  upTo: number;
  onOpenChat: (trigger: HTMLElement) => void;
}) {
  const entries = toEntries(points, rawLog, upTo).slice(-300);
  const listRef = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [entries.length]);
  return (
    <section className="ps3d-history" aria-label="Battle history">
      <header>
        <span>History</span>
        <button type="button" className="ps3d-chat-open" onClick={e => onOpenChat(e.currentTarget)}>
          <MessageSquare size={14} /> Chat
        </button>
      </header>
      <ol
        ref={listRef}
        onScroll={e => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {entries.length === 0 && <li className="ps3d-history-empty">Waiting for the battle to start…</li>}
        {entries.map(e =>
          e.kind === 'turn' ? (
            <li key={e.key} className="ps3d-history-turn">Turn {e.turn}</li>
          ) : (
            <li key={e.key} data-kind={e.kind}>
              <EntryIcon kind={e.kind} />
              <span>{e.label}</span>
            </li>
          ),
        )}
      </ol>
    </section>
  );
}

const TOAST_MAX = 5;
const TOAST_MS = 3600;

/** Up to five live toasts on the right of the field; each leaves in arrival order. */
export function FieldToasts({
  points, rawLog, upTo, speed = 1,
}: {
  points: readonly BattleHistoryPoint[];
  rawLog: readonly string[] | undefined;
  upTo: number;
  speed?: number;
}) {
  const [toasts, setToasts] = useState<(Entry & { born: number })[]>([]);
  const seen = useRef(-1);
  useEffect(() => {
    const fresh = toEntries(points, rawLog, upTo).filter(e => e.key > seen.current);
    if (!fresh.length) return;
    seen.current = fresh[fresh.length - 1].key;
    // A big catch-up (joining mid-battle, seeking) only shows the tail.
    const now = performance.now();
    setToasts(cur => [...cur, ...fresh.slice(-TOAST_MAX).map((e, i) => ({ ...e, born: now + i * 120 }))].slice(-TOAST_MAX));
  }, [points, rawLog, upTo]);
  useEffect(() => {
    if (!toasts.length) return;
    // Oldest leaves first: schedule only the head's expiry.
    const wait = Math.max(0, toasts[0].born + TOAST_MS / speed - performance.now());
    const t = window.setTimeout(() => setToasts(cur => cur.slice(1)), wait);
    return () => window.clearTimeout(t);
  }, [toasts, speed]);
  return (
    <ol className="ps3d-toasts" aria-hidden="true">
      {toasts.map(e => (
        <li key={e.key} data-kind={e.kind}>
          <EntryIcon kind={e.kind} />
          <span>{e.kind === 'turn' ? `Turn ${e.turn}` : e.label}</span>
        </li>
      ))}
    </ol>
  );
}
