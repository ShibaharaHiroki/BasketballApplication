/** 放射状エリアの描画（Plotly の shapes と annotations）。距離と角度の境界は集計と同じ値を使う。 */
import {
  RADIAL_ANGLES_DEG as ANGLES,
  RADIAL_CORNER_M as CORNER,
  RADIAL_RINGS_M as RINGS,
} from '../../../backend/core/court.js';

// 0% から 100% まで 10% ごとの色
export const RATE_COLORS = [
  '#9b9bff', '#9bb0ff', '#9be6ff', '#9bffef', '#9bffb4', '#a8ffa0',
  '#b8ff9b', '#e8ff9b', '#ffec9b', '#ffc09b', '#ff9b9b',
];

export const rateColor = (rate) => RATE_COLORS[Math.round(rate * 10)];

const FAR = 30; // F の外側。コートの外まで伸ばして、コートの枠で切る
const NO_ATTEMPT_COLOR = 'rgba(160,160,160,0.15)';
const BEHIND = 180;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** 正面からの角度 a（度。正は右）と距離 r の点を、コート内の座標にする */
const polarPoint = (court, a, r) => {
  const radians = (a * Math.PI) / 180;
  const halfWidth = court.court_width_m / 2;
  return {
    u: clamp(r * Math.sin(radians), -halfWidth, halfWidth),
    v: clamp(court.basket_from_baseline_m + r * Math.cos(radians), 0, court.half_court_length_m),
  };
};

const toPath = (points) =>
  `${points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.u.toFixed(3)},${p.v.toFixed(3)}`).join(' ')} Z`;

/** 距離 inner〜outer、角度 from〜to の扇形 */
const sector = (court, inner, outer, from, to) => {
  const steps = 96;
  const arc = (r) => Array.from({ length: steps + 1 }, (_, i) => polarPoint(court, from + ((to - from) * i) / steps, r));
  return toPath([...arc(outer), ...(inner > 0 ? arc(inner).reverse() : [])]);
};

/** E のコーナー。side は左が -1、右が 1 */
const cornerRect = (court, side) => {
  const innerU = Math.sqrt(RINGS.D ** 2 - CORNER ** 2);
  const halfWidth = court.court_width_m / 2;
  const top = court.basket_from_baseline_m + CORNER;
  return toPath([
    { u: side * innerU, v: 0 },
    { u: side * halfWidth, v: 0 },
    { u: side * halfWidth, v: top },
    { u: side * innerU, v: top },
  ]);
};

/** エリア名 → 形（後ろのものほど上に描かれる） */
const zonePaths = (court) => {
  const { inner, outer } = ANGLES;
  // E の左右の範囲は、コーナーの高さまで
  const eLimit = (Math.acos(CORNER / RINGS.E) * 180) / Math.PI;
  const paths = {
    F1: sector(court, RINGS.E, FAR, -BEHIND, -ANGLES.F),
    F2: sector(court, RINGS.E, FAR, -ANGLES.F, ANGLES.F),
    F3: sector(court, RINGS.E, FAR, ANGLES.F, BEHIND),
    E2: sector(court, RINGS.D, RINGS.E, -eLimit, -inner),
    E3: sector(court, RINGS.D, RINGS.E, -inner, inner),
    E4: sector(court, RINGS.D, RINGS.E, inner, eLimit),
  };
  for (const [ring, from, to] of [['D', RINGS.C, RINGS.D], ['C', RINGS.B, RINGS.C]]) {
    paths[`${ring}1`] = sector(court, from, to, -BEHIND, -outer);
    paths[`${ring}2`] = sector(court, from, to, -outer, -inner);
    paths[`${ring}3`] = sector(court, from, to, -inner, inner);
    paths[`${ring}4`] = sector(court, from, to, inner, outer);
    paths[`${ring}5`] = sector(court, from, to, outer, BEHIND);
  }
  paths.E1 = cornerRect(court, -1);
  paths.E5 = cornerRect(court, 1);
  paths.B1 = sector(court, RINGS.A, RINGS.B, -BEHIND, -ANGLES.B);
  paths.B2 = sector(court, RINGS.A, RINGS.B, -ANGLES.B, ANGLES.B);
  paths.B3 = sector(court, RINGS.A, RINGS.B, ANGLES.B, BEHIND);
  paths.A = sector(court, 0, RINGS.A, -BEHIND, BEHIND);
  return paths;
};

const midRadius = (from, to) => (from + to) / 2;

/** エリア名 → 数値を表示する位置 */
const labelPositions = (court) => {
  const c = midRadius(RINGS.B, RINGS.C);
  const d = midRadius(RINGS.C, RINGS.D);
  const e = midRadius(RINGS.D, RINGS.E);
  const b = midRadius(RINGS.A, RINGS.B);
  const halfWidth = court.court_width_m / 2;
  const corner = {
    u: (Math.sqrt(RINGS.D ** 2 - CORNER ** 2) + halfWidth) / 2,
    v: (court.basket_from_baseline_m + CORNER) / 2,
  };
  const points = {
    A: polarPoint(court, 0, 1.3),
    B1: polarPoint(court, -72, b),
    B2: polarPoint(court, 0, b),
    B3: polarPoint(court, 72, b),
    C1: polarPoint(court, -76, c),
    C2: polarPoint(court, -36, c),
    C3: polarPoint(court, 0, c),
    C4: polarPoint(court, 36, c),
    C5: polarPoint(court, 76, c),
    D1: polarPoint(court, -74, d),
    D2: polarPoint(court, -36, d),
    D3: polarPoint(court, 0, d),
    D4: polarPoint(court, 36, d),
    D5: polarPoint(court, 74, d),
    E1: { u: -corner.u, v: corner.v },
    E2: polarPoint(court, -44, e),
    E3: polarPoint(court, 0, e),
    E4: polarPoint(court, 44, e),
    E5: { u: corner.u, v: corner.v },
    F1: polarPoint(court, -38, 9.6),
    F2: polarPoint(court, 0, 9.6),
    F3: polarPoint(court, 38, 9.6),
  };
  return points;
};

/** 放射状エリアの塗りと境界線 */
export const buildRadialShapes = (court, zones, showColor) => {
  const byName = new Map(zones.map((z) => [z.zone, z]));
  return Object.entries(zonePaths(court)).map(([name, path]) => {
    const zone = byName.get(name);
    const fill = zone?.attempts > 0 ? rateColor(zone.fg_pct) : NO_ATTEMPT_COLOR;
    return {
      type: 'path',
      path,
      fillcolor: showColor ? fill : 'rgba(0,0,0,0)',
      line: { color: '#d11919', width: 1.5 },
      layer: 'below',
    };
  });
};

/** 各エリアの名前と成功率 */
export const buildRadialAnnotations = (court, zones) => {
  const positions = labelPositions(court);
  return zones.map((z) => {
    const percent = z.attempts > 0 ? `${(z.fg_pct * 100).toFixed(1)}%` : '0.0%';
    return {
      x: positions[z.zone].u,
      y: positions[z.zone].v,
      text: `<b>${z.zone}</b><br>${percent}<br>(${z.made}/${z.attempts})`,
      showarrow: false,
      font: { size: 10, color: '#ffffff' },
      bgcolor: 'rgba(40,40,40,0.78)',
      borderpad: 2,
    };
  });
};
