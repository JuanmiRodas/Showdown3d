# Showdown 3D — Android Pokémon Showdown client with a 3D battle scene

**Interface:** [Showdown Arena](https://github.com/abhishekpradhan/pokemon-showdown-client) (AGPL-3.0), vendored in `arena/`
with small, documented patches (`arena/PS3D-PATCHES.md`): team builder, ladder, challenges, tournaments, chat,
replays, mobile layout. **Battlefield:** our 3D renderer, driven by the official Showdown battle engine, drawn behind
Arena's battle HUD. Build everything with `npm run android:web` (then Gradle), or let CI do it.

Login: guest names work. Registered accounts use Showdown's OAuth, which needs a client ID issued for the app
(see `arena/docs/self-hosting.md`) — not set up yet.

Status: **Phase 2 proof of concept** (engine bridge, 3D renderer, network client, asset manager, Android shell).

## Architecture in one paragraph

The official Showdown client's battle engine (`battle.ts` and friends, vendored
unmodified in `vendor/showdown-client/`) interprets every protocol line exactly
as play.pokemonshowdown.com does. Its 2D `BattleScene` is replaced by
`Scene3DAdapter` (`src/engine/scene-adapter.ts`), which implements the official
`BattleSceneStub` interface and emits renderer-agnostic `SceneCommand`s
(`src/engine/scene-commands.ts`). A Three.js/WebGL2 renderer
(`src/render/`) plays them inside a hardware-accelerated Android WebView. The
renderer is cosmetic only — it never computes damage or outcomes. The command
stream is the seam for a future native (Filament) renderer.

```
Showdown server ──ws──▶ ShowdownClient ──lines──▶ official Battle (vendored)
                                                    │  BattleSceneStub calls
                                                    ▼
                                             Scene3DAdapter ──SceneBatch──▶ BattleRenderer (Three.js)
                                                                              ▲
                                     local asset pack (manifest + GLB) ───────┘  (never a CDN)
```

## Layout

| Path | What |
|---|---|
| `vendor/showdown-client/` | Official client battle engine, AGPL-3.0, pinned commit |
| `src/engine/` | Scene adapter, command protocol, protocol→visual map, shims |
| `src/render/` | Three.js renderer, HUD, quality presets, model loader, move-effects library |
| `src/assets/` | Asset manifest, species→model resolution, integrity, LRU cache, clip classifier |
| `src/net/` | Showdown websocket + login client |
| `src/app/`, `web/` | PoC UI (online battle, offline demo / replay log) |
| `android/` | Kotlin app: WebView host, local asset serving, login bridge, asset-pack download/import |
| `tools/` | Build, dex-data generation, demo logs, asset-manifest builder |
| `test/` | Protocol (simulated battles + gimmick fixtures), assets/effects, network parsing |

## Build & test

```bash
npm install
npm test                 # builds, then runs 29 tests (28 simulated battles through the official engine)
npm run android:web      # copies dist/web into android/app/src/main/assets/web
cd android && ./gradlew assembleDebug   # requires Android SDK (see note below)
```

Open `dist/web/index.html?autodemo` through any static server to watch an offline demo battle.

## Asset packs

The app ships **no Pokémon models**. It loads a *pack* = `asset-manifest.json`
+ files (GLB etc.) with SHA-256 per file, installed by import (.zip) or by
resumable download from a URL the user enters. Build a manifest for a folder
you are entitled to use with:

```bash
node tools/build-asset-manifest.mjs --dir <packRoot> --pack-id my-pack --out <packRoot>/asset-manifest.json
```

Missing models fall back to a procedural placeholder — never to a remote URL.
See `docs/ASSET-SOURCES.md` for the licensing assessment of every surveyed source.

## Making a personal 3D pack (Pokemon-3D-api models)

Needs Node.js 20+ and ~2 GB free disk. The models are Nintendo / Creatures / GAME FREAK
property: build the pack for your own phone only and never publish it.

```bash
git clone https://github.com/JuanmiRodas/Showdown3d && cd Showdown3d && npm ci
git clone --depth 1 https://github.com/Pokemon-3D-api/assets ../pokemon-3d-assets     # ~1 GB
npm run make-pack -- --src ../pokemon-3d-assets --out showdown3d-pack.zip         # ~835 MB, 1,275 models
```

Options: `--only-animated` (240 models, still ~760 MB: animated files are the big ones), `--no-shiny`.
Copy the zip to the phone, then in the app: **Play → Import pack (.zip)…**.

## Not yet verified

* The Android project has **not been compiled** in this environment (no Android SDK / Google Maven access).
* The live connection to `sim3.psim.us` has **not been tested** from here (outbound access blocked).
  Protocol handling is verified against the official simulator's output, but full compatibility must
  not be claimed until a real battle against a normal Showdown user has been played (Phase 2 exit criterion).

## Licences

This repository is AGPL-3.0-or-later because it bundles the AGPL Showdown client engine.
Third-party components: see `docs/DEPENDENCIES.md`.
