/**
 * コートの座標系（データの 位置X / 位置Y とメートルの対応）。
 *
 * 入力データの座標は、エンドライン（ベースライン）からの距離が x、コートの幅方向が y。
 * 両チームとも同じハーフコートに記録されている。
 *
 * 下の換算値は、2P / 3P のラベルと 3P ライン（FIBA: 半径 6.75m、コーナーはサイドラインから 0.9m）が
 * 一致するように、11 試合のシュート 1037 本から推定したもの（ラベルと食い違うのは 1 本）。
 * 記録ツールが変わって位置がずれる場合は、ここの値を調整する。
 */

// データ座標の 1m あたりの値
const SCALE_X = 27.0; // エンドラインからの距離方向
const SCALE_Y = 21.25; // コートの幅方向
// エンドラインの x、コート中央（リングの真正面）の y
const BASELINE_X = -10.0;
const CENTER_Y = 174.0;

// FIBA 規格（メートル）
const BASKET_FROM_BASELINE_M = 1.575;

// ペイント内のエリア番号。レイアップにはエリアの記録がないので、別に扱う。
// 公式の定義は未確認で、参考の貢献度表（2P PAINT / 2P MID の期待値）と一致するように判定した
const PAINT_AREAS = new Set([9, 10, 13, 14, 23, 27]);

/** 2P シュートがペイント内か。 */
export function isPaintShot({ action, area }) {
  return action.includes('レイアップ') || PAINT_AREAS.has(area);
}

/** フロントでコートを描くための換算値と寸法。 */
export function courtGeometry() {
  return {
    scale_x: SCALE_X,
    scale_y: SCALE_Y,
    baseline_x: BASELINE_X,
    center_y: CENTER_Y,
    court_width_m: 15.0,
    half_court_length_m: 14.0,
    basket_from_baseline_m: BASKET_FROM_BASELINE_M,
    three_point_radius_m: 6.75,
    three_point_corner_m: 0.9, // コーナーの 3P ラインとサイドラインの距離
    key_width_m: 4.9,
    free_throw_line_m: 5.8, // エンドラインからフリースローラインまで
    free_throw_circle_radius_m: 1.8,
    restricted_area_radius_m: 1.25,
    backboard_from_baseline_m: 1.2,
    backboard_width_m: 1.8,
    rim_radius_m: 0.225,
    center_circle_radius_m: 1.8,
  };
}

/** リング中心から見た位置（m）。dx はコートの奥方向、dy はコートの幅方向。 */
function fromBasket(x, y) {
  return { dx: (x - BASELINE_X) / SCALE_X - BASKET_FROM_BASELINE_M, dy: (y - CENTER_Y) / SCALE_Y };
}

/** リング中心からの距離（m）。 */
export function shotDistanceM(x, y) {
  const { dx, dy } = fromBasket(x, y);
  return Math.hypot(dx, dy);
}

/** コート上の位置（m）。u は幅方向（中央が 0）、v はエンドラインからの距離。 */
export function courtPosition(x, y) {
  const { dx, dy } = fromBasket(x, y);
  return { u: dy, v: dx + BASKET_FROM_BASELINE_M };
}

// ---------- エリア別（area A〜K） ----------

// 元データのエリア番号 → 区分。2, 7, 12, 15, 19 は参考の試合に出てこないので、座標の範囲から判定した
const AREA_ZONE_BY_CODE = {
  1: 'A', 3: 'A', 7: 'A',
  2: 'B', 4: 'B',
  5: 'C', 8: 'C',
  6: 'D',
  11: 'E',
  12: 'F',
  9: 'G', 10: 'G', 13: 'G', 14: 'G', 23: 'G', 27: 'G',
  15: 'H', 17: 'H', 21: 'H',
  19: 'I', 22: 'I',
  25: 'J',
  26: 'K',
};

export const AREA_ZONE_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];

/** シュートの区分（A〜K）。エリア番号がないシュートは null。 */
export function areaZone({ area }) {
  return AREA_ZONE_BY_CODE[area] ?? null;
}

// ---------- 放射状エリア ----------

// リングからの距離の境界（m）。A〜D は 2P、E・F は 3P
export const RADIAL_RINGS_M = { A: 2.45, B: 3.83, C: 5.21, D: 6.75, E: 7.65 };
// 正面からの角度の境界（度）。公式の定義は未確認で、参考の図から読み取った値
export const RADIAL_ANGLES_DEG = { B: 40, inner: 20.5, outer: 51, F: 12 };
// E のうち、コーナーとして分ける範囲（リングの高さからの距離、m）
export const RADIAL_CORNER_M = 1.5;

export const RADIAL_ZONE_NAMES = [
  'A',
  ...['B1', 'B2', 'B3'],
  ...['C1', 'C2', 'C3', 'C4', 'C5'],
  ...['D1', 'D2', 'D3', 'D4', 'D5'],
  ...['E1', 'E2', 'E3', 'E4', 'E5'],
  ...['F1', 'F2', 'F3'],
];

/** 5 分割のエリアの番号（左から 1〜5）。 */
function fiveSector(angle, isLeft) {
  if (angle < RADIAL_ANGLES_DEG.inner) return 3;
  if (angle < RADIAL_ANGLES_DEG.outer) return isLeft ? 2 : 4;
  return isLeft ? 1 : 5;
}

/**
 * シュートの放射状エリア。距離だけでなく 2P / 3P のラベルも見るので、3P は必ず E か F に入る。
 * 座標がないシュートには使えない。
 */
export function radialZone({ x, y, shot_points: points }) {
  const { dx, dy } = fromBasket(x, y);
  const distance = Math.hypot(dx, dy);
  const angle = (Math.atan2(Math.abs(dy), dx) * 180) / Math.PI;
  const isLeft = dy < 0;

  if (points === 3) {
    if (distance >= RADIAL_RINGS_M.E) {
      if (angle < RADIAL_ANGLES_DEG.F) return 'F2';
      return isLeft ? 'F1' : 'F3';
    }
    if (dx < RADIAL_CORNER_M) return isLeft ? 'E1' : 'E5';
    if (angle < RADIAL_ANGLES_DEG.inner) return 'E3';
    return isLeft ? 'E2' : 'E4';
  }
  if (distance < RADIAL_RINGS_M.A) return 'A';
  if (distance < RADIAL_RINGS_M.B) {
    if (angle < RADIAL_ANGLES_DEG.B) return 'B2';
    return isLeft ? 'B1' : 'B3';
  }
  return `${distance < RADIAL_RINGS_M.C ? 'C' : 'D'}${fiveSector(angle, isLeft)}`;
}
