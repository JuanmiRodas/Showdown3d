#!/bin/bash
# One command: your game archives (+ the Pokemon-3D-api models as fallback) -> one personal pack.
#   bash tools/trinity/build-all.sh [archives folder] [Pokemon-3D-api assets folder] [output zip]
# Personal use only: never publish the archives, the cache or the pack.
set -euo pipefail
cd "$(dirname "$0")/../.."
ARCHIVES="${1:-$HOME/Downloads/3Dmodels}"
API_ASSETS="${2:-$HOME/pokemon-3d-assets}"
OUT="${3:-$HOME/showdown3d-pack.zip}"
LUMIOSE="${LUMIOSE:-$HOME/lumiose}"
TMP="${TMPDIR:-/tmp}/ps3d-build"; mkdir -p "$TMP"

[ -f "$LUMIOSE/za_trinity.py" ] || git clone https://github.com/nibinemui/Lumiose-Toolkit "$LUMIOSE"
python3 -c "import numpy, PIL" 2>/dev/null || pip3 install numpy Pillow
[ -d node_modules/pokemon-showdown ] || npm ci
node tools/build.mjs >/dev/null
node tools/trinity/dex-export.mjs "$TMP/dex.json"

BASE=()
if [ -d "$API_ASSETS" ]; then
  echo "== Fallback models from $API_ASSETS"
  node tools/make-pack.mjs --src "$API_ASSETS" --out "$TMP/base-pack.zip"
  BASE=(--base-pack "$TMP/base-pack.zip")
fi

echo "== Converting game models (resumable; cached in ~/pokemon-3d-assets/game-glb)"
python3 tools/trinity/build_pack.py --lumiose "$LUMIOSE" --archives "$ARCHIVES" \
  --dex "$TMP/dex.json" --out "$OUT" "${BASE[@]}" --texture-size "${TEXTURE_SIZE:-512}" ${EXTRA_ARGS:-}
rm -f "$TMP/base-pack.zip"
echo "== Copy $OUT to your phone and import it in the app (Settings → 3D → Import pack)."
