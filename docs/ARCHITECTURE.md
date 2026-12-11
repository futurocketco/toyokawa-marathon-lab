# アーキテクチャ

ビルド不要の ES Modules で作った静的サイトです。`index.html` を GitHub Pages で配信すればそのまま動きます。

```
index.html            画面骨格（パネル・トップバー・ステータスバー）。CesiumJS は CDN から読み込む
css/style.css         ダーク / 管制室風の UI
js/
  config.js           データ配信URL、ベースマップ、カメラプリセット、配色（設定はここに集約）
  main.js             起動処理。レイヤー登録と UI の結線
  core/
    viewer.js         Cesium Viewer の生成（ion 不使用）、ベースマップ、カメラ、2D/3D 切替
    terrain-gsi.js    国土地理院 DEM PNG → Cesium 地形。標高サンプリングの API も持つ
    layer-registry.js レイヤーのライフサイクル管理と簡易イベントバス
  layers/
    plateau-buildings.js  PLATEAU 3D Tiles（LOD2）。高さで色分け
    course.js             コース線・光のカーテン・km地点・ランナー動線
    poi.js                スタート/ゴール、主要交差点、給水所、折り返し、規制注記
    regulation.js         交通規制区間（通行止め・片側規制）と時刻フィルタ
    planned.js            Phase 2 以降のレイヤー定義（UI のロードマップに表示）
  ui/panels.js        パネルの DOM 処理
data/
  courses.geojson     3コース（LineString）とメタデータ（status, source, routed_length_m …）
  km-markers.geojson  km地点（推定位置）と途中制限時刻
  poi.geojson         スタート/ゴール・交差点など
  regulation.geojson  交通規制区間（2025年大会の交通規制図より）
tools/                コース再現のパイプライン（OSM 取得 → 経路探索 → GeoJSON 生成）とスクリーンショット取得
```

## レイヤーの約束事

```js
{
  id, label, group, phase, defaultVisible,
  async init({ Cesium, viewer, config, bus }) {},
  setVisible(on) {},
  onModeChange(mode /* '2d' | '3d' */) {},   // 任意
}
```

`registry.register(layer)` で登録します。`phase > 1` のレイヤーは一覧には出ますが、読み込まれません。

## 2D / 3D 切替

- 3D：透視投影のカメラで、回転・チルト・ズーム・移動ができます。
- 2D：真上から見下ろす正射影カメラです（`camera.switchToOrthographicFrustum()`）。チルトはロックします。
  - Cesium の `SCENE2D` は 3D Tiles に `projectTo2D` が必要で負荷が高いため、同じシーンをカメラで切り替える方式にしました。建物はフットプリントとして見え、コース線もそのまま表示されます。

## 高さの基準

- PLATEAU 3D Tiles：楕円体高
- 国土地理院 DEM：標高（ジオイド基準）。`config.geoidHeight`（39.9m）を足して楕円体高に揃えます
- コース線：DEM の値にジオイド高を足し、さらに 2.5〜3.9m 浮かせます（コースごとに高さをずらし、重なる区間がちらつかないようにしています）

## Phase 2 以降の拡張ポイント

| 機能 | 追加するモジュール | 想定データ |
|---|---|---|
| AIデバイス設置地点 | `layers/sensors.js` | `data/sensors.geojson`（Point：id, name, type, status, installedAt） |
| 通過数（3Dの柱） | `layers/flow-columns.js` | `{sensorId, ts, pedestrians, vehicles}` の時系列。柱は `cylinder` か `Primitive` のインスタンス描画で、高さに件数を対応させる |
| ヒートマップ | `layers/heatmap.js` | グリッド / H3 セルごとの集計。地表へのクラシフィケーション、または deck.gl の併用 |
| 時間帯別の再生 | `core/timeline.js` | Cesium の `Clock` と `SampledProperty`。UI にタイムラインを追加 |
| 通常時と大会当日の比較 | `layers/compare.js` | 同じ時刻帯の2系列の差分。画面分割も検討 |
| コース候補の比較 | `courses.geojson` に `status: "candidate"` の Feature を追加 | 距離・規制延長・交差点数・沿道人口の比較パネル |
| 交通規制区間 | **実装済み** `layers/regulation.js` | `data/regulation.geojson`（LineString：type=closed/one-lane, start, end）。今後、区間ごとの解除時刻（関門時刻から推定）や看板設置箇所を追加できる |

データ取得元を差し替えやすくするため、将来は `js/data/` に API クライアント（静的 JSON とリアルタイム API の切替）を置く想定です。
