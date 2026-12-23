#!/usr/bin/env python3
"""Build flight-card-pwa/data/ilsdb.json: the airports of divdb.json that have
an ILS or localizer, so the diversion rating can mark down one that only has a
VOR, NDB or RNP approach.

Usage: python3 scripts/build-ilsdb.py <nav.dat>
  nav.dat - X-Plane / FlightGear navaids (Robin A. Peel, GNU GPL v2),
            https://gitlab.com/flightgear/fgdata/-/raw/next/Navaids/nav.dat.gz
            (cycle 2013.10: old, so the app says "listed" and never marks a
            large airport down on it)

data/approaches.json (from the AIPs) wins wherever it has the airport.
"""
import json, os, sys
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'flight-card-pwa', 'data')
db = json.load(open(os.path.join(root, 'divdb.json')))['a']
have = set()
with open(sys.argv[1], encoding='latin-1') as fh:
    for line in fh:
        f = line.split()
        if len(f) > 9 and f[0] in ('4', '5') and f[8] in db:
            have.add(f[8])
json.dump({'v': '2013.10', 'src': 'X-Plane/FlightGear nav.dat 2013.10 (c) Robin A. Peel, GNU GPL v2', 'ils': sorted(have)},
          open(os.path.join(root, 'ilsdb.json'), 'w'), separators=(',', ':'))
big = [k for k, a in db.items() if a[6] == 2]
print(len(have), 'of', len(db), '| large without:', [k for k in big if k not in have and k[0] in 'LEOH'][:60])
near = [k for k, a in db.items() if a[6] != 2 and k not in have and k[:2] in ('LG','LT','LI','LD','LY','LC','LB','LP','LE','LF','LQ','LA','LW','LS','ED','LO')]
print(len(near), near)
