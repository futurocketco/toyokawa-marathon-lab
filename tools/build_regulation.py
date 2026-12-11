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
    HONO3W_TOP=(34.8401184, 137.364085),  # 穂ノ原3丁目西
    HONO3=(34.8401818, 137.370844),       # 穂ノ原3丁目
    HONO3_N=(34.8411855, 137.3707958),
    HONO3E=(34.8402483, 137.3775934),     # 穂ノ原3丁目東
    HONO3E_N=(34.8409687, 137.3776436),
    HONO3_S1=(34.8372487, 137.3708852),
    HONO3_S=(34.8335886, 137.370948),     # 穂ノ原3丁目南
    LAD_A=(34.8371905, 137.3650142), LAD_B=(34.83558, 137.3650424),
    LAD_W=(34.8355752, 137.3641601), LAD_C=(34.8355921, 137.3663835),
    HONO_W=(34.8372102, 137.3663776),
    LADDER_JCT=(34.8335178, 137.3664185), # トーアス穂ノ原工場西側の縦道と穂ノ原の東西道路の交点
    HONO2=(34.8335504, 137.3683173),      # 穂ノ原2丁目
    NISHIMON=(34.8335037, 137.3641837),   # 西門橋
    SHINJO_S=(34.8290624, 137.3642426),
    NANMON=(34.8290346, 137.3683995),     # 南門橋
    TOMON=(34.8336527, 137.377698),       # 東門橋
    BRANCH=(34.8338761, 137.3809301),
    SAKURAGI6=(34.835517, 137.3857599),   # 桜木通6丁目（推定）
    ARAKO_S=(34.833673, 137.38697),       # 荒古橋南
    KAIUN_E=(34.829005, 137.384262),      # 開運橋東
    KANAYA_E=(34.8242967, 137.3811505),   # 金屋橋東（推定）
    MENKYO_N=(34.8291648, 137.3803131), MENKYO_S=(34.824587, 137.379964),
    DIAG1=(34.8324982, 137.377707), DIAG2=(34.8314083, 137.3750974),
    KOTOBUKI=(34.8290952, 137.3749607),   # 寿橋南
    SHIEI_NW=(34.8290617, 137.3710723),   # 市営グラウンド北西
    SHIYAKUSHO_N=(34.829128, 137.377738), # 市役所北
    WEST_S=(34.8274217, 137.3710962),
    S_ROAD_E=(34.8274862, 137.3777679),
    SOUTH_GAP_W=(34.8274538, 137.3744837), SOUTH_GAP_E=(34.8274739, 137.3766685),
    CHUO5=(34.825159, 137.377811),        # 中央通5丁目
    TAIIKUKAN=(34.826805, 137.371055),    # 体育館前
    TAIIKUKAN_S=(34.8245, 137.3711),
    SUWA4=(34.8281, 137.36575),           # 諏訪四丁目（姫街道 西側）
    SHIYAKUSHO_W=(34.825967, 137.374499), # 市役所西
    SHIYAKUSHO_MAE=(34.825618, 137.375879),
)

ALL = "車両通行不可（全方向）"
# id, type, label, waypoints, passable-direction text
SEGMENTS = [
    ("r-hono-top", "closed", "穂ノ原3丁目〜穂ノ原3丁目東", ["HONO3", "HONO3E"], "コース側車線は通行不可／反対車線は東進のみ通行可"),
    ("r-hono3-v", "closed", "穂ノ原3丁目〜穂ノ原3丁目南", ["HONO3", "HONO3_S1", "HONO3_S"], ALL),
    ("r-ladder-n", "closed", "穂ノ原 工場地区（北側道路）", ["HONO3W", "LAD_A", "HONO_W", "HONO3_S1"], ALL),
    ("r-ladder-s", "closed", "穂ノ原 工場地区（南側道路）", ["LAD_W", "LAD_B", "LAD_C"], ALL),
    ("r-ladder-v1", "closed", "穂ノ原 工場地区（縦道路）", ["LAD_A", "LAD_B"], ALL),
    ("r-ladder-v2", "closed", "トーアス穂ノ原工場西 縦道路", ["HONO_W", "LAD_C", "LADDER_JCT"], ALL),
    ("r-hono-main", "closed", "穂ノ原2丁目〜東門橋（西端は工場西の縦道路）", ["LADDER_JCT", "HONO2", "HONO3_S", "TOMON"], ALL),
    ("r-tomon-arako", "closed", "東門橋〜荒古橋南", ["TOMON", "BRANCH", "ARAKO_S"], "コース側車線は通行不可／反対車線は東進のみ通行可"),
    ("r-sakuragi", "closed", "東門橋東〜桜木通6丁目", ["BRANCH", "SAKURAGI6"], "西進は通行不可／東進（桜木通6丁目方面）のみ通行可"),
    ("r-tomon-v", "closed", "穂ノ原3丁目東〜東門橋", ["HONO3E", "TOMON"], "コース側車線は通行不可／反対車線は南進のみ通行可"),
    ("r-diag", "closed", "東門橋〜寿橋南", ["TOMON", "DIAG1", "DIAG2", "KOTOBUKI"], ALL),
    ("r-river", "closed", "荒古橋南〜開運橋東", ["ARAKO_S", "KAIUN_E"], "コース側車線は通行不可／反対車線は南進（開運橋東方面）のみ通行可"),
    ("r-north", "closed", "市営グラウンド北西〜開運橋東", ["SHIEI_NW", "KOTOBUKI", "SHIYAKUSHO_N", "KAIUN_E"], ALL),
    ("r-west", "closed", "市営グラウンド北西〜体育館前", ["SHIEI_NW", "WEST_S", "TAIIKUKAN"], ALL),
    # OSM has a gap in the stadium south road (137.3745-137.3767): bridged with a straight raw segment
    ("r-south", "closed", "競技場南側道路", ["WEST_S", "SOUTH_GAP_W", "|raw|", "SOUTH_GAP_E", "S_ROAD_E"], ALL),
    ("r-east", "closed", "市役所北〜中央通5丁目", ["SHIYAKUSHO_N", "S_ROAD_E", "CHUO5"], ALL),
    ("r-himekaido", "one-lane", "姫街道 体育館前〜中央通5丁目（東進 片側1車線規制）", ["TAIIKUKAN", "SHIYAKUSHO_W", "SHIYAKUSHO_MAE", "CHUO5"],
     "西進：通行可／東進：片側1車線のみ規制（残る1車線は通行可）"),
    # ---- passable roads (水色) : dir = "both" or "forward" (waypoint order) ----
    ("o-top-west", "open", "穂ノ原3丁目西〜穂ノ原3丁目", ["HONO3W_TOP", "HONO3"], "both"),
    ("o-top-east", "open", "穂ノ原3丁目〜穂ノ原3丁目東（反対車線）", ["HONO3", "HONO3E"], "forward"),
    ("o-hono3-n", "open", "穂ノ原3丁目 北側", ["HONO3", "HONO3_N"], "both"),
    ("o-hono3e-n", "open", "穂ノ原3丁目東 北側", ["HONO3E", "HONO3E_N"], "both"),
    ("o-tomon-v", "open", "穂ノ原3丁目東〜東門橋（反対車線）", ["HONO3E", "TOMON"], "forward"),
    ("o-shinjo", "open", "豊川新城線 穂ノ原3丁目西〜西門橋〜南", ["HONO3W_TOP", "NISHIMON", "SHINJO_S"], "both"),
    ("o-nishimon", "open", "西門橋〜工場西縦道路（西進のみ）", ["LADDER_JCT", "NISHIMON"], "forward"),
    ("o-hono2-s", "open", "穂ノ原2丁目〜南門橋", ["HONO2", "NANMON"], "both"),
    ("o-nanmon", "open", "南門橋〜市営グラウンド北西手前", ["SHINJO_S", "NANMON", (34.8290617, 137.3705)], "both"),
    ("o-tomon-e", "open", "東門橋〜荒古橋南（反対車線）", ["TOMON", "BRANCH", "ARAKO_S"], "forward"),
    ("o-sakuragi", "open", "東門橋東〜桜木通6丁目（東進）", ["BRANCH", "SAKURAGI6"], "forward"),
    ("o-river", "open", "荒古橋南〜開運橋東（反対車線）", ["ARAKO_S", "KAIUN_E"], "forward"),
    ("o-river-s", "open", "開運橋東〜金屋橋東", ["KAIUN_E", "KANAYA_E"], "both"),
    ("o-menkyo", "open", "免許センター北〜姫街道", [(34.8287, 137.38031), "MENKYO_S"], "both"),
    ("o-hime-w", "open", "姫街道 体育館前以西", ["SUWA4", "TAIIKUKAN"], "both"),
    ("o-hime-mid", "open", "姫街道 中央通5丁目〜体育館前（西進）", ["CHUO5", "SHIYAKUSHO_MAE", "SHIYAKUSHO_W", "TAIIKUKAN"], "forward"),
    ("o-hime-e", "open", "姫街道 中央通5丁目〜金屋橋東", ["CHUO5", "KANAYA_E"], "both"),
    ("o-taiikukan-s", "open", "体育館前 南側", ["TAIIKUKAN", "TAIIKUKAN_S"], "both"),
]

TIMES = {
    "closed": {"start": "10:00", "end": "12:00", "note": "最終ランナー通過後、順次規制を解除（予定）"},
    "one-lane": {"start": "10:10", "end": "11:10", "note": "姫街道 東進方向の片側1車線のみ規制（予定）"},
    "open": {"start": "10:00", "end": "12:00", "note": "規制時間中も車両通行可（矢印は通行可能方向）"},
}


def pt(w):
    return P[w] if isinstance(w, str) else tuple(w)


if sys.argv[1] == "spec":
    def segs(wps):
        if "|raw|" not in wps:
            return [{"type": "road", "via": [pt(w) for w in wps]}]
        i = wps.index("|raw|")
        return [{"type": "road", "via": [pt(w) for w in wps[:i]]},
                {"type": "raw", "pts": [pt(wps[i - 1]), pt(wps[i + 1])]},
                {"type": "road", "via": [pt(w) for w in wps[i + 1:]]}]
    spec = {sid: {"segments": segs(wps)} for sid, _, _, wps, _ in SEGMENTS}
    json.dump(spec, open("tools/.cache/reg_spec.json", "w"))
else:
    raw = json.load(open("tools/.cache/reg_raw.json"))
    feats = []
    for sid, typ, label, _, extra in SEGMENTS:
        props = {"id": sid, "type": typ, "label": label, "event": "2025トヨカワシティマラソン大会", "date": "2025-11-16",
                 **TIMES[typ], "info": "official", "geometry": "estimated-osm"}
        if typ == "open":
            props["direction"] = extra
            props["passable"] = "双方向とも通行可" if extra == "both" else "矢印方向のみ通行可"
        else:
            props["passable"] = extra
        feats.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": raw[sid]}, "properties": props})
    meta = {"source": "https://www.city.toyokawa.lg.jp/material/files/group/48/toyokawacitymkisei.pdf",
            "source_page": "https://www.city.toyokawa.lg.jp/kanko_bunka_sports/sports/5/1/11582.html",
            "attribution": "豊川市「トヨカワシティマラソン大会開催につき交通規制が行われます」(2025) を基に作成 / © OpenStreetMap contributors (ODbL)",
            "note": "規制の種類・時間・通行可能方向は公式の交通規制図（模式図）による。座標は模式図の道路をOSMの道路中心線に対応付けた推定。市役所構内の通路など一部の細い道は省略。"}
    json.dump({"type": "FeatureCollection", "metadata": meta, "features": feats},
              open("data/regulation.geojson", "w"), ensure_ascii=False, indent=1)
    print(len(feats), "segments")
