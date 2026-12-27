#!/bin/sh
# Stages WebDSH's site from the page's build (web/dist: npm --prefix web run build, with the Host tree in its dsh/) into
# deploy/dist/public, without webpod/: pods boot in the execution origin, from its own copies of WebPod's files, not
# from the site's. Copies _headers, with a rule for each file under webdsh/ and assets/ without a content hash in its
# name (Vite's <name>-<8 characters>.<ext>), which is revalidated, not cached for good. Fails on a file over 22 MiB (Workers static assets take files up to 25 MiB) and on
# a build without the Host tree.
# Usage: deploy/build.sh [<web dist>]   (default: web/dist)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dist=$(cd "${1:-$here/../web/dist}" && pwd)
[ -f "$dist/index.html" ] || { echo "no $dist/index.html: build the page first (npm --prefix web run build)" >&2; exit 1; }
[ -f "$dist/dsh/dsh-tree.json" ] || { echo "no $dist/dsh/dsh-tree.json: pack the Host tree first (node pack/pack.mjs)" >&2; exit 1; }

rm -rf "$here/dist"
mkdir -p "$here/dist/public"
for f in "$dist"/* "$dist"/.[!.]*; do
  [ -e "$f" ] && [ "$(basename "$f")" != webpod ] && cp -R "$f" "$here/dist/public/"
done
cp "$here/_headers" "$here/dist/public/_headers"
unhashed=$(cd "$here/dist/public" && find webdsh assets -type f 2>/dev/null | grep -vE -- '-[A-Za-z0-9_-]{8}\.[A-Za-z0-9.]+$' | sort || true)
for f in $unhashed; do
  printf '/%s\n  ! Cache-Control\n  Cache-Control: no-cache\n' "$f" >> "$here/dist/public/_headers"
done
rules=$(grep -c '^/' "$here/dist/public/_headers")
[ "$rules" -le 100 ] || { echo "_headers: $rules rules, over the 100 static assets take" >&2; exit 1; }

big=$(find "$here/dist/public" -type f -size +22528k)
if [ -n "$big" ]; then
  echo "over 22 MiB (Workers static assets take files up to 25 MiB):" >&2
  echo "$big" >&2
  exit 1
fi
echo "site: $here/dist/public ($(find "$here/dist/public" -type f | wc -l | tr -d ' ') files, $(du -sh "$here/dist/public" | cut -f1))"
