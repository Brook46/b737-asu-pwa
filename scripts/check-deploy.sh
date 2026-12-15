#!/usr/bin/env bash
# Post-deploy health check for all PWAs on GitHub Pages + the Cloudflare worker.
# Usage: scripts/check-deploy.sh
# Exits 0 if every endpoint returns 200, 1 otherwise.

set -u
BASE="https://brook46.github.io/b737-asu-pwa"
WORKER="https://b737-asu-pwa.alonbrookstein.workers.dev"
FAIL=0

check() {
  local label="$1" url="$2" code
  code=$(curl -sS -m 20 -o /dev/null -w "%{http_code}" "$url" 2>/dev/null)
  if [ "$code" = "200" ]; then
    printf 'PASS  %-3s  %s\n' "$code" "$label"
  else
    printf 'FAIL  %-3s  %s  (%s)\n' "${code:-ERR}" "$label" "$url"
    FAIL=1
  fi
}

echo "== ASU (root) =="
check "index"          "$BASE/"
check "app.js"         "$BASE/app.js"
check "sw.js"          "$BASE/sw.js"
check "qrh-800.json"   "$BASE/data/qrh-800.json"

echo "== Sub-apps =="
check "flight-card index"  "$BASE/flight-card-pwa/"
check "flight-card app.js" "$BASE/flight-card-pwa/app.js"
check "flight-card sw.js"  "$BASE/flight-card-pwa/sw.js"
if [ -d "$(dirname "$0")/../flight-card-beta" ]; then
  check "flight-card beta index" "$BASE/flight-card-beta/"
  check "flight-card beta sw.js" "$BASE/flight-card-beta/sw.js"
fi
check "duty-cal index"     "$BASE/duty-cal-pwa/"
check "duty-cal app.js"    "$BASE/duty-cal-pwa/app.js"
check "duty-cal kinds.js"  "$BASE/duty-cal-pwa/kinds.js"
check "duty-cal sw.js"     "$BASE/duty-cal-pwa/sw.js"
check "swap index"         "$BASE/swap-pwa/"
check "swap swap.js"       "$BASE/swap-pwa/swap.js"
check "swap roster.js"     "$BASE/swap-pwa/roster.js"
check "swap sw.js"         "$BASE/swap-pwa/sw.js"
check "gpws index"         "$BASE/gpws-pwa/"
check "pdf-knowledge index" "$BASE/pdf-knowledge-pwa/"
check "pdf-knowledge sw.js" "$BASE/pdf-knowledge-pwa/sw.js"
check "thermals index"     "$BASE/thermals-pwa/"
check "xcsky index"        "$BASE/xcsky-pwa/"
check "xcsky app.js"       "$BASE/xcsky-pwa/app.js"
check "xcsky sw.js"        "$BASE/xcsky-pwa/sw.js"
check "airline-radar index"    "$BASE/airline-radar-pwa/"
check "airline-radar app.js"   "$BASE/airline-radar-pwa/app.js"
check "airline-radar sw.js"    "$BASE/airline-radar-pwa/sw.js"
check "airline-radar adsb.js"  "$BASE/airline-radar-pwa/modules/adsb.js"
check "airline-radar airlines.js" "$BASE/airline-radar-pwa/modules/airlines.js"
check "debrief index"      "$BASE/debrief-pwa/"
check "debrief app.js"     "$BASE/debrief-pwa/app.js"
check "debrief sw.js"      "$BASE/debrief-pwa/sw.js"
check "debrief igc.js"     "$BASE/debrief-pwa/modules/igc.js"
check "debrief map3d.js"   "$BASE/debrief-pwa/modules/map3d.js"
check "737-inside index"   "$BASE/b737-systems-pwa/"
check "737-inside app.js"  "$BASE/b737-systems-pwa/app.js"
check "737-inside sw.js"   "$BASE/b737-systems-pwa/sw.js"
check "737-inside three"   "$BASE/b737-systems-pwa/vendor/three.module.min.js"
check "manual-ask index"   "$BASE/manual-ask/"
check "manual-ask sw.js"   "$BASE/manual-ask/sw.js"
check "debrief timeline.js" "$BASE/debrief-pwa/modules/timeline.js"
check "sky-club index"     "$BASE/sky-club-pwa/"
check "sky-club app.js"    "$BASE/sky-club-pwa/app.js"
check "sky-club sw.js"     "$BASE/sky-club-pwa/sw.js"
check "line-trim index"    "$BASE/line-trim-pwa/"
check "line-trim app.js"   "$BASE/line-trim-pwa/app.js"
check "line-trim sw.js"    "$BASE/line-trim-pwa/sw.js"
check "line-trim trim.js"  "$BASE/line-trim-pwa/modules/trim.js"
check "line-trim wings"    "$BASE/line-trim-pwa/data/wings/index.json"
check "sky-club astronomy-engine.js" "$BASE/sky-club-pwa/vendor/astronomy-engine.js"
check "sky-club orbits.js" "$BASE/sky-club-pwa/modules/orbits.js"

echo "== Cloudflare worker =="
check "worker /healthz"    "$WORKER/healthz"
check "worker /taf KJFK"   "$WORKER/taf?icao=KJFK"
check "worker /pge (Sky Monkeys takeoffs)" "$WORKER/pge?n=46.7&s=46.6&e=8.1&w=7.9&limit=5"

if [ "$FAIL" = "0" ]; then
  echo "ALL CHECKS PASSED"
else
  echo "SOME CHECKS FAILED"
fi
exit "$FAIL"
