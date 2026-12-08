#!/usr/bin/env bash
#
# Builds the label font atlas of the extension with the engine tooling (fonts/msdf-atlas-gen).
# The atlas has to be 1024x1024 as the engine fonts: all fonts of a renderer share one texture array.
#
# Usage: fonts/build.sh [font.ttf] [face name]
#
set -euo pipefail

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$dir/../../.." && pwd)"

font="${1:-$root/fonts/Roboto-Regular.ttf}"
face="${2:-Roboto-Regular-LGC}"
out="$dir/../public/fonts"

mkdir -p "$out"

"$root/fonts/msdf-atlas-gen" \
  -font "$font" \
  -charset "$dir/charset.txt" \
  -type mtsdf \
  -dimensions 1024 1024 \
  -size "${SIZE:-28}" \
  -pxrange "${PXRANGE:-12}" \
  -pxpadding 1 \
  -format png \
  -imageout "$out/$face.png" \
  -json "$out/$face.json"
