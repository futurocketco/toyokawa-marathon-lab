#!/bin/sh
# Downloads the sources of data/traffic.json into tools/.cache/traffic (not committed).
set -eu
mkdir -p "$(dirname "$0")/.cache/traffic"; cd "$(dirname "$0")/.cache/traffic"
OVERPASS=${OVERPASS:-https://overpass-api.de/api/interpreter}
BBOX=34.788,137.312,34.874,137.428
q() { curl -sf -m 200 -A osm-build/1.0 --data-urlencode "data=$2" "$OVERPASS" -o "$1"; sleep 5; }
q ways.json "[out:json][timeout:170];way[\"highway\"~\"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)(_link)?\$\"]($BBOX);out geom;"
q sig.json "[out:json][timeout:90];node[\"highway\"=\"traffic_signals\"][\"name\"]($BBOX);out tags center;"
# FY2021 road traffic census, Aichi: section table and hourly table (CP932)
for f in kasyo23 zkntrf23; do curl -sf "https://www.mlit.go.jp/road/census/r3/data/csv/$f.csv" -o "$f.csv"; done
