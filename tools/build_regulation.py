"""Traffic-regulation segments from the city's 2025 regulation map (交通規制図).

Source: https://www.city.toyokawa.lg.jp/material/files/group/48/toyokawacitymkisei.pdf
        (linked from https://www.city.toyokawa.lg.jp/kanko_bunka_sports/sports/5/1/11582.html)
Red roads ("マラソンコースのため車輌の通行ができない道路") are traced onto OSM road centrelines.

Usage (repo root):
  python3 tools/build_regulation.py spec   > writes tools/.cache/reg_spec.json
  python3 tools/route.py tools/.cache/osm_ways.json tools/.cache/reg_spec.json tools/.cache/reg_raw.json
  python3 tools/build_regulation.py build  > writes data/regulation.geojson
"""
import json
import sys

P = dict(
    HONO3W=(34.8371841, 137.3641267),     # 豊川新城線 junction (north ladder road, west end)
    HONO3=(34.8401818, 137.370844),       # 穂ノ原3丁目
    HONO3E=(34.8402483, 137.3775934),     # 穂ノ原3丁目東
    HONO3_S1=(34.8372487, 137.3708852),
    HONO3_S=(34.8335886, 137.370948),     # 穂ノ原3丁目南
    LAD_A=(34.8371905, 137.3650142), LAD_B=(34.83558, 137.3650424),
    LAD_W=(34.8355752, 137.3641601), LAD_C=(34.8355921, 137.3663835),
    HONO_W=(34.8372102, 137.3663776),
    HONO2=(34.8335178, 137.3664185),      # 穂ノ原2丁目
    TOMON=(34.8336527, 137.377698),       # 東門橋
    BRANCH=(34.8338761, 137.3809301),
    SAKURAGI6=(34.835517, 137.3857599),   # 桜木通6丁目（県道31号との交差点・推定）
    ARAKO_S=(34.833673, 137.38697),       # 荒古橋南
    KAIUN_E=(34.829005, 137.384262),      # 開運橋東
    DIAG1=(34.8324982, 137.377707), DIAG2=(34.8314083, 137.3750974),
    KOTOBUKI=(34.8290952, 137.3749607),   # 寿橋南
    SHIEI_NW=(34.8290617, 137.3710723),   # 市営グラウンド北西
    SHIYAKUSHO_N=(34.829128, 137.377738), # 市役所北
    WEST_S=(34.8274217, 137.3710962),
    S_ROAD_E=(34.8274862, 137.3777679),
    SOUTH_GAP_W=(34.8274538, 137.3744837), SOUTH_GAP_E=(34.8274739, 137.3766685),
    CHUO5=(34.825159, 137.377811),        # 中央通5丁目
    TAIIKUKAN=(34.826805, 137.371055),    # 体育館前
    SHIYAKUSHO_MAE=(34.825618, 137.375879),
)

SEGMENTS = [
    # id, type, label, waypoints
    ("r-hono-top", "closed", "穂ノ原3丁目〜穂ノ原3丁目東", ["HONO3", "HONO3E"]),
    ("r-hono3-v", "closed", "穂ノ原3丁目〜穂ノ原3丁目南", ["HONO3", "HONO3_S1", "HONO3_S"]),
    ("r-ladder-n", "closed", "穂ノ原 工場地区（北）", ["HONO3W", "LAD_A", "HONO_W", "HONO3_S1"]),
    ("r-ladder-s", "closed", "穂ノ原 工場地区（南）", ["LAD_W", "LAD_B", "LAD_C"]),
    ("r-ladder-v1", "closed", "穂ノ原 工場地区（縦）", ["LAD_A", "LAD_B"]),
    ("r-ladder-v2", "closed", "トーアス穂ノ原工場西〜穂ノ原2丁目", ["HONO_W", "LAD_C", "HONO2"]),
    ("r-hono-main", "closed", "穂ノ原2丁目〜東門橋", ["HONO2", "HONO3_S", "TOMON"]),
    ("r-tomon-arako", "closed", "東門橋〜荒古橋南", ["TOMON", "BRANCH", "ARAKO_S"]),
    ("r-sakuragi", "closed", "東門橋東〜桜木通6丁目", ["BRANCH", "SAKURAGI6"]),
    ("r-tomon-v", "closed", "穂ノ原3丁目東〜東門橋", ["HONO3E", "TOMON"]),
    ("r-diag", "closed", "東門橋〜寿橋南", ["TOMON", "DIAG1", "DIAG2", "KOTOBUKI"]),
    ("r-river", "closed", "荒古橋南〜開運橋東", ["ARAKO_S", "KAIUN_E"]),
    ("r-north", "closed", "市営グラウンド北西〜開運橋東", ["SHIEI_NW", "KOTOBUKI", "SHIYAKUSHO_N", "KAIUN_E"]),
    ("r-west", "closed", "市営グラウンド北西〜体育館前（北側）", ["SHIEI_NW", "WEST_S"]),
    # OSM has a gap in the stadium south road (137.3745-137.3767): bridged with a straight raw segment
    ("r-south", "closed", "競技場南側道路", ["WEST_S", "SOUTH_GAP_W", "|raw|", "SOUTH_GAP_E", "S_ROAD_E"]),
    ("r-east", "closed", "市役所北〜中央通5丁目", ["SHIYAKUSHO_N", "S_ROAD_E", "CHUO5"]),
    ("r-himekaido", "one-lane", "姫街道 東進 片側1車線規制", ["TAIIKUKAN", "SHIYAKUSHO_MAE", "CHUO5"]),
]

TIMES = {
    "closed": {"start": "10:00", "end": "12:00", "note": "最終ランナー通過後、順次規制を解除（予定）"},
    "one-lane": {"start": "10:10", "end": "11:10", "note": "東進方向の片側1車線のみ規制（予定）"},
}

if sys.argv[1] == "spec":
    def segs(wps):
        if "|raw|" not in wps:
            return [{"type": "road", "via": [P[w] for w in wps]}]
        i = wps.index("|raw|")
        return [{"type": "road", "via": [P[w] for w in wps[:i]]},
                {"type": "raw", "pts": [P[wps[i - 1]], P[wps[i + 1]]]},
                {"type": "road", "via": [P[w] for w in wps[i + 1:]]}]
    spec = {sid: {"segments": segs(wps)} for sid, _, _, wps in SEGMENTS}
    json.dump(spec, open("tools/.cache/reg_spec.json", "w"))
else:
    raw = json.load(open("tools/.cache/reg_raw.json"))
    feats = []
    for sid, typ, label, _ in SEGMENTS:
        props = {"id": sid, "type": typ, "label": label, "event": "2025トヨカワシティマラソン大会", "date": "2025-11-16",
                 **TIMES[typ], "positionAccuracy": "approximate"}
        feats.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": raw[sid]}, "properties": props})
    meta = {"source": "https://www.city.toyokawa.lg.jp/material/files/group/48/toyokawacitymkisei.pdf",
            "source_page": "https://www.city.toyokawa.lg.jp/kanko_bunka_sports/sports/5/1/11582.html",
            "attribution": "豊川市「トヨカワシティマラソン大会開催につき交通規制が行われます」(2025) を基に作成 / © OpenStreetMap contributors (ODbL)",
            "note": "規制図（模式図）の赤線区間をOSM道路中心線に対応付けた概略。市役所構内の通路等、一部の細街路は省略。"}
    json.dump({"type": "FeatureCollection", "metadata": meta, "features": feats},
              open("data/regulation.geojson", "w"), ensure_ascii=False, indent=1)
    print(len(feats), "segments")
