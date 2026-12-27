#!/bin/bash
# film/encode.sh PNG_DIR CLOSING_PNG OUT_DIR  -> OUT_DIR/{lg,sm}/0000.webp and OUT_DIR/closing.webp
set -euo pipefail
export out=$3
mkdir -p "$out"/{lg,sm}
enc() { b=$(basename "$1" .png); cwebp -quiet -q 74 -alpha_q 85 -m 6 -sharp_yuv "$1" -o "$out/lg/$b.webp"; cwebp -quiet -q 72 -alpha_q 85 -m 6 -resize 720 720 "$1" -o "$out/sm/$b.webp"; }
export -f enc
find "$1" -name '*.png' -print0 | xargs -0 -P 8 -I{} bash -c 'enc "$1"' _ {}
cwebp -quiet -q 80 -m 6 "$2" -o "$out/closing.webp"
du -sh "$out"/*
