// Planned (Phase 2+) layers. They are registered so the UI shows the roadmap, but are not loaded.
// To implement one: replace the stub with a module exposing init()/setVisible() and set phase: 1.
// Suggested data contracts are documented in docs/ARCHITECTURE.md.

const stub = (id, label, desc, dataContract) => ({
  id, label, desc, dataContract, group: 'planned', phase: 2, defaultVisible: false,
  async init() {}, setVisible() {},
});

export const plannedLayers = [
  stub('sensors', 'AIデバイス設置地点', 'エッジAIカメラ（低価格）の設置位置・稼働状態', 'data/sensors.geojson (Point: id, name, type, installedAt, status)'),
  stub('flow-counts', '歩行者・車両 通過数', 'デバイスごとの通過数を3Dの柱で表示', 'api/counts?from&to&interval (sensorId, ts, pedestrians, vehicles)'),
  stub('heatmap', '人流ヒートマップ', '沿道の滞留・混雑をヒートマップ表示', 'grid/H3 cells with counts per time bin'),
  stub('playback', '時間帯別データ再生', 'タイムラインで大会当日の推移を再生', 'Cesium clock + SampledProperty per sensor'),
  stub('compare-days', '通常日 vs 大会当日', '同時刻の交通量差分を比較', 'two count series aligned by time-of-day'),
  stub('candidates', 'コース候補の比較', '複数のコース案の距離・規制延長・影響を比較', 'data/course-candidates.geojson (LineString, status: candidate)'),
  stub('regulation', '交通規制区間', '通行止め・片側規制の区間と時間帯', 'data/regulation.geojson (LineString: type, start, end)'),
];
