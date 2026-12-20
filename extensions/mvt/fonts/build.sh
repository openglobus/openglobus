#!/usr/bin/env bash
#
# Builds the label font atlases of the extension with the engine tooling (fonts/msdf-atlas-gen).
# An atlas has to be 1024x1024 as the engine fonts: all fonts of a renderer share one texture array.
# Both have the letters of charset.txt: Latin (Western and Central European, Vietnamese), Greek and Cyrillic.
#
# Arial-Regular-LGC, the default font of the labels, is made of fonts/arial.ttf of the repository, the file
# the arial atlas of the engine is made of. The engine atlas has a part of these letters only.
#
# GoogleSans-Regular-LGC is made of Google Sans, under the SIL Open Font License (OFL-GoogleSans.txt).
# The license goes with the atlas, which is made of the font. It is the variable font, taken at the regular
# weight and the grade -50: the names are light on dark ground, where letters look heavier than they are,
# and the grade makes the strokes thinner without changing the width of the letters.
#
# The demo has the other fonts of the repository too (fonts/*.ttf), to try: "sandbox" makes their atlases
# in sandbox/fonts, which isn't a part of the package. A font has the letters of charset.txt it has glyphs of.
#
# Usage: fonts/build.sh               both, GRAD and WGHT set the grade and the weight of Google Sans
#        fonts/build.sh arial         Arial only
#        fonts/build.sh googlesans    Google Sans only
#        fonts/build.sh sandbox       the fonts of the demo
#        fonts/build.sh font.ttf Face another font, OUT sets the directory
#
set -euo pipefail

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$dir/../../.." && pwd)"

out="${OUT:-$dir/../public/fonts}"

# build Face msdf-atlas-gen font arguments...
build() {
  local face="$1"
  shift
  mkdir -p "$out"
  "$root/fonts/msdf-atlas-gen" \
    "$@" \
    -charset "$dir/charset.txt" \
    -type mtsdf \
    -dimensions 1024 1024 \
    -size "${SIZE:-28}" \
    -pxrange "${PXRANGE:-12}" \
    -pxpadding 1 \
    -format png \
    -imageout "$out/$face.png" \
    -json "$out/$face.json"
}

arial() {
  local font="$root/fonts/arial.ttf"
  if [ ! -f "$font" ]; then
    echo "No $font" >&2
    exit 1
  fi
  build "Arial-Regular-LGC" -font "$font"
}

googlesans() {
  local font="$dir/GoogleSans[GRAD,opsz,wght].ttf"
  if [ ! -f "$font" ]; then
    echo "No $font" >&2
    echo "It is in https://github.com/google/fonts/tree/main/ofl/googlesans" >&2
    exit 1
  fi
  build "GoogleSans-Regular-LGC" -varfont "$font?GRAD=${GRAD:--50}&wght=${WGHT:-400}"
  cp "$dir/OFL-GoogleSans.txt" "$out/OFL-GoogleSans.txt"
}

case "${1:-}" in
  "")
    arial
    googlesans
    ;;
  arial)
    arial
    ;;
  googlesans)
    googlesans
    ;;
  sandbox)
    out="$dir/../sandbox/fonts"
    for name in Roboto-Regular Karla-Light Karla-Medium Karla-Bold Karla-Italic Ephesis-Regular; do
      build "$name-LGC" -font "$root/fonts/$name.ttf"
    done
    ;;
  *)
    build "${2:?face name}" -font "$1"
    ;;
esac
