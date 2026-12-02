# Asset sources — inventory and redistribution assessment

Surveyed 2 Dec 2026. Numbers below were measured from the repositories (git
trees and GLB headers), not taken from READMEs, unless noted.

**Bottom line:** every surveyed source of Pokémon 3D models depicts characters
owned by Nintendo / Creatures / GAME FREAK, and most are extracted from official
games. A repository's MIT licence covers its *code*, not those models, and a
Sketchfab uploader's "CC-BY" tag cannot grant rights the uploader never had.
None of them can be safely bundled in a distributed APK. The app therefore
ships no models and installs user-supplied *asset packs* (import or download
from a user-entered URL), with integrity checks.

| Source | Contents (measured) | Rigged / animated | Clip naming → move-specific? | Size | Android | Redistribution |
|---|---|---|---|---|---|---|
| Pokemon-3D-api/assets | 1,322 GLB: 974 regular, 150 shiny, 56 mega, 15 mega-shiny, 17 Hisui, 12 Alola, 11 Galar, 10 G-Max, 25 multiform, etc. Maps to 971/1,025 base species and 1,088/1,342 Showdown formes exactly | 586/974 regular skinned; **134/974 animated** | Generic (idle/fight/ko/run…); none move-specific | 954 MiB total, avg 0.72 MiB, max 15 MiB; Draco + WebP, textures ≤1024² | Three.js loads as-is; Filament needs WebP→KTX2/PNG re-encode | README: "property of Nintendo/Creatures Inc./GAME FREAK". Downloaded from Sketchfab. **Not redistributable** |
| Pokemon-3D-api/Showcase | React/Vite viewer, no models | — | — | — | — | Code MIT |
| huanghdm88/pokemon-3d-models | 243 GLB (subset of the above, pinned), 31 procedural JS models | 161 skinned, **39 animated** | Official-game clip names (e.g. `…_20400_attack`, `…_20450_rangeattack`, `battlewait01_loop`, `down01_start`, `megaappeal`) — generic battle clips | 126 MiB | as above | 123 files carry an uploader "CC-BY-4.0" tag, 3 are NC; many titled "(Official)", "Pokedex 3d Pro" → game rips. **Not redistributable** |
| PoGo-Devs/PoGo-3D-Assets | Gen 1 only (151), FBX/C4D/Unity, from models-resource.com / roestudios | Partially rigged, animation mostly "No"/"in progress" | — | 466 MiB | needs conversion | Ripped (2016, abandoned). **Not redistributable** |
| KaikoClanworth1/Pokemon-Colosseum-Model-Viewer | Windows tool; exports FBX with skeleton + every clip from **your own** Colosseum disc dump | Yes (full battle clip sets) | Colosseum battle clips — generic attack/damage/faint | — | output must be converted | Tool is MIT; output is Nintendo/Genius Sonority data. Personal use only |
| 06wj/pokemon | Repository not reachable (clone asks for credentials; page fetch fails) | — | — | — | — | Unknown |
| play.pokemonshowdown.com/files/resources | `sprites.zip` 848.79 MiB, `audio.zip` 229.35 MiB (14 Jul 2026), plus 2023 snapshots | 2D sprites / cries / music | — | 1.05 GiB | fine | Showdown hosts these for its own client; contents are Nintendo IP (sprites, cries). Download on the user's device from Showdown, do not re-host |

## What this means for the product

1. **Default experience:** procedural placeholder models + full procedural
   move effects; everything else (protocol, HUD, effects, weather, hazards)
   works without any third-party art.
2. **Asset packs:** user imports a .zip or enters a manifest URL. The app
   verifies every file's SHA-256 and never contacts a CDN during battles.
3. **Legally clean path to real 3D models:** there is no free one. Real
   Pokémon models need either a licence from The Pokémon Company or a pack the
   user is entitled to supply. Commissioning original creature models would be
   clean but would no longer show real Pokémon. This is a product decision,
   not a technical one.
