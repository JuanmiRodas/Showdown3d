#!/usr/bin/env python3
"""
One-shot PERSONAL asset pack from your own Pokémon game dumps:
Scarlet/Violet (+DLC), Legends: Z-A (+DLC) and Legends: Arceus.

  python3 build_pack.py --lumiose ~/lumiose --archives ~/Downloads/3Dmodels \
      --dex dex.json --out ~/showdown3d-pack.zip [--base-pack pokemon-3d-api.zip]
      [--work ~/pokemon-3d-assets/game-glb] [--texture-size 512] [--no-shiny] [--plan-only]

* Reads the .zip archives directly (only the files of each model are unpacked, to a temp
  folder that is removed straight after), so it needs little extra disk.
* Every model folder is mapped to a Showdown species / forme / gender / shiny key with the
  model-number tables in model-ids.json; folders that cannot be mapped safely are skipped.
* Priority per key: Scarlet/Violet, then Z-A, then Legends: Arceus. Keys none of them has
  are copied from --base-pack (the Pokemon-3D-api pack built by tools/make-pack.mjs).
* Converted GLBs are cached in --work, so an interrupted run resumes where it stopped.

Uses Lumiose-Toolkit's za_trinity.py (GPL-2.0) for the Trinity -> glTF conversion.
The games' assets belong to Nintendo / Creatures / GAME FREAK: personal use only, never
publish the archives, the GLBs or the pack.
"""
import argparse, hashlib, json, os, re, shutil, sys, tempfile, time, traceback, unicodedata, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))

GAMES = [  # priority order
    ('sv', ['SV-Poke', 'SV-PokeAnim', 'SV-PokeDLC1', 'SV-PokeAnimDLC1', 'SV-PokeDLC2', 'SV-PokeAnimDLC2']),
    ('za', ['ZA-Poke', 'ZA-PokeAnim', 'ZA-PokeDLC', 'ZA-PokeAnimDLC']),
    ('la', ['LA-Poke', 'LA-PokeAnim']),
]
GAME_LABEL = {'sv': 'Scarlet/Violet', 'za': 'Legends: Z-A', 'la': 'Legends: Arceus'}

# Clip files are <stem>_<series><num:4>_<name>.tranm; the series digit is the animation set
# (0 = on the ground, 1 = battle, 2 = flying/floating, …). Roles are matched by name within one set.
ROLE_CLIPS = [
    ('battlewait', ['battlewait01_loop', 'defaultwait01_loop']),
    ('attack', ['attack01', 'attack02', 'attack03_start']),
    ('rangeattack', ['rangeattack01', 'rangeattack01_start', 'rangeattack02_start']),
    ('damage', ['damage01', 'damage01_start', 'damage02']),
    ('down', ['down01_start']),
    ('roar', ['roar01']),
    ('stepin', ['stepin01_start', 'stepout01_start', 'jumpup01_start']),
]
REGION = {11: 'Alola', 31: 'Galar', 41: 'Hisui', 51: 'Paldea'}
MEMBER = re.compile(r'(?:^|/)pm(\d{4})/(pm\d{4}_(\d{2})_(\d{2}))/(.+)$')


def to_id(s):
    s = unicodedata.normalize('NFD', s)
    return re.sub(r'[^a-z0-9]', '', ''.join(c for c in s if not unicodedata.combining(c)).lower())


# ------------------------------------------------------------------ species mapping

class Mapper:
    def __init__(self, dex, ids):
        self.dex = dex
        self.base = {}  # national -> base species entry
        for sid, s in dex.items():
            if not s['forme'] and s['num'] not in self.base:
                self.base[s['num']] = dict(s, id=sid)
        self.num_by_name = {to_id(s['name']): n for n, s in self.base.items()}
        self.dev_names = {int(k): v for k, v in ids['byName'].items()}
        self.d9, self.first9 = ids['gen9InternalToNationalDelta'], ids['gen9First']
        self.shift, self.dlc_start, self.dlc_shift = ids['gen9FolderShift'], ids['gen9DlcFolderStart'], ids['gen9DlcFolderShift']

    def national(self, dev):
        if 1 <= dev <= 649:
            return dev
        if dev in self.dev_names:
            return self.num_by_name.get(to_id(self.dev_names[dev]))
        if dev >= 1010:
            internal = dev - (self.dlc_shift if dev >= self.dlc_start else self.shift)
            k = internal - self.first9
            n = internal + self.d9[k] if 0 <= k < len(self.d9) else internal
            return n if n in self.base else None
        return None

    def key(self, dev, ff, gg, alt_count, has_base=True):
        """Folder numbers -> (species id, female) or None when not safely mappable."""
        n = self.national(dev)
        if not n:
            return None
        b = self.base[n]
        order = b.get('formeOrder') or [b['name']]
        formes = [x for x in order if x != b['name']]
        female = ff == 1
        if gg in REGION:
            reg = [x for x in formes if x.split('-', 1)[1].startswith(REGION[gg])]
            if ff in (0, 1):
                if reg:
                    return (to_id(reg[0]), female)
                # A regional-tagged folder with no such forme in Showdown is the species' only
                # model (Clodsire); otherwise it is a variant Showdown doesn't track: skip it.
                return (b['id'], female) if not has_base and not alt_count else None
            if 11 <= ff < 50 and ff - 11 < len(reg):
                return (to_id(reg[ff - 11]), False)
            return None
        if gg != 0:
            return None  # e.g. Ogerpon's Terastal variants (_99)
        if ff == 0:
            return (b['id'], False)
        if ff == 1:
            fem = [x for x in formes if x.endswith('-F')]
            return (to_id(fem[0]), False) if fem else (b['id'], True)
        if 51 <= ff <= 59:
            megas = [x for x in formes if '-Mega' in x or x.endswith('-Primal')]
            return (to_id(megas[ff - 51]), False) if ff - 51 < len(megas) else None
        if 11 <= ff < 50:
            alt = [x for x in order if not re.search(r'-(Mega|Gmax|Alola|Galar|Hisui|Paldea|Totem)', x)]
            if alt_count == len(alt) and ff - 11 < len(alt):
                return (to_id(alt[ff - 11]), False)
            if ff == 11 and not has_base:  # species stored only as forms: first form = default
                return (b['id'], False)
        return None


# ------------------------------------------------------------------ archive index

def index_archives(archives):
    """{game: {folder: {relpath: (zip path, member)}}}"""
    idx = {}
    for game, stems in GAMES:
        folders = idx.setdefault(game, {})
        for stem in stems:
            zp = os.path.join(archives, stem + '.zip')
            if not os.path.isfile(zp):
                print('  (not found, skipped) %s' % zp)
                continue
            with zipfile.ZipFile(zp) as z:
                for name in z.namelist():
                    m = MEMBER.search(name)
                    if m and not name.endswith('/'):
                        folders.setdefault(m.group(2), {}).setdefault(m.group(5), (zp, name))
    return idx


def plan(idx, mapper, shiny=True):
    """Pick one (game, folder, variant) per key, by game priority."""
    chosen, skipped = {}, []
    for game, _ in GAMES:
        folders = idx.get(game, {})
        alt_counts, bases = {}, set()
        for f in folders:
            if f.endswith('_00_00'):
                bases.add(int(f[2:6]))
            dev, ff, gg = int(f[2:6]), int(f[7:9]), int(f[10:12])
            if gg == 0 and 11 <= ff < 50:
                alt_counts[dev] = alt_counts.get(dev, 0) + 1
        for f in sorted(folders, key=lambda x: (x[2:6], x[7:9] != '00', x)):
            files = folders[f]
            if not any(p.endswith('.trmdl') for p in files):
                continue
            dev, ff, gg = int(f[2:6]), int(f[7:9]), int(f[10:12])
            k = mapper.key(dev, ff, gg, alt_counts.get(dev, 0), dev in bases)
            if not k:
                skipped.append('%s/%s' % (game, f))
                continue
            sid, female = k
            base_key = sid + ('-f' if female else '')
            has_rare = any(re.search(r'_rare\.trmtr$', p) for p in files)
            for variant in (('normal', 'shiny') if shiny and has_rare else ('normal',)):
                key = base_key + ('-shiny' if variant == 'shiny' else '')
                if key not in chosen:
                    chosen[key] = (game, f, variant)
    return chosen, skipped


# ------------------------------------------------------------------ conversion

def pick_clips(files, stem):
    series = {}
    for rel in files:
        m = re.match(re.escape(stem) + r'_(\d)\d{4}_([a-z0-9_]+)\.tranm$', os.path.basename(rel), re.I)
        if m:
            series.setdefault(int(m.group(1)), {}).setdefault(m.group(2).lower(), rel)
    best = []
    for sid in sorted(series, key=lambda x: (x != 1, x)):  # battle set first on ties
        names, out = series[sid], []
        for role, prefs in ROLE_CLIPS:
            hit = next((names[p] for p in prefs if p in names), None)
            if hit:
                out.append((role, hit))
        if len(out) > len(best):
            best = out
    return best


_ZIPS = {}


def _zip(path):
    # Opening a big archive re-reads its whole directory (20k-80k entries): keep them open.
    z = _ZIPS.get(path)
    if z is None:
        z = _ZIPS[path] = zipfile.ZipFile(path)
    return z


def convert(zt, idx, game, folder, variants, work, texture_size):
    files = idx[game][folder]
    cached = {v: os.path.join(work, game, '%s_%s.glb' % (folder, v)) for v in variants}
    clips = pick_clips(files, folder)
    if all(os.path.exists(p) for p in cached.values()):
        if all(len(glb_clips(p)) >= len(clips) for p in cached.values()):
            return cached
        for p in cached.values():  # converted before a better clip set was found: redo
            os.remove(p)
    anim_src = files
    if not clips:  # e.g. a gender variant without its own clips: borrow the default form's
        base = folder[:7] + '00_00'
        anim_src = idx[game].get(base, {})
        clips = pick_clips(anim_src, base)
    tmp = tempfile.mkdtemp(prefix='ps3d-')
    try:
        def extract(rel, src):
            zp, member = src[rel]
            dst = os.path.join(tmp, rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with _zip(zp).open(member) as r, open(dst, 'wb') as w:
                shutil.copyfileobj(r, w)
            return dst
        for rel in files:
            if not rel.endswith('.tranm'):
                extract(rel, files)
        anims = []
        for role, rel in clips:
            try:
                a = zt.Animation(extract(rel, anim_src))
                a.name = role
                anims.append(a)
            except Exception:  # noqa: BLE001 - a broken clip should not lose the model
                pass
        trmdl = next(os.path.join(tmp, r) for r in files if r.endswith(folder + '.trmdl'))
        mats = zt.material_variants(trmdl)
        outs = {}
        for variant in variants:
            out = os.path.join(work, game, '%s_%s.glb' % (folder, variant))
            if not os.path.exists(out):
                mat = mats.get('Shiny') if variant == 'shiny' else None
                if variant == 'shiny' and not mat:
                    continue
                model = zt.Model(trmdl, [mat] if mat else None)
                os.makedirs(os.path.dirname(out), exist_ok=True)
                zt.export_glb(model, anims, out + '.part', texture_size=texture_size)
                os.replace(out + '.part', out)
            outs[variant] = out
        return outs
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def glb_clips(path):
    with open(path, 'rb') as f:
        head = f.read(20)
        n = int.from_bytes(head[12:16], 'little')
        j = json.loads(f.read(n))
    return [a.get('name', '') for a in j.get('animations', [])]


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


# ------------------------------------------------------------------ main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--lumiose')
    ap.add_argument('--archives', required=True)
    ap.add_argument('--dex', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--base-pack')
    ap.add_argument('--work', default=os.path.expanduser('~/pokemon-3d-assets/game-glb'))
    ap.add_argument('--texture-size', type=int, default=512)
    ap.add_argument('--no-shiny', action='store_true')
    ap.add_argument('--plan-only', action='store_true')
    args = ap.parse_args()

    mapper = Mapper(json.load(open(args.dex)), json.load(open(os.path.join(HERE, 'model-ids.json'))))
    print('Indexing archives…')
    idx = index_archives(os.path.expanduser(args.archives))
    chosen, skipped = plan(idx, mapper, shiny=not args.no_shiny)
    by_game = {}
    for g, _, _ in chosen.values():
        by_game[g] = by_game.get(g, 0) + 1
    species = {k.split('-')[0] for k in chosen}
    print('Plan: %d models (%s), %d species/formes; %d folders not mappable (skipped)'
          % (len(chosen), ', '.join('%s %d' % (GAME_LABEL[g], n) for g, n in by_game.items()), len(species), len(skipped)))
    os.makedirs(args.work, exist_ok=True)
    with open(os.path.join(args.work, 'plan.json'), 'w') as f:
        json.dump({'chosen': chosen, 'skipped': skipped}, f, indent=0)
    if args.plan_only:
        return

    sys.path.insert(0, os.path.abspath(os.path.expanduser(args.lumiose)))
    import za_trinity as zt  # noqa: E402

    jobs = {}
    for key, (g, f, v) in chosen.items():
        jobs.setdefault((g, f), set()).add(v)
    done, failed, t0 = {}, [], time.time()
    for i, ((g, f), variants) in enumerate(sorted(jobs.items())):
        try:
            done[(g, f)] = convert(zt, idx, g, f, sorted(variants), args.work, args.texture_size)
        except Exception as e:  # noqa: BLE001
            failed.append({'game': g, 'folder': f, 'error': '%s: %s' % (type(e).__name__, e), 'trace': traceback.format_exc(limit=3)})
        if i % 10 == 0 or i == len(jobs) - 1:
            el = time.time() - t0
            eta = el / (i + 1) * (len(jobs) - i - 1)
            print('  %d/%d converted, %d failed  (%.0f min left)' % (i + 1, len(jobs), len(failed), eta / 60), flush=True)

    # ---- pack
    entries, manifest = [], {'schema': 1, 'packId': 'personal-game-models', 'packVersion': time.strftime('%Y-%m-%d'), 'models': {}}
    for key, (g, f, v) in sorted(chosen.items()):
        path = done.get((g, f), {}).get(v)
        if not path:
            continue
        rel = 'models/%s/%s' % (g, os.path.basename(path))
        entries.append((rel, path))
        manifest['models'][key] = {'path': rel, 'sha256': sha256(path), 'bytes': os.path.getsize(path),
                                   'clips': glb_clips(path), 'source': 'personal game files (%s)' % GAME_LABEL[g],
                                   'license': 'Pokémon IP — personal use only'}
    entries = list(dict(entries).items())
    base_added = 0
    base = zipfile.ZipFile(args.base_pack) if args.base_pack else None
    if base:
        bm = json.loads(base.read('asset-manifest.json'))['models']
        for key, e in bm.items():
            if key not in manifest['models']:
                manifest['models'][key] = e
                base_added += 1
    out = os.path.expanduser(args.out)
    tmp_out = out + '.part'
    with zipfile.ZipFile(tmp_out, 'w', zipfile.ZIP_STORED, allowZip64=True) as z:
        z.writestr('asset-manifest.json', json.dumps(manifest))
        for rel, path in entries:
            z.write(path, rel)
        if base:
            wanted = {e['path'] for k, e in manifest['models'].items() if not e['source'].startswith('personal game')}
            for name in sorted(wanted):
                with base.open(name) as r, z.open(name, 'w', force_zip64=False) as w:
                    shutil.copyfileobj(r, w)
    os.replace(tmp_out, out)
    with open(os.path.join(args.work, 'build-log.json'), 'w') as f:
        json.dump({'failed': failed, 'skipped': skipped}, f, indent=1)
    size = os.path.getsize(out) / 2**30
    print('Done: %s  (%.2f GB)  %d game models, %d from the base pack, %d failures (see %s)'
          % (out, size, len(manifest['models']) - base_added, base_added, len(failed), os.path.join(args.work, 'build-log.json')))


if __name__ == '__main__':
    main()
