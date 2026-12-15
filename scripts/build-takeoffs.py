#!/usr/bin/env python3
"""Build Sky Monkeys' bundled takeoff list from OpenStreetMap.

Paragliding takeoffs in OSM are tagged free_flying:site=takeoff, with the
launch directions in free_flying:site_orientation ("NE;E;SE") or direction
("NE-SE"). The app ships this snapshot so a launch never depends on a live
service being up (ParaglidingEarth and the public Overpass servers both go
down); live sources are merged on top at runtime.

Usage:
  python3 scripts/build-takeoffs.py                      # whole world
  python3 scripts/build-takeoffs.py --bbox 29.4,34.2,33.4,35.95
  python3 scripts/build-takeoffs.py --from-file overpass.json

Writes xcsky-pwa/data/takeoffs-osm.json. Data © OpenStreetMap contributors,
ODbL — the app credits OSM in the map attribution.
"""
import argparse, json, os, sys, time, urllib.parse, urllib.request

MIRRORS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]
OUT = os.path.join(os.path.dirname(__file__), '..', 'xcsky-pwa', 'data', 'takeoffs-osm.json')


def fetch(bbox):
    area = f'({bbox})' if bbox else ''
    q = f'[out:json][timeout:170];nwr["free_flying:site"="takeoff"]{area};out center tags;'
    for m in MIRRORS:
        for attempt in range(2):
            try:
                req = urllib.request.Request(m + '?data=' + urllib.parse.quote(q),
                                             headers={'User-Agent': 'SkyMonkeys-PWA build script'})
                with urllib.request.urlopen(req, timeout=180) as r:
                    body = r.read()
                if body.lstrip()[:1] == b'{':
                    return json.loads(body)
                print(f'{m}: not JSON (server error page)', file=sys.stderr)
            except Exception as e:  # busy / timeout — try again, then the next mirror
                print(f'{m}: {e}', file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    sys.exit('All Overpass servers failed — try again later.')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--bbox', help='south,west,north,east')
    ap.add_argument('--from-file', help='use a saved Overpass JSON result')
    a = ap.parse_args()
    data = json.load(open(a.from_file)) if a.from_file else fetch(a.bbox)

    out = []
    for e in data.get('elements', []):
        t = e.get('tags', {})
        if t.get('free_flying:site') != 'takeoff' or t.get('free_flying:paragliding') == 'no':
            continue
        lat = e.get('lat', (e.get('center') or {}).get('lat'))
        lon = e.get('lon', (e.get('center') or {}).get('lon'))
        orient = t.get('free_flying:site_orientation')
        rng = t.get('direction')
        if lat is None or lon is None or not (orient or rng):
            continue  # without launch directions we can't tell right side from wrong
        out.append({
            'id': f"osm-{e['type']}-{e['id']}",
            'n': t.get('name:en') or t.get('name') or 'Takeoff',
            'lat': round(lat, 5), 'lon': round(lon, 5),
            'ele': t.get('ele'),
            'o': orient, 'r': rng,
        })
    out.sort(key=lambda s: (s['lat'], s['lon']))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump({'source': 'OpenStreetMap contributors, ODbL',
                   'built': time.strftime('%Y-%m-%d'), 'sites': out}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(out)} takeoffs → {os.path.relpath(OUT)}')


if __name__ == '__main__':
    main()
