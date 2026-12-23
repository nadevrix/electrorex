#!/usr/bin/env bash
# Prepares .work: three.js, and the CC0 materials of Poly Haven. Nothing here goes into the web app.
set -euo pipefail
cd "$(dirname "$0")"
root=../..
mkdir -p .work/{art,lib,frames,png,seq}
ln -sf ../{studio,still,film,mosquito}.js ../page.html .work/
ln -sf "../$root"/apps/web/src/scene/{objects,dino}.js .work/
for f in "$root"/apps/web/public/art/*.webp; do ln -sf "../../$f" .work/art/; done
fonts=$root/apps/web/node_modules
cp -L "$fonts/@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff2" .work/dela.woff2
cp -L "$fonts/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2" .work/schib.woff2
[ -d .work/lib/package ] || curl -fsSL https://registry.npmjs.org/three/-/three-0.180.0.tgz | tar -xz -C .work/lib
ph=https://dl.polyhaven.org/file/ph-assets
for t in brown_mud_leaves_01 mossy_rock; do
  for m in diff:diffuse nor_gl:nor_gl arm:arm; do
    out=.work/art/$t-${m#*:}.jpg
    [ -s "$out" ] || curl -fsSL "$ph/Textures/jpg/1k/$t/${t}_${m%%:*}_1k.jpg" -o "$out"
  done
done
[ -s .work/art/studio.hdr ] || curl -fsSL "$ph/HDRIs/hdr/1k/studio_small_09_1k.hdr" -o .work/art/studio.hdr
echo "Ready. Now: python3 serve.py"
