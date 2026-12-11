"""Build data/courses.geojson and data/km-markers.geojson from routed course lines.

Usage (from repo root):
  python3 tools/fetch_osm.py            # -> tools/.cache/osm_ways.json (OSM extract, ODbL)
  python3 tools/mkspec.py '{"out":"tools/.cache/spec.json"}'
  python3 tools/route.py tools/.cache/osm_ways.json tools/.cache/spec.json tools/.cache/courses_raw.json
  python3 tools/build_data.py tools/.cache/courses_raw.json
"""
import json
import math
import sys

SRC_URL = "https://www.city.toyokawa.lg.jp/material/files/group/48/2025boshuyoko.pdf"
REG_URL = "https://www.city.toyokawa.lg.jp/material/files/group/48/toyokawacitymkisei.pdf"

COURSES = {
    "10k": dict(name="マラソン 10km", name_en="Marathon 10km", nominal_km=10, color="#22e5ff",
                start="10:30", limit_min=70, capacity=1300,
                divisions="1〜5部（高校生以上男子・40/50/60歳以上男子・高校生以上女子）",
                cutoffs=["10:37", "10:44", "10:51", "10:58", "11:05", "11:12", "11:19", "11:26", "11:33"]),
    "5k": dict(name="マラソン 5km", name_en="Marathon 5km", nominal_km=5, color="#ff8a1f",
               start="10:45", limit_min=40, capacity=700,
               divisions="6〜9部（高校生以上男女・50歳以上男女）",
               cutoffs=["10:53", "11:01", "11:09", "11:17"]),
    "3k": dict(name="マラソン 3km / ジョギング 3km", name_en="3km / Jogging 3km", nominal_km=3, color="#c56bff",
               start="10:55", limit_min=30, capacity=1200,
               divisions="10・11部（中学生男女）、ジョギングの部（小学生以上男女）",
               cutoffs=["11:05", "11:15"]),
}


def hav(a, b):
    r = 6371008.8
    lo1, la1 = map(math.radians, a)
    lo2, la2 = map(math.radians, b)
    x = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(x))


def main(path):
    raw = json.load(open(path))
    feats, marks = [], []
    for cid, meta in COURSES.items():
        pts = raw[cid]
        acc, nxt = 0.0, 1000
        for a, b in zip(pts, pts[1:]):
            d = hav(a, b)
            while acc + d >= nxt:
                t = (nxt - acc) / d
                k = nxt // 1000
                cut = meta["cutoffs"][k - 1] if k - 1 < len(meta["cutoffs"]) else None
                marks.append({"type": "Feature",
                              "geometry": {"type": "Point", "coordinates": [round(a[0] + (b[0] - a[0]) * t, 7),
                                                                            round(a[1] + (b[1] - a[1]) * t, 7)]},
                              "properties": {"course": cid, "km": k, "cutoff": cut, "positionAccuracy": "estimated"}})
                nxt += 1000
            acc += d
        props = dict(meta)
        props.update(id=cid, routed_length_m=round(acc),
                     status="official-derived",
                     status_label="2025年大会 公式コース図に基づく再現ルート（位置は概略）",
                     source=SRC_URL, source_regulation=REG_URL, edition="2025（第41回）",
                     method="公式コース図の経路・交差点をOpenStreetMap道路中心線に沿ってルーティング。競技場内は400mトラックを模式化。")
        feats.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": pts}, "properties": props})
        print(cid, round(acc), "m")
    meta = {"generated_by": "tools/build_data.py",
            "attribution": "コース経路: 豊川市「2025トヨカワシティマラソン大会 開催要項」コース図を基に作成 / 道路形状: © OpenStreetMap contributors (ODbL)"}
    json.dump({"type": "FeatureCollection", "metadata": meta, "features": feats},
              open("data/courses.geojson", "w"), ensure_ascii=False, indent=1)
    json.dump({"type": "FeatureCollection", "metadata": meta, "features": marks},
              open("data/km-markers.geojson", "w"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main(sys.argv[1])
