#!/bin/bash
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$REPO"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/bin:$HOME/node/bin:$PATH"

git fetch origin main
git checkout main
git pull --ff-only origin main

if grep -q '"date": "2026-12-23"' site/news/posts.json; then
  echo "La pieza 2026-12-23 ya está publicada en main; nada que hacer."
  exit 0
fi

git apply --binary autopilot/pistas/2026-12-23/publicar.patch
node scripts/maps/publish-robotaxis-world.js
cp autopilot/pistas/2026-12-23/pista-publicada.md autopilot/pista-editorial.md

node scripts/tools/check-local-assets.js
node scripts/tools/check-repo-hygiene.js

git add -A
git commit -m "feat: news diario robotaxis-diez-mil-europa-conductor (es/en)"
git push origin main

echo "Publicada la pieza del 2026-12-23:"
echo "  https://xn--maa-8ma.com/news/robotaxis-diez-mil-europa-conductor/"
echo "  https://xn--maa-8ma.com/en/news/robotaxis-ten-thousand-europe-driver/"
echo "  https://xn--maa-8ma.com/gallery/robotaxis-world/"
