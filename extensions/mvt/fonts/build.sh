#!/usr/bin/env bash
#
# Builds the label font atlas of the extension with the engine tooling (fonts/msdf-atlas-gen).
# The atlas has to be 1024x1024 as the engine fonts: all fonts of a renderer share one texture array.
#
# The font is Google Sans, under the SIL Open Font License (OFL-GoogleSans.txt). The license goes with
# the atlas, which is made of the font. It is the variable font, taken at the regular weight and
# the grade -50: the names are light on dark ground, where letters look heavier than they are,
# and the grade makes the strokes thinner without changing the width of the letters.
#
# Usage: fonts/build.sh               Google Sans, GRAD and WGHT set its grade and weight
#        fonts/build.sh font.ttf Face  another font
#
set -euo pipefail

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$dir/../../.." && pwd)"

out="$dir/../public/fonts"

if [ -n "${1:-}" ]; then
  face="${2:?face name}"
  input=(-font "$1")
else
  font="$dir/GoogleSans[GRAD,opsz,wght].ttf"
  face="GoogleSans-Regular-LGC"
  if [ ! -f "$font" ]; then
    echo "No $font" >&2
    echo "It is in https://github.com/google/fonts/tree/main/ofl/googlesans" >&2
    exit 1
  fi
  input=(-varfont "$font?GRAD=${GRAD:--50}&wght=${WGHT:-400}")
fi

mkdir -p "$out"

"$root/fonts/msdf-atlas-gen" \
  "${input[@]}" \
  -charset "$dir/charset.txt" \
  -type mtsdf \
  -dimensions 1024 1024 \
  -size "${SIZE:-28}" \
  -pxrange "${PXRANGE:-12}" \
  -pxpadding 1 \
  -format png \
  -imageout "$out/$face.png" \
  -json "$out/$face.json"

if [ -z "${1:-}" ]; then
  cp "$dir/OFL-GoogleSans.txt" "$out/OFL-GoogleSans.txt"
fi
