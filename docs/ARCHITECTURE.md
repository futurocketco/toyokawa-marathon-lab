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
    regulation.js         交通規制（通行止め／片側規制／通行可能区間と方向の矢印）、時刻による状態変化、公式予定と推定解除の切替
    runners.js            BillboardCollection によるランナー描画（進行方向に向けた粒子、先頭・最後尾のマーカーとラベル、ラベルの重なり回避）
    traffic.js            道路交通（線の色・太さ・線種、候補地点の印）
    planned.js            Phase 2 以降のレイヤー定義（UI のロードマップに表示）
  sim/
    clock.js          シミュレーション時計（ランナー・交通規制・将来の実測データ再生で共有）
    course-geometry.js  距離→座標（ECEF）と横方向ベクトルの事前計算テーブル（2m刻み）、交差点の通過位置の検索
    runner-model.js   3,200人の生成（乱数シード固定）、閉形式の運動モデル、関門・収容、集計、最終通過時刻カーブ
  traffic/            交通分析の計算（Cesium に依存しない。tools/ からも使う）
    assumptions.js    すべての仮定値（平日比、値のない道路の交通量・容量・速度、迂回計算の設定）
    network.js        道路ネットワーク。平日の公表値と日曜の推計を別メソッドで返す
    detour.js         規制による迂回の簡易シミュレーション
    candidates.js     調査の空白の集計とAIカメラ候補地点の採点
    counts.js         車両計測データ（tml.traffic-counts/1）の読み込み
  ui/traffic-ui.js    交通分析パネルと道路の詳細
  ui/charts.js        折れ線グラフ
  ui/panels.js        パネルの DOM 処理
  ui/sim-ui.js        タイムライン、シミュレーション集計、規制パネル、選択した対象の詳細表示
data/
  courses.geojson     3コース（LineString）とメタデータ（status, source, routed_length_m …）
  km-markers.geojson  km地点（推定位置）と途中制限時刻
  poi.geojson         スタート/ゴール・交差点など
  regulation.geojson  交通規制区間（2025年大会の交通規制図より）
  traffic.json        主要道路網とセンサスの値（tools/build_traffic.py で生成）
  traffic-counts.sample.json  車両計測データの形式サンプル（実測ではない）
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
| 通常時と大会当日の比較 | **実装済み** `layers/traffic.js` | 交通分析を参照 |
| コース候補の比較 | `courses.geojson` に `status: "candidate"` の Feature を追加 | 距離・規制延長・交差点数・沿道人口の比較パネル |
| 交通規制区間 | **実装済み** `layers/regulation.js` | `data/regulation.geojson`（LineString：type=closed/one-lane, start, end）。今後、区間ごとの解除時刻（関門時刻から推定）や看板設置箇所を追加できる |

データ取得元を差し替えやすくするため、将来は `js/data/` に API クライアント（静的 JSON とリアルタイム API の切替）を置く想定です。

## ランナーシミュレーション

- 運動モデル：v(s) = v0 (1 − f·s/L)。距離 s(t) と通過時刻 t(s) がどちらも式で直接求まるため、毎フレームの計算はランナー1人あたり O(1) です。
- 描画：1つの `BillboardCollection` に3,200個を入れ、状態や見た目の区分が変わったときだけ画像・色・大きさを更新します。進行方向（`alignedAxis`）は `CourseGeometry.dirId`（進行方向が約2°以上変わる地点で切り替わるID）が変わったときだけ書き込みます。
- 先頭・最後尾：走行中（state=1）のランナーの累積距離 s の最大・最小で決めます。
- 推定解除時刻：各規制区間がコースと重なる地点の「最終ランナー通過時刻」の最大値です。同じ道路を複数回通る場合は、すべての通過を考慮します。コース外の規制区間（アクセス道路など）は、最も近いコース地点の値を使います。

## 実測データとの比較（将来）

`RunnerSimulation` は、次のメソッドをデータソースのインタフェースとして公開しています。

```js
{ kind: 'simulation' | 'measured',
  counts(t) -> { total, waiting, running, finished, dnf, per:[...] },
  passCount(courseIndex, s, t), passTotal(courseIndex, s), lastPassTime(courseIndex, s) }
```

AIデバイスの実測データは、`MeasuredSource`（例：`js/sim/measured-source.js`）として、デバイスの設置地点（＝交差点）ごとに同じメソッドを実装すれば差し込めます。
そうすれば、交差点パネルに「推定（シミュレーション）」と「実測」を並べて表示できます。時刻は `SimClock` を共有するため、実測データの再生も同じタイムラインで操作できます。

## AIカメラの計測データ

- `data/cameras.geojson`：設置地点（`id`、`intersection_id`、`status`：`virtual` は仮想配置）。
- `js/sim/camera-feed.js`：データ源。`SimCameraFeed`（シミュレーション）と `RecordCameraFeed`（計測レコード）が同じ `countAt(camId, t)` を持つので、地図とパネルはどちらでもそのまま動きます。
- `data/camera-counts.sample.json`：形式確認用のサンプル（シミュレーションから生成。実測ではありません）。

```json
{ "schema": "tml.camera-counts/1",
  "source": "device",
  "event_date": "2025-11-16",
  "records": [
    { "camera_id": "CAM-01", "ts": "2025-11-16T10:57:00+09:00", "interval_sec": 60, "count": 32, "by_course": { "10k": 32 } }
  ] }
```

- `ts` は集計区間の開始時刻、`count` は区間内の通過人数（延べ）です。人数は区間の終了時刻に加算します。同じカメラ・同じ `ts` の再送は無視します。
- `by_course` は任意です。カメラだけではコースを判別できない場合は省略でき、グラフは合計の1色表示になります。
- `source` が `device` のときだけ画面に「実測」と表示します。それ以外は「サンプルデータ」です。
- 端末からは匿名の集計値だけを送る想定で、画像・顔・ゼッケン番号は形式に含めていません。
- 開催日は `EVENT_DATE` で固定しています。別の大会のデータを使うときは変更が必要です。リアルタイム受信は未実装です。

## 交通分析

データ作成：`tools/fetch_traffic.sh`（OpenStreetMap とセンサスCSVの取得）→ `tools/build_traffic.py`（`data/traffic.json` を生成）→ `tools/make_traffic_sample.mjs`（形式サンプル）。

- **区間の対応づけ**：センサスの区間は「起点側・終点側で交差する路線」と延長だけが公開されているため、同じ路線上で、その2路線との交差点間の距離が公表延長に最も近い組を選ぶ。許容差は12%（最小160m）。単独で合わない場合は、同じ観測値を共有する連続区間（最大4つ）をまとめて照合する。合わない区間は無理に割り当てず「センサス値なし」とする。
- **向き**：区間の起点→終点を下りとみなす。
- **値の種類**：`observed`（令和3年度に観測）、`estimated`（非観測。表に値あり）、`none`（交通量の記載なし）、`sec: null`（対応なし）。生成時に、時間帯別の合計が公表12時間交通量と一致することを確かめる。12時間観測の区間の夜間は、公表された夜間合計を仮の割合で配分（`night: assumed`）。
- **規制**：`regulation.geojson` の線と一致する道路に、方向ごとの通行止め・1車線規制を付ける。「通行可能」の線と重なる向きは通行可とする。番号のある道路に15m未満だけ重なる端部は無視する。
- **迂回計算**（`detour.js`）：規制方向の交通を直進の流れに分け、規制の前後900m以内で分岐・復帰させ、通れる最短時間経路へ4回に分けて割り当てる。走行時間は BPR 式（1 + 0.15 × 負荷^4）。10分ごとに計算。規制区域内だけで完結する交通は「経路なし」として割り当てない。
- **負荷**：時間交通量 ÷ 仮定の時間容量。容量は混雑度から逆算した12時間容量 × 10% × 55%。センサスの「混雑度」とは別の指標。
- **候補地点**：観測値のない交通の割合40点、迂回の増加量40点、規制区域の境目20点。350m以上離して8か所。

### 車両計測データ `tml.traffic-counts/1`

```json
{ "schema": "tml.traffic-counts/1", "source": "device",
  "devices": [ { "id": "TRF-01", "name": "姫街道 西", "lon": 137.36, "lat": 34.8296, "bearing_a": 105 } ],
  "records": [ { "device_id": "TRF-01", "interval_start": "2025-11-16T10:00:00+09:00", "interval_sec": 900, "direction": "A", "small": 180, "large": 12 } ] }
```

- `bearing_a` は方向Aの進行方位（北=0、東=90）。端末は40m以内の主要道路に自動で対応づける。
- `small` / `large` の代わりに合計の `vehicles` でもよい。同じ端末・時刻・方向の再送は無視する。
- `source` が `device` のときだけ「実測」と表示し、それ以外は「サンプルデータ」とする。
- 匿名の集計値だけを扱い、画像やナンバーは形式に含めない。計測値は比較表示用で、推計の計算には反映しない。

## 3D表示の鮮明さ

![修正前後（DPR 1.5）](img/sharpness-before-after.png)

| 原因 | 対処 |
|---|---|
| 描画解像度を起動時のDPRで固定していたため、表示後のズームや別モニターへの移動で引き伸ばされていた（100%→150%で、必要な1920×1080に対し1280×720） | DPRの変化に追従し、物理ピクセルと1:1で描画（DPR 2が上限） |
| 高DPI画面でもタイルのLODが1倍相当のままだった | DPRに応じて地面の `maximumScreenSpaceError` を調整（1.5倍まで）。建物は 12 → 8 |
| FXAA・Bloom が画面全体（建物・文字も含む）をにじませていた | どちらも無効化。輪郭はMSAA 4x、コースの発光はライン自体の表現で維持 |
| 走査線オーバーレイ（`.scanline`）が3D領域に重なっていた | 削除 |
| 取得に失敗したタイルが低解像度のまま残る可能性があった | 最大3回まで再試行。読込中はステータスバーに残り枚数を表示 |

描画時間（1フレーム、GPUなしのヘッドレスChrome、全体表示、修正後はカメラ表示込み）：DPR 1 で 1197 → 1111 ms、DPR 1.5 で 2076 → 1715 ms。DPR 1.5 の修正後は、一部のタイルを読み込んでいる途中の値。

## 読み込み速度

初回表示（キャッシュなし）で地面が長くぼやけていた原因は、1枚約100KBの標高タイル約60枚の到着待ち、1個1〜3MBの建物データとの帯域の取り合い、z2 からの段階読み込みでした。

- **標高**：`data/terrain.bin.gz`（198KB）に加工して同梱（`tools/build_terrain.mjs`）。市街地は約20m、周辺は約250m間隔。
- **航空写真**：コース周辺の1枚（`data/ground.jpg`、`tools/build_ground.html`）を先に表示し、詳細タイルが揃ったら外す。タイルは市周辺の z10 以上だけを読む（範囲外は暗い背景）。
- **建物**：地面が揃ってから読む（最長12秒待ち）。コースやパネルの表示は建物を待たない。

`terrain.bin.gz` と `ground.jpg` は、国土地理院の標高タイル・地理院タイルを加工して作成したものです。

残る課題：建物データ（PLATEAU配信）は属性表が無圧縮のため大きく、遅い回線では表示完了まで1分以上かかります。属性を必要なものだけに絞れば大幅に小さくできる見込みです。
