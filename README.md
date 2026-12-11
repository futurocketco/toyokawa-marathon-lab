# Toyokawa Marathon Lab

豊川市「トヨカワシティマラソン大会」の運営改善に向けて、提案用に作った3D都市デジタルツインのプロトタイプです（Phase 1）。
国土交通省 Project PLATEAU の豊川市3D都市モデル上に、2025年大会の 10km・5km・3km コースを描いています。

![overview](docs/img/overview.png)

## Phase 1 の機能

- PLATEAU 豊川市（2022年度）の LOD2 建築物（3D Tiles）を PLATEAU の配信元から直接ストリーミングし、計測高さで色分けして表示
- 国土地理院の標高タイルから作った地形の上に、コースを道路に沿って描画（ジオイド高を補正し、建物と地形の高さを一致させている）
- 10km・5km・3km の3コース：フォーカス表示、表示/非表示の切替、km地点と途中制限時刻、ランナー動線のアニメーション
- **交通規制区間（2025年大会）**：豊川市「[交通規制のお知らせ](https://www.city.toyokawa.lg.jp/kanko_bunka_sports/sports/5/1/11582.html)」の交通規制図をもとに、通行止め区間（10:00〜12:00）と姫街道東進の片側1車線規制（10:10〜11:10）を表示。延長を概算で集計し、時刻で絞り込める（`?reg=1` で表示した状態で開始）
- スタート/ゴール（OKAKENアスリートフィールド）、主要交差点（寿橋南・市役所北・東門橋・荒古橋南・穂ノ原3丁目 ほか）、給水所、折り返し地点、姫街道の片側規制の注記
- マウス操作：左ドラッグで移動、右ドラッグ/ホイールでズーム、中ドラッグまたは Ctrl+ドラッグで回転・チルト
- 2D表示（真上からの正射影）と3D表示の切替
- カメラのプリセット（コース全体・スタート/ゴール・姫街道区間・穂ノ原エリア・真上から）
- 建物と地点をクリックすると、属性を表示
- 応募資料向け：`P` キーまたは ⛶ ボタンでパネルを隠せる。⤓ PNG ボタンで画面を画像として保存できる

### URL パラメータ

| パラメータ | 例 | 説明 |
|---|---|---|
| `view` | `?view=himekaido` | 初期カメラ（`overview` / `start` / `himekaido` / `honohara` / `top`） |
| `mode` | `?mode=2d` | 2D表示で開始する |
| `basemap` | `?basemap=pale-dark` | 背景地図（`photo-dark` / `pale-dark` / `photo` / `std`） |
| `present` | `?present=1` | パネルを隠した状態で開始する |
| `reg` | `?reg=1` | 交通規制区間を表示した状態で開始する |

## コースデータについて（重要）

座標付きの公式コースデータは公開されていません。そこで、豊川市が公表している以下の資料をもとに、経路をOpenStreetMap の道路中心線の上に**再現**しました。

- [2025トヨカワシティマラソン大会 開催要項（コース図）](https://www.city.toyokawa.lg.jp/material/files/group/48/2025boshuyoko.pdf)
- [交通規制図](https://www.city.toyokawa.lg.jp/material/files/group/48/toyokawacitymkisei.pdf)

- 測量に基づく公式の線形データではありません。位置は概略です。
- 再現ルート長は 10km が 9.88km、5km が 5.11km、3km が 3.02km です。
- 競技場内の周回部分は模式図です。
- km地点と関門時刻は公式図の値を使っていますが、置いた位置は推定です。
- 画面上とデータ（`status: official-derived`）の両方に、この注意書きを入れています。

再現の手順は `tools/` にあります。

```bash
python3 tools/fetch_osm.py
python3 tools/mkspec.py '{"out":"tools/.cache/spec.json"}'
python3 tools/route.py tools/.cache/osm_ways.json tools/.cache/spec.json tools/.cache/courses_raw.json
python3 tools/build_data.py tools/.cache/courses_raw.json
# 交通規制区間
python3 tools/build_regulation.py spec
python3 tools/route.py tools/.cache/osm_ways.json tools/.cache/reg_spec.json tools/.cache/reg_raw.json
python3 tools/build_regulation.py build
```

![regulation](docs/img/regulation-2d.png)

## 技術構成

- CesiumJS 1.148（jsDelivr CDN）。Cesium ion は使っていません（トークンは不要）。
- PLATEAU 3D Tiles と国土地理院タイル（DEM・写真・淡色地図）は、いずれも APIキー不要で CORS に対応しています。
- ビルドは不要です。静的ファイルだけで構成しているため、GitHub Pages でそのまま公開できます。

技術比較とデータ調査の詳細は [docs/RESEARCH.md](docs/RESEARCH.md)、構成と拡張方針は [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) にまとめています。

## ローカルでの実行

```bash
python3 -m http.server 8000
# http://localhost:8000/ を開く
```

## GitHub Pages での公開

1. このディレクトリを GitHub リポジトリに push する
2. Settings → Pages で Source を「Deploy from a branch」、Branch を `main` / `(root)` にする

## Phase 2 以降（未実装・拡張を想定した構造）

AIデバイスの設置地点、歩行者・車両の通過数（3Dの柱）、ヒートマップ、時間帯別の再生、通常時と大会当日の比較、コース候補の比較。（交通規制区間は Phase 1 で実装済み）
各機能は `js/layers/` にモジュールを追加し、`LayerRegistry` に登録すれば追加できます（[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 参照）。

## 出典・ライセンス

- 3D都市モデル：国土交通省 Project PLATEAU（豊川市 2022年度）
- 地形・背景地図：国土地理院（地理院タイル）
- コース：豊川市「2025トヨカワシティマラソン大会 開催要項」コース図・交通規制図をもとに作成
- 道路形状：© OpenStreetMap contributors（ODbL）。`data/courses.geojson` は OSM から派生したデータです
- CesiumJS：Apache License 2.0
