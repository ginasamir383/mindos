#!/bin/bash
# Deploy out/ to gh-pages. HTML/txt files are replaced; JS/CSS chunks accumulate
# so HTML cached by a visitor (GitHub Pages sends max-age=600) never points at a deleted chunk.
set -e
WT=/tmp/mindos-ghpages
PAT=$(cat ~/.secrets/mindos_gh_pat)
REMOTE="https://ginasamir383:${PAT}@github.com/ginasamir383/mindos.git"
[ -d "$WT" ] || git worktree add "$WT" gh-pages
cd "$WT"
git checkout gh-pages -q
git pull "$REMOTE" gh-pages -q
find . -mindepth 1 -maxdepth 1 ! -name '.git' ! -name '_next' -exec rm -rf {} +
rm -rf _next/static/css _next/static/media 2>/dev/null || true
mkdir -p _next/static
cp -r ~/mindos/web/out/. .
touch .nojekyll
git add -A
git commit -qm "${1:-Deploy MINDOS web}" || { echo "nothing to deploy"; exit 0; }
git push "$REMOTE" gh-pages 2>&1 | tail -1
