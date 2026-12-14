# Third-Party Notices / 第三者のデータ・ソフトウェア

Toyokawa Marathon Lab は、以下の第三者のデータとソフトウェアを利用しています。これらには各権利者の条件が適用され、[LICENSE](LICENSE)（FutuRocket株式会社の独自開発部分の権利表示）は適用されません。

This project uses the third-party data and software below. Their own terms apply; the [LICENSE](LICENSE) file, which covers only the parts developed by FutuRocket Inc., does not.

| 対象 / Material | 本リポジトリでの使用 / Use here | 権利者・クレジット / Credit | 条件 / Terms |
|---|---|---|---|
| 3D都市モデル（PLATEAU） | 配信データをブラウザから直接読み込み（ファイルは同梱していない） | 国土交通省 [Project PLATEAU](https://www.mlit.go.jp/plateau/) 豊川市（2022年度） | [PLATEAUサイトポリシー](https://www.mlit.go.jp/plateau/site-policy/)（公共データ利用規約 PDL1.0、CC BY 4.0 と互換） |
| 道路交通センサス | `data/traffic.json` に加工した値を収録 | 国土交通省「[令和3年度 全国道路・街路交通情勢調査](https://www.mlit.go.jp/road/census/r3/)」を加工して作成 | [国土交通省ウェブサイトの利用条件](https://www.mlit.go.jp/link.html)（公共データ利用規約 PDL1.0） |
| 標高タイル・地理院タイル | `data/terrain.bin.gz`、`data/ground.jpg` に加工して同梱。背景地図はブラウザから直接読み込み | [国土地理院（地理院タイル）](https://maps.gsi.go.jp/development/ichiran.html)を加工して作成 | 国土地理院コンテンツ利用規約。基本測量成果の複製・使用には、測量法に基づく手続きが必要な場合がある |
| 道路・交差点などの地図データ | `data/courses.geojson` `data/km-markers.geojson` `data/poi.geojson` `data/regulation.geojson` `data/cameras.geojson` `data/traffic.json` `data/traffic-spots.json`（OpenStreetMapの派生データベース） | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。左記の派生データも ODbL 1.0 で利用できる |
| 大会コース・交通規制の情報 | 上記データの作成時に参照（座標は当社が再現したもので、公式データではない） | 豊川市「2025トヨカワシティマラソン大会」[開催要項](https://www.city.toyokawa.lg.jp/material/files/group/48/2025boshuyoko.pdf)・[交通規制図](https://www.city.toyokawa.lg.jp/material/files/group/48/toyokawacitymkisei.pdf) | 豊川市に帰属。資料自体は同梱していない |
| CesiumJS 1.148.1 | jsDelivr から読み込み（同梱していない） | Copyright 2011-2026 CesiumJS Contributors | [Apache License 2.0](https://github.com/CesiumGS/cesium/blob/main/LICENSE.md)。同梱する第三者ソフトウェアの表記も同ファイルを参照 |
| Noto Sans JP / Rajdhani / JetBrains Mono | Google Fonts から読み込み（同梱していない） | © Adobe / Indian Type Foundry / The JetBrains Mono Project Authors | [SIL Open Font License 1.1](https://openfontlicense.org/) |

## 補足 / Notes

- 加工・編集は FutuRocket株式会社が行いました。国、自治体、その他の権利者が作成または承認したものではありません。
  Data was processed by FutuRocket Inc. It was not created or endorsed by the government bodies or other right holders named above.
- 派生データベースを再利用する場合は、OpenStreetMap のクレジットと ODbL の条件（同一ライセンスでの提供など）に従ってください。`data/traffic.json` に含まれる道路交通センサスの値には、国土交通省の出典も記載してください。
  When you reuse the derived databases, credit OpenStreetMap and follow the ODbL, including share-alike.
- `docs/img/` の画像には、上記の地図・3D都市モデルが写っています。該当部分には各権利者の条件が適用されます。
  Images in `docs/img/` show the maps and 3D city models above, to which their own terms apply.
- 最新の条件は各リンク先で確認してください。Please check the linked pages for the current terms.
