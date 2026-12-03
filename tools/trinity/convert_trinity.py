#!/usr/bin/env python3
"""
Convert extracted Trinity-engine Pokémon models (Scarlet/Violet, Legends: Arceus,
Legends: Z-A: .trmdl/.trmsh/.trskl/.tranm/.bntx) into GLB files for a PERSONAL
Showdown 3D asset pack, with the battle animations the app uses.

The heavy lifting (Trinity parsing, texture decoding, glTF writing) is done by
Lumiose-Toolkit's za_trinity.py (GPL-2.0, https://github.com/nibinemui/Lumiose-Toolkit),
which you download separately; this script only selects files and clips.

    python3 convert_trinity.py --lumiose <Lumiose-Toolkit dir> --src <dir containing pmXXXX folders>
                               --out <output dir> [--game sv] [--texture-size 1024] [--only 25,6,...]

Tested on Pikachu (pm0025): textures, skeleton and all 7 battle clips render in the app.

Output: <out>/<pm>_<form>_<variant>.glb (variant = normal | shiny) + convert-log.json.
Game files are Nintendo / Game Freak property: personal use only, never publish
the input or the output.
"""
import argparse, json, os, re, sys, time, traceback

# Battle-relevant clips, in preference order, per role. Names follow the
# games' "<id>_<name>" convention (pm0025_00_00_00400_attack01.tranm).
ROLE_CLIPS = [
    ('battlewait', ['10000_defaultwait01_loop', '00001_battlewait01_loop', '00000_defaultwait01_loop']),
    ('attack', ['10400_attack01', '00400_attack01', '00410_attack02']),
    ('rangeattack', ['10450_rangeattack01', '00450_rangeattack01', '00460_rangeattack02_start']),
    ('damage', ['10500_damage01', '00500_damage01', '00501_damage02']),
    ('down', ['10520_down01_start', '00520_down01_start']),
    ('roar', ['10300_roar01', '00300_roar01']),
    ('stepin', ['00145_stepout01_start', '00150_jumpup01_start']),
]


def pick_clips(model_dir, stem):
    names = {}
    for f in os.listdir(model_dir):
        m = re.match(re.escape(stem) + r'_(\d{5}_[a-z0-9_]+)\.tranm$', f, re.I)
        if m:
            names[m.group(1).lower()] = os.path.join(model_dir, f)
    chosen = []
    for role, prefs in ROLE_CLIPS:
        for p in prefs:
            if p in names:
                chosen.append((role, names[p]))
                break
    return chosen


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--lumiose', required=True)
    ap.add_argument('--src', required=True, help='folder that contains pm0001, pm0002, … directories')
    ap.add_argument('--out', required=True)
    ap.add_argument('--game', default='sv')
    ap.add_argument('--texture-size', type=int, default=1024)
    ap.add_argument('--only', default='', help='comma-separated dex numbers')
    ap.add_argument('--no-shiny', action='store_true')
    ap.add_argument('--base-only', action='store_true', help='only the default form (pmNNNN_00_00)')
    args = ap.parse_args()

    sys.path.insert(0, os.path.abspath(args.lumiose))
    import za_trinity as zt  # noqa: E402

    os.makedirs(args.out, exist_ok=True)
    only = {int(x) for x in args.only.split(',') if x.strip()}
    log = {'game': args.game, 'converted': [], 'failed': []}
    t0 = time.time()
    for pm in sorted(os.listdir(args.src)):
        m = re.match(r'pm(\d{4})$', pm)
        if not m or (only and int(m.group(1)) not in only):
            continue
        for form in sorted(os.listdir(os.path.join(args.src, pm))):
            if args.base_only and form != pm + '_00_00':
                continue
            mdir = os.path.join(args.src, pm, form)
            trmdl = os.path.join(mdir, form + '.trmdl')
            if not os.path.isfile(trmdl):
                # Legends: Arceus keeps meshes in mdl/
                alt = os.path.join(mdir, 'mdl', form + '.trmdl')
                if not os.path.isfile(alt):
                    continue
                trmdl = alt
            clips = pick_clips(os.path.dirname(trmdl), form) or pick_clips(mdir, form)
            variants = zt.material_variants(trmdl)
            for label, mat in variants.items():
                if label not in ('Normal', 'Shiny') or (label == 'Shiny' and args.no_shiny):
                    continue
                out = os.path.join(args.out, '%s_%s.glb' % (form, 'shiny' if label == 'Shiny' else 'normal'))
                if os.path.exists(out):
                    continue
                try:
                    model = zt.Model(trmdl, [mat] if mat else None)
                    anims = []
                    for role, path in clips:
                        a = zt.Animation(path)
                        a.name = role  # stable, app-readable clip names
                        anims.append(a)
                    zt.export_glb(model, anims, out, texture_size=args.texture_size)
                    log['converted'].append({'form': form, 'variant': label, 'clips': [r for r, _ in clips], 'bytes': os.path.getsize(out)})
                except Exception as e:  # noqa: BLE001
                    log['failed'].append({'form': form, 'variant': label, 'error': '%s: %s' % (type(e).__name__, e),
                                          'trace': traceback.format_exc(limit=3)})
            print('%s  %d ok, %d failed  (%.0fs)' % (pm, len(log['converted']), len(log['failed']), time.time() - t0), flush=True)
    with open(os.path.join(args.out, 'convert-log.json'), 'w') as f:
        json.dump(log, f, indent=1)
    print('done: %d GLBs, %d failures' % (len(log['converted']), len(log['failed'])))


if __name__ == '__main__':
    main()
