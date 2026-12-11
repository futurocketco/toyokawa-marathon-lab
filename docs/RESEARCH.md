# 調査メモ：公開データと技術選定（2026-12-11 時点）

## 1. 対象課題

- Urban Innovation JAPAN「マラソンDXで、歴史あるシティマラソンを続けられる大会にしたい！」（豊川市 教育委員会スポーツ課）
  - https://urban-innovation-japan.com/project/toyokawa-city/2026-toyokawa/elevate-marathon-experience/
- 対象大会は「トヨカワシティマラソン大会」で、10km・5km・3km（ジョギング3kmを含む）の3距離。
- 発着点は OKAKENアスリートフィールド（豊川市陸上競技場）。コースは市役所周辺の中心部で、交通量の多い姫街道を通る。
- 2026年大会は競技場の公認更新改修のため開催中止。2027年大会に向けてコースを見直し中。

## 2. 公式コース情報（取得できたもの）

| 資料 | URL | 内容 |
|---|---|---|
| 2025 開催要項（PDF） | https://www.city.toyokawa.lg.jp/material/files/group/48/2025boshuyoko.pdf | p.5 に 10km・5km・3km のコース図。km地点と途中制限時刻、給水所、折り返し地点も記載 |
| 交通規制図（PDF） | https://www.city.toyokawa.lg.jp/material/files/group/48/toyokawacitymkisei.pdf | 規制道路と交差点名（穂ノ原3丁目、東門橋、寿橋南、市役所北、開運橋東、荒古橋南 ほか） |
| 交通規制のお知らせ | https://www.city.toyokawa.lg.jp/kanko_bunka_sports/sports/5/1/11582.html | 2025年11月16日 10:00〜12:00（予定）。姫街道東進は片側1車線規制 10:10〜11:10 |
| 大会トップ | https://www.city.toyokawa.lg.jp/kanko_bunka_sports/sports/5/1/index.html | 2026年大会の中止告知、2025年大会の概要 |

**交通規制**：「交通規制のお知らせ」ページ（11582.html）からリンクされた交通規制図（PDF/JPG）を使った。赤線（車両通行不可）は 17 区間で、通行止めは約 9.6km、姫街道の片側規制は約 0.6km（いずれも概算）。これを `data/regulation.geojson` にした。市役所構内の通路など一部の細い道は省いている。区間ごとの解除時刻は公表されていない（「最終ランナー通過後、順次解除」とだけある）。

**結論**：座標付きの公式コースデータ（GeoJSON・KML等）は公開されていない。公表されているのはコース図（イラスト）と交通規制図のみ。

**本アプリでの扱い**
- 公式コース図に描かれた経路と交差点名を、OpenStreetMap の道路中心線に対応付けて経路を再現した（`tools/route.py`）。
- 画面とデータの両方に「公式コース図に基づく再現ルート（位置は概略）」と明記している（`status: official-derived`）。
- 架空のコースは作っていない。
- 再現ルート長は 10km が 9.88km、5km が 5.11km、3km が 3.02km。距離が合うことを確かめる検算に使った。
- km地点と関門時刻は公式図の値を使い、位置は再現ルート上の推定位置に置いている。
- 競技場内の周回部分は、400mトラックの模式形状で表している。

## 3. 3D都市モデル（PLATEAU 豊川市）

- CKAN: https://www.geospatial.jp/ckan/dataset/plateau-23207-toyokawa-shi-2022 （2022年度、CityGML 4系）
- 配信URLは PLATEAU データカタログAPIから取得した（`https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets`）。

| データ | 形式 | URL |
|---|---|---|
| 建築物 LOD2（テクスチャなし）※採用 | 3D Tiles 1.0 (b3dm) | `https://assets.cms.plateau.reearth.io/assets/a9/7a1ebd-5d1b-4639-9e33-1dae40570e31/23207_toyokawa-shi_city_2022_citygml_4_op_bldg_3dtiles_lod2_no_texture/tileset.json` |
| 建築物 LOD2（テクスチャ付き） | 3D Tiles | `.../assets/04/8ab6d2-1915-4fb1-87a2-865e9841b382/23207_toyokawa-shi_city_2022_citygml_4_op_bldg_3dtiles_lod2/tileset.json` |
| 建築物 LOD1 | 3D Tiles | `.../assets/fe/67c191-2f9b-4abc-b750-58877561e40d/23207_toyokawa-shi_city_2022_citygml_4_op_bldg_3dtiles_lod1/tileset.json` |
| 道路（tran） | MVT | `.../23207_toyokawa-shi_city_2022_citygml_4_op_tran_mvt_lod1/{z}/{x}/{y}.mvt` |

- **APIキーは不要**。`Access-Control-Allow-Origin: *` が付いているため、GitHub Pages からブラウザで直接読み込める（curl で確認済み）。
- 属性には `bldg:measuredHeight`（計測高さ）、`bldg:class`、`uro:BuildingIDAttribute_uro:buildingID`、洪水浸水想定などがある。本アプリでは高さで色分けし、クリックすると情報を表示する。
- 高さは楕円体高で、建物の基部はおよそ 52〜57m。
- 利用条件：PLATEAU のサイトポリシーに従う。出典「国土交通省 Project PLATEAU」を明記すれば商用を含めて利用できる（CC BY 4.0 互換）。
- PLATEAU の地形データ（Cesium ion で配信）は ion のトークンが必要なため採用しなかった。

## 4. 地形・背景地図

- 国土地理院 標高タイル `https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png`（z≤14、DEM10B 相当）
  - Cesium の `CustomHeightmapTerrainProvider` で独自に地形化した（`js/core/terrain-gsi.js`）。
  - DEM は標高（ジオイド基準）、PLATEAU は楕円体高なので、ジオイド高 39.90m（国土地理院のジオイド計算、34.83N/137.378E）を足して基準を合わせた。
- 背景は地理院タイルの全国最新写真（シームレス）と淡色地図。Cesium の ImageryLayer の明度・彩度を調整してダーク調にしている。
- **APIキーは不要**、CORS は `*`。地理院コンテンツ利用規約に従い、出典「国土地理院」を表示する。

## 5. 技術比較

| 観点 | **CesiumJS**（採用） | MapLibre GL JS | deck.gl |
|---|---|---|---|
| 3D Tiles（PLATEAU）| ◎ ネイティブ対応（標準の実装） | △ 公式には非対応（プラグインが必要） | ○ Tile3DLayer（loaders.gl）で対応 |
| 地形 | ◎ 地球全体の地形。カスタムの高さ関数も可 | ○ raster-dem（terrain-RGB 形式） | △ TerrainLayer（メッシュ） |
| 2D/3D 切替 | ◎ カメラの正射影・透視投影の切替、またはシーンモード | ◎ 2D 主体で、pitch による擬似3D | ○ ビューの切替 |
| 時系列再生（将来） | ◎ Clock / SampledProperty / Timeline を標準搭載 | △ 自前で実装 | ○ アニメーションは自前 |
| 大量点群・ヒートマップ（将来） | ○ Primitive / Entity | ○ heatmap レイヤ | ◎ GPU 集計が最も強い |
| PLATEAU 実績 | ◎ PLATEAU VIEW（Re:Earth）と同系統 | △ | ○ |
| 有料依存 | なし（ion は使わない設定） | なし | なし |

**判断**：PLATEAU 3D Tiles の表示、地形との位置合わせ、将来の時系列再生をすべて追加ライブラリなしで実現できる CesiumJS を採用した。将来、数十万点規模の人流集計を描く必要が出てきた場合は、deck.gl を重ねる（Cesium 上の deck.gl、または別ビュー）ことも選択肢になる。

## 6. 有料サービスへの依存

- Cesium ion：**使用しない**（`Ion.defaultAccessToken = ''`、`baseLayer: false`、地形は国土地理院の DEM）。
- 外部 CDN：CesiumJS（jsDelivr）、Google Fonts。いずれも無料。
- サーバーは不要で、GitHub Pages の静的配信だけで動く。
