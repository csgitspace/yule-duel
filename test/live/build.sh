#!/bin/sh
# Builds the TEST copy of the backend into $1 (a folder holding the TEST project's .clasp.json):
# the real apps-script files plus Test.gs, with one extra route for test actions.
set -e
OUT="$1"
ROOT="$(dirname "$0")/../.."
cp "$ROOT/apps-script/Email.gs" "$ROOT/apps-script/Engine.gs" "$ROOT/apps-script/Game.gs" "$ROOT/apps-script/appsscript.json" "$(dirname "$0")/Test.gs" "$OUT/"
sed "s|  if (req.action === 'lineup') return apiLineup(req);|  if (req.action === 'test') return testApi(req);\n  if (req.action === 'lineup') return apiLineup(req);|" \
  "$ROOT/apps-script/Code.gs" > "$OUT/Code.gs"
grep -q "testApi(req)" "$OUT/Code.gs" || { echo "route injection failed" >&2; exit 1; }
