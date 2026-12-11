"""Download the OSM road extract around the course (Overpass API) -> tools/.cache/osm_ways.json"""
import os
import urllib.parse
import urllib.request

ENDPOINTS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
QUERY = "[out:json][timeout:120];(way[highway](34.819,137.360,34.848,137.395);way[leisure](34.82,137.36,34.84,137.39););out geom;"

os.makedirs("tools/.cache", exist_ok=True)
for ep in ENDPOINTS:
    try:
        data = urllib.parse.urlencode({"data": QUERY}).encode()
        body = urllib.request.urlopen(ep, data=data, timeout=180).read()
        if body.lstrip().startswith(b"{"):
            open("tools/.cache/osm_ways.json", "wb").write(body)
            print("ok", ep, len(body))
            break
        print("non-json from", ep)
    except Exception as e:  # noqa: BLE001
        print("failed", ep, e)
