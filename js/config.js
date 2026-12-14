// Central configuration: data sources, camera presets and styling.
// All endpoints below are public, key-less and CORS-enabled (verified 2026-12).

import { LOAD } from './data/assumptions.js';

export const CONFIG = {
  app: {
    title: 'TOYOKAWA MARATHON LAB',
    phase: 'PHASE 1 PROTOTYPE',
  },

  // Local geoid height (m) around Toyokawa city hall, from GSI geoid calculator
  // (latitude 34.83, longitude 137.378 -> 39.90 m). PLATEAU 3D Tiles use ellipsoidal heights,
  // GSI DEM uses orthometric heights, so terrain = DEM + geoid.
  geoidHeight: 39.9,

  sources: {
    plateau: {
      label: 'PLATEAU 豊川市 建築物モデル (2022)',
      // From the PLATEAU data catalog API (api.plateauview.mlit.go.jp/datacatalog/plateau-datasets)
      lod2: 'https://assets.cms.plateau.reearth.io/assets/a9/7a1ebd-5d1b-4639-9e33-1dae40570e31/23207_toyokawa-shi_city_2022_citygml_4_op_bldg_3dtiles_lod2_no_texture/tileset.json',
      lod2Texture: 'https://assets.cms.plateau.reearth.io/assets/04/8ab6d2-1915-4fb1-87a2-865e9841b382/23207_toyokawa-shi_city_2022_citygml_4_op_bldg_3dtiles_lod2/tileset.json',
      lod1: 'https://assets.cms.plateau.reearth.io/assets/fe/67c191-2f9b-4abc-b750-58877561e40d/23207_toyokawa-shi_city_2022_citygml_4_op_bldg_3dtiles_lod1/tileset.json',
      credit: '出典: 国土交通省 Project PLATEAU（豊川市 2022年度）',
    },
    gsi: {
      photo: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
      pale: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
      std: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
      credit: '国土地理院（地理院タイル）',
      // one light aerial image of the course area, shown until the detailed tiles arrive (tools/build_ground.html)
      quickPhoto: { url: 'data/ground.jpg', size: 1536, rect: [137.3400879, 34.8047829, 137.4060059, 34.8588905] },
    },
  },

  basemaps: [
    // the first entry is the default
    { id: 'photo', label: '航空写真', url: 'photo', minZoom: 10, maxZoom: 18, adjust: { brightness: 1, contrast: 1, saturation: 1, gamma: 1 } },
    { id: 'photo-dark', label: '航空写真（ダーク）', url: 'photo', minZoom: 10, maxZoom: 18, adjust: { brightness: 0.42, contrast: 1.15, saturation: 0.35, gamma: 1.0 } },
    { id: 'pale-dark', label: '淡色地図（ダーク）', url: 'pale', minZoom: 10, maxZoom: 18, adjust: { brightness: 0.24, contrast: 1.6, saturation: 0.0, gamma: 0.9 } },
    { id: 'std', label: '標準地図', url: 'std', minZoom: 10, maxZoom: 18, adjust: { brightness: 1, contrast: 1, saturation: 1, gamma: 1 } },
  ],

  // Camera presets: target [lon, lat], heading/pitch in degrees, range in metres.
  views: {
    overview: { label: 'コース全体', target: [137.3758, 34.8320], heading: -16, pitch: -38, range: 3500 },
    start: { label: 'スタート / ゴール', target: [137.3744, 34.8284], heading: 25, pitch: -32, range: 900 },
    himekaido: { label: '姫街道区間', target: [137.3748, 34.8262], heading: -60, pitch: -28, range: 1100 },
    honohara: { label: '穂ノ原エリア', target: [137.3715, 34.8370], heading: 10, pitch: -38, range: 1700 },
    top: { label: '真上から', target: [137.3756, 34.8325], heading: 0, pitch: -90, range: 3800 },
    traffic: { label: '姫街道・コース周辺', target: [137.3752, 34.8278], heading: 0, pitch: -50, range: 4900 },
    detour: { label: '広域（迂回路）', target: [137.3735, 34.8300], heading: 0, pitch: -62, range: 7600 },
    wide: { label: '広域', target: [137.3755, 34.8290], heading: 0, pitch: -58, range: 7200 },
    himelow: { label: '姫街道（低い視点）', target: [137.3700, 34.8275], heading: 62, pitch: -24, range: 1500 },
    sim: { label: '規制と迂回路', target: [137.3775, 34.8300], heading: 0, pitch: -50, range: 5000 },
    north: { label: '北側の迂回路', target: [137.3790, 34.8410], heading: 0, pitch: -48, range: 2600 },
    south: { label: '南側の迂回路', target: [137.3790, 34.8200], heading: 0, pitch: -48, range: 2600 },
  },

  // Three independent screens on one 3D city. layers: [id, label, note, shown at first]
  tabs: {
    marathon: {
      views: ['overview', 'start', 'himekaido', 'honohara', 'top', 'detour'], basemap: 'photo', palette: 'dark', title: 'SIMULATION TIME · 2025.11.16',
      layers: [
        ['plateau-bldg', 'PLATEAU 建築物モデル（LOD2）', '', true], ['courses', 'マラソンコース', '', true], ['runners', 'ランナー（3,200人シミュレーション）', '', true],
        ['regulation', '交通規制（2025年大会）', '', false], ['poi', 'スタート / 主要交差点', '', true], ['cameras', 'AIカメラ（仮想・8地点）', '', true],
      ],
    },
    traffic: {
      views: ['traffic', 'wide', 'himelow'], basemap: 'photo', palette: 'light', title: 'TIME · 通常時の交通量',
      layers: [
        ['plateau-bldg', 'PLATEAU 3D建物', '2022年度', true], ['roads', '道路の交通量・負荷', '線の色と太さ', true], ['vehicles', '車両の動き', 'シミュレーション', true],
        ['spots', 'AIカメラの計測値', '仮想', true], ['columns', '3D柱グラフ', '地点別', false], ['trafficHeat', '交通量ヒートマップ', '推定', false], ['courses', 'マラソンコース', '参考', false],
      ],
    },
    simulation: {
      views: ['sim', 'wide', 'himelow', 'north', 'south'], basemap: 'photo-dark', palette: 'dark', title: 'SCENARIO TIME',
      layers: [
        ['plateau-bldg', 'PLATEAU 3D建物', '2022年度', true], ['roads', '道路の交通量・負荷', '線の色と太さ', true], ['vehicles', '車両の動き', '迂回車はピンク', true], ['closures', '規制区間・増加量', '', true],
        ['spots', 'AIカメラの計測候補', '仮想', false], ['columns', '3D柱グラフ', '地点別', false], ['trafficHeat', '交通量ヒートマップ', '推定', false], ['courses', 'マラソンコース', '2025年', false], ['runners', 'ランナー', '9〜13時', false],
      ],
    },
  },

  // counted mode, kinds of day and load classes of the traffic tabs (colours from Higashikurume Urban Lab)
  modes: { car: { label: '自動車', unit: '台', color: '#3987e5', glow: '#7cc0ff' } },
  day: { weekday: { label: '平日', color: '#3987e5' }, holiday: { label: '休日（推定）', color: '#d95926', dash: '5 3' } },
  load: { ...LOAD, colors: ['#12a594', '#ffd84d', '#f0384c'], labels: ['余裕あり', 'やや高い', '想定容量超'] },

  buildingStyle: {
    // Height-graded "control room" palette (low -> high)
    stops: [
      [0, '#1a2230'],
      [7, '#1e2d44'],
      [12, '#24405f'],
      [20, '#2b5f86'],
      [32, '#3f93b8'],
    ],
    alpha: 0.92,
    // brighter walls for the TRAFFIC tab, as in Higashikurume Urban Lab
    light: [[0, '#7b92a8'], [7, '#8aa4bc'], [12, '#9bbad3'], [20, '#b0d3ea'], [32, '#cdeaf8']],
  },
};

/** The kinds of values the traffic tabs distinguish everywhere. */
export const DATA_KIND = {
  observed: { label: '公表実測値', cls: 'k-public' },
  estimated: { label: '公表推定値', cls: 'k-pubest' },
  assumed: { label: '仮定値（公表値なし）', cls: 'k-est' },
  holiday: { label: '休日・仮定に基づく推定値', cls: 'k-est' },
  sensor: { label: 'AIカメラ実測', cls: 'k-sensor' },
  sample: { label: 'デモ用サンプル', cls: 'k-sample' },
  sim: { label: 'シミュレーション結果', cls: 'k-sim' },
};
export const tag = (k, text) => `<span class="kind ${DATA_KIND[k].cls}">${text || DATA_KIND[k].label}</span>`;
