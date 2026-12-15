# Toyokawa Marathon Lab

豊川市「トヨカワシティマラソン大会」の運営改善に向けて、提案用に作った3D都市デジタルツインのプロトタイプです（Phase 1）。
国土交通省 Project PLATEAU の豊川市3D都市モデル上で、次の3つの画面を上部のタブで切り替えます。

| タブ | 内容 |
|---|---|
| **MARATHON** | 2025年大会のコース、3,200人のランナー、交通規制、人数計測AIカメラ（仮想） |
| **TRAFFIC** | 通常時の道路交通量。道路の色と太さ、走る車両の粒子、仮想AIカメラ18地点、時間帯・地点の分析 |
| **SIMULATION** | 交通規制をかけたときの迂回と交通量の変化。規制の場所・種類・時刻を変えて比較 |

![overview](docs/img/overview.png)

## 機能：MARATHON

**3D都市モデル・コース**
- PLATEAU 豊川市（2022年度）の LOD2 建築物（3D Tiles）を PLATEAU の配信元から直接ストリーミングし、計測高さで色分けして表示
- 国土地理院の標高タイルから作った地形の上に、10km・5km・3kmのコース・km地点・関門時刻・スタート/ゴールを描画
- 2D表示（真上からの正射影）と3D表示の切替、カメラのプリセット、建物・交差点・規制区間をクリックすると詳細を表示

**交通規制（2025年大会の公式交通規制図）**
- 車両通行禁止は赤、片側1車線規制（姫街道東進）はオレンジ、車両通行可能区間は水色のラインと通行可能方向を示す矢印で表示。規制図にある主要交差点19か所も表示
- 規制タイムスライダー（9:00〜13:00）で時刻を動かすと、規制前（淡色）→規制中→解除（グレー）と表示が変わる
- 解除時刻の表示を切り替えられる
  - **公式予定**：10:00〜12:00、片側規制 10:10〜11:10
  - **推定解除**：ランナーシミュレーションの最終通過時刻から区間ごとに推定
- 画面上部の「マラソンコース／交通規制／重ねて表示」で表示内容を切り替えられる（レイヤーごとの切替も可能）

**ランナーシミュレーション（3,200人）**
- 定員とスタート時刻（10km 1,300人 10:30、5km 700人 10:45、3km・ジョギング 1,200人 10:55）は2025年大会の公式情報を使用
- ランナー一人ひとりに異なるペースを割り当て、スタートラインの通過時刻にも差を付けている。走るうちにペースが落ちていくため、先頭・中間・後方の集団に自然に分かれる
- 3kmは中学生とジョギングで、走行速度の分布を別々に設定
- 描画は1つの `BillboardCollection` で行い、ランナーごとの Entity は作らない。走行中のランナーは、進行方向に向いた小さな発光粒子（濃い色の中心＋暗色の縁取り＋淡いグロー＋短い残像）。色は 10km 青緑・5km オレンジ・3km マゼンタ
- 先頭集団（先頭から250m以内）は大きく不透明に、一般ランナーはやや小さく半透明に表示。走行中は表示を目立たせるため、コースラインの発光を自動で弱める
- 各コースの先頭（▲・白縁）と最後尾（◇・黄縁）を専用マーカーで示し、「10K LEAD 32:00 8.79km」のようなラベル（スタートからの経過時間・走行距離）を表示。判定は座標ではなくコース上の累積走行距離で行い、待機中・ゴール済み・収容されたランナーは除外する。ラベルは計6個のみで、重なった場合は画面上で上下にずらす
- 距離から位置・進行方向を引くテーブルを事前に計算し、進行方向の更新は曲がり角を通過したときだけ行う。更新コストは1フレームあたり約0.2ms（ヘッドレスChromeで計測）
- 右パネルに、コース別の先頭位置・最後尾位置・集団の全長を表示。主要交差点ごとに、最後尾ランナーの推定通過時刻（複数コースが通る場合は全コース中の最終）と、公式の規制解除予定時刻を区別して表示する
- 下部のタイムライン（9:30〜12:30）：再生・一時停止（Space キー）、リセット、任意時刻へのジャンプ、速度 1/10/30/60/120倍（初期値は60倍）
- 右パネルにリアルタイムで集計を表示：参加予定、スタート待機、走行中、ゴール、制限時間超過、コース別の状況、ゴール達成率、主要交差点ごとの通過人数（延べ）と最終ランナーの推定通過時刻

> ⚠ ランナーの走行速度・分布・通過時刻は**シミュレーション上の仮定であり、実測値ではありません**。
> - ペースは対数正規分布で、走るうちに最大8%遅くなる設定です。
> - 途中関門はネットタイムで判定し、最終の制限時間は号砲からの時間で判定します。
> - 制限時間を超えたランナーは収容扱いとし、ゴールさせません。
> - 仮定値は `js/sim/runner-model.js` の `SIM_ASSUMPTIONS` にまとめています。

**AIカメラ（仮想・8地点）**
- 主要交差点8か所に仮想のAIカメラを配置し、地図上にアイコンと累計通過人数（延べ）を表示。ランナーの通過に合わせて増える
- カメラ（または右パネルのタイル）をクリックすると、累計・直近5分・ピークと、5分ごとのコース別グラフ・表を表示
- レイヤー一覧でON/OFFできる。「⤓ JSON」で、表示時刻までのデータを実機と同じ形式で保存できる
- 実機の計測値は `data/camera-counts.<名前>.json` に置き、`?feed=<名前>` で差し替える（例：`?feed=sample`）。形式は [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) を参照

> ⚠ カメラは提案用の仮想配置で、**実機は設置していません**。人数はシミュレーション値で、検知漏れや二重計測は含みません。

## 機能：TRAFFIC（通常時の交通量）

![traffic](docs/img/traffic.png)

- 国土交通省 令和3年度（2021年度）道路交通センサスの交通量を、コース周辺の主要道路約240km（OpenStreetMap）に対応づけて表示（79区間）
- 道路の色分けは、交通量／交通負荷／旅行速度／データの有無から選択。線の太さは交通量に比例
- 車両を光る粒子で表示。台数と密度は交通量に比例し、色で向き（北・東行き／南・西行き）を区別
- 0〜24時のタイムライン（1〜1800倍速）、平日／休日（推定）の切り替え、3D柱、ヒートマップ
- 道路・交差点・AIカメラ地点をクリックすると、方向別の交通量、時間帯別グラフ、平日と休日の比較、出典と調査日を表示
- ANALYSIS：時間帯×地点の表、方向別、地点の順位
- 「データの有無」を選ぶと、調査値のない道路と、AIカメラの設置候補8か所を理由つきで表示
- AIカメラの計測値（CSV / JSON）を読み込むと、その道路の通常交通量を置き換える。形式は [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## 機能：SIMULATION（交通規制の影響）

通常時（上）と、2025年大会の規制中（下）

![simulation-normal](docs/img/simulation-normal.png)
![simulation](docs/img/simulation.png)

- シナリオ：通常時／2025年大会の交通規制／姫街道の規制のみ／カスタム（地図で道路を選び、全面通行止め・片側車線規制・片方向のみ通行止めと時刻を設定。複数区間可）。大会と姫街道のシナリオでは、姫街道 市役所前を「片側1車線規制（2025年）」と「全面通行止め（仮想）」で切り替え、2つの結果を表で比較
- 規制区間を通る交通を、道路網のグラフ上で複数の迂回路に割り当て、道路ごとの増減を計算。迂回路がない交通と、想定容量を超える道路も表示
- BASELINE（通常時）／SCENARIO（規制後）／DIFFERENCE（変化）の切り替え。交通量と混雑リスクは別の指標として表示
- 増加が大きい道路・交差点の順位（クリックで移動）、主な迂回経路、道路ごとの規制前後の推移
- 時刻はマラソンの進行と共通。解除時刻は「公式の予定時刻」と「最終ランナーから推定」を選べる
- 平日比、規制区間を避ける割合などの前提は、画面のスライダーで変更できる
- 大会当日のAIカメラ計測値を読み込むと、試算と並べて検証できる

### 交通データの区分

| 表示 | 意味 |
|---|---|
| 公表実測値 | 令和3年度調査で観測された区間の値（平日。7〜19時の時間値） |
| 公表推定値 | 非観測の区間などについて、国が公表した推定値（平日） |
| 仮定値（公表値なし） | センサスの対象外、または交通量の記載がない道路。道路種別ごとの仮定値で、ゼロとしては扱わない |
| 休日・仮定に基づく推定値 | 平日の値に平日比（初期値90%）と休日の時間変動を掛けた値。**休日の実測値ではない** |
| AIカメラ実測 | 実機の計測値（現在はなし） |
| デモ用サンプル | 形式確認用。実測ではない |
| シミュレーション結果 | 規制後の交通量、車両の動き |

> ⚠ **仮定に基づく推計であり、公式の渋滞予測ではありません。実際の規制解除は、警察・大会運営者の判断によります。**
> - センサスは**平日**の調査です。大会は日曜日のため、SIMULATION は休日の推定値を初期値にしています。
> - 迂回は、規制区間の手前900m以内で分かれ、900m以内で元の道に戻ると仮定しています。実際の出発地・目的地、信号、行列、誘導、細い道路への流入は考慮していません。
> - 通行止めになる道路のほとんどには公表値がなく、道路種別ごとの仮定値で計算しています（仮定値は `js/data/assumptions.js`）。
> - 区間と道路の対応は、路線名と区間延長から推定したものです。県道31号は、公式規制図を再現した線と約56m重なるため、北西方向が規制対象になっています（公式図との照合が必要）。
> - AIカメラ18地点は提案用の仮想配置で、実機は設置していません。

### URL パラメータ

| パラメータ | 例 | 説明 |
|---|---|---|
| `view` | `?view=himekaido` | 初期カメラ（`overview` / `start` / `himekaido` / `honohara` / `top`） |
| `tab` | `?tab=simulation` | 最初に開くタブ（`marathon` / `traffic` / `simulation`） |
| `metric` / `pane` | `?tab=traffic&metric=load` | TRAFFIC の色分け（`volume` / `load` / `speed` / `gap`）と表示（`monitoring` / `analysis`） |
| `hime` | `?tab=simulation&hime=full` | 姫街道 市役所前を全面通行止め（仮想）にして開く |
| `scenario` / `compare` / `indicator` | `?tab=simulation&scenario=event2025&compare=diff` | シナリオ（`none` / `event2025` / `himekaido` / `custom`）、比較（`base` / `scenario` / `diff`）、指標（`change` / `risk`） |
| `day` / `spot` | `?tab=traffic&day=holiday&spot=TRF-03` | 平日・休日（`weekday` / `holiday`）、選択する計測地点 |
| `counts` | `?tab=simulation&counts=sample` | 車両の計測データ `data/traffic-counts.<名前>.json` を読み込む |
| `mode` | `?mode=2d` | 2D表示で開始する |
| `display` | `?display=both` | 表示内容（`course` / `regulation` / `both`） |
| `t` / `paused` / `speed` | `?t=11:05&paused=1&speed=30` | シミュレーションの開始時刻・一時停止・再生速度 |
| `cam` / `feed` | `?cam=CAM-06&feed=sample` | 選択するカメラ・カメラの計測データ |
| `basemap` | `?basemap=pale-dark` | 背景地図（既定 `photo` / `photo-dark` / `pale-dark` / `std`） |
| `present` | `?present=1` | パネルを隠した状態で開始する |

![regulation](docs/img/regulation-2d.png)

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

公開中のURL：

| 版 | URL |
|---|---|
| 最新（MARATHON / TRAFFIC / SIMULATION の3タブ） | https://futurocketco.github.io/toyokawa-marathon-lab/ |
| 以前の版（マラソン画面のみ、2026年12月11日公開） | https://futurocketco.github.io/toyokawa-marathon-lab/v1/ |

`v1/` は以前の版をそのまま固定したコピーです。更新はしません。

## 今後の拡張（未実装・拡張を想定した構造）

AIカメラの実機データの自動受信、人流のヒートマップ、コース候補の比較、規制計画の保存と共有。
各機能は `js/layers/` にモジュールを追加し、`LayerRegistry` に登録すれば追加できます（[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 参照）。

## 出典（第三者データ・ライブラリ）

- 3D都市モデル：国土交通省 Project PLATEAU（豊川市 2022年度）
- 地形・背景地図：国土地理院（地理院タイル）
- コース：豊川市「2025トヨカワシティマラソン大会 開催要項」コース図・交通規制図をもとに作成
- 道路交通：国土交通省「[令和3年度 全国道路・街路交通情勢調査](https://www.mlit.go.jp/road/census/r3/)」箇所別基本表・時間帯別交通量表（愛知県）を加工。対応づけた区間の一覧と観測地点は `data/traffic.json` の `sections`
- 道路形状：© OpenStreetMap contributors（ODbL）。`data/courses.geojson` `data/traffic.json` などは OSM から派生したデータです
- CesiumJS：Apache License 2.0

## Copyright & License

**© 2026 FutuRocket Inc. All Rights Reserved.**

**日本語**
- FutuRocket株式会社が独自に開発した部分（ソースコード、画面デザイン、文書など）の著作権は同社に帰属し、すべての権利を留保します。
- 本リポジトリは、技術紹介・営業・評価用のデモとして公開しています。**オープンソースではなく、独自開発部分にMIT等のオープンソースライセンスは付与していません。**
- 複製、改変、再配布、商用利用などには、書面による事前の許諾が必要です。ただし、デモサイトの閲覧、GitHubの利用規約で認められた閲覧・フォーク等、法令で認められた利用は妨げません。詳しくは [LICENSE](LICENSE) をご覧ください。
- PLATEAU、道路交通センサス、国土地理院、OpenStreetMap、CesiumJS などの第三者のデータ・ソフトウェアには、それぞれの条件が適用されます（[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。

**English**
- FutuRocket Inc. owns the copyright in the parts it developed (source code, interface design, documentation, etc.) and reserves all rights.
- This repository is public as a demo for technical introduction, sales and evaluation. **It is not open source: no open source license, such as MIT, is granted for the parts developed by FutuRocket.**
- Copying, modification, redistribution or commercial use requires prior written permission. This does not restrict viewing the demo site, viewing and forking as allowed by GitHub's Terms of Service, or uses permitted by law. See [LICENSE](LICENSE).
- Third-party data and software, including PLATEAU, the road traffic census, GSI, OpenStreetMap and CesiumJS, remain under their own terms. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
