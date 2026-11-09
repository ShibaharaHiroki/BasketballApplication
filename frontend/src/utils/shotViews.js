/** エリア別シュート成功率とヒートマップの描画（Plotly の shapes・annotations・traces）。 */
import { shotBand } from './court';
import { rateColor } from './radialZones';

const AREA_LINE = { color: '#d11919', width: 2 };
const NO_ATTEMPT_COLOR = 'rgba(160,160,160,0.18)';
// 図の見た目の区切り。集計はエリア番号で行う
const CORNER_ROW_V = 2.0;
const CENTER_LANE_U = 1.05;
const ARC_STEPS = 48;

const toPath = (points) =>
  `${points.map(([u, v], i) => `${i === 0 ? 'M' : 'L'} ${u.toFixed(3)},${v.toFixed(3)}`).join(' ')} Z`;

const rectPoints = (u0, v0, u1, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];

/** 区分名 → 閉じた形の頂点。図の左（u が正）が J・K・I・H */
const areaPolygons = (court) => {
  const halfW = court.court_width_m / 2;
  const keyHalf = court.key_width_m / 2;
  const cornerU = halfW - court.three_point_corner_m;
  const length = court.half_court_length_m;
  const freeThrow = court.free_throw_line_m;
  const basket = court.basket_from_baseline_m;
  const radius = court.three_point_radius_m;
  const { boxes, depth } = shotBand(court);

  const arcV = (u) => basket + Math.sqrt(radius ** 2 - u ** 2);
  // 3P の円弧。コーナー側（u = cornerU）からレーン側（u = CENTER_LANE_U）へ
  const arc = Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const u = cornerU + ((CENTER_LANE_U - cornerU) * i) / ARC_STEPS;
    return [u, arcV(u)];
  });
  const mirror = (points) => points.map(([u, v]) => [-u, v]);

  const inside = [[keyHalf, CORNER_ROW_V], [cornerU, CORNER_ROW_V], ...arc, [CENTER_LANE_U, freeThrow], [keyHalf, freeThrow]];
  const outside = [[CENTER_LANE_U, length], [halfW, length], [halfW, CORNER_ROW_V], [cornerU, CORNER_ROW_V], ...arc];
  const corner = rectPoints(cornerU, 0, halfW, CORNER_ROW_V);
  const row = rectPoints(keyHalf, 0, cornerU, CORNER_ROW_V);
  const laneTop = arcV(CENTER_LANE_U);

  return {
    layup_left: rectPoints(boxes.left.from, -depth, boxes.left.to, 0),
    dunk: rectPoints(boxes.dunk.from, -depth, boxes.dunk.to, 0),
    layup_right: rectPoints(boxes.right.from, -depth, boxes.right.to, 0),
    J: corner,
    E: mirror(corner),
    K: row,
    F: mirror(row),
    G: rectPoints(-keyHalf, 0, keyHalf, freeThrow),
    I: inside,
    C: mirror(inside),
    H: outside,
    A: mirror(outside),
    // D と B の境は 3P の円弧（緩いので、レーンの中央も通す）
    D: [[-CENTER_LANE_U, freeThrow], [CENTER_LANE_U, freeThrow], [CENTER_LANE_U, laneTop], [0, arcV(0)], [-CENTER_LANE_U, laneTop]],
    B: [[-CENTER_LANE_U, laneTop], [0, arcV(0)], [CENTER_LANE_U, laneTop], [CENTER_LANE_U, length], [-CENTER_LANE_U, length]],
  };
};

/** 区分の塗りと赤い境界線 */
export const buildAreaShapes = (court, zones, showColor) => {
  const polygons = areaPolygons(court);
  return zones.map((z) => {
    const fill = z.attempts > 0 ? rateColor(z.fg_pct) : NO_ATTEMPT_COLOR;
    return {
      type: 'path',
      path: toPath(polygons[z.zone]),
      fillcolor: showColor ? fill : 'rgba(0,0,0,0)',
      line: AREA_LINE,
      layer: 'below',
    };
  });
};

/** 名前 → 数値を表示する位置 */
const areaPositions = (court) => {
  const halfW = court.court_width_m / 2;
  const keyHalf = court.key_width_m / 2;
  const cornerU = halfW - court.three_point_corner_m;
  const { boxes } = shotBand(court);
  const bandV = -0.55;
  const middle = (box) => (box.from + box.to) / 2;
  return {
    layup_left: { u: middle(boxes.left), v: bandV },
    dunk: { u: middle(boxes.dunk), v: bandV },
    layup_right: { u: middle(boxes.right), v: bandV },
    J: { u: (cornerU + halfW) / 2, v: 1.0 },
    K: { u: (keyHalf + cornerU) / 2, v: 1.0 },
    F: { u: -(keyHalf + cornerU) / 2, v: 1.0 },
    E: { u: -(cornerU + halfW) / 2, v: 1.0 },
    G: { u: 0, v: 3.9 },
    I: { u: 3.9, v: 5.2 },
    D: { u: 0, v: 7.0 },
    C: { u: -3.9, v: 5.2 },
    H: { u: 4.6, v: 11 },
    B: { u: 0, v: 11 },
    A: { u: -4.6, v: 11 },
  };
};

const LAYUP_NAMES = { layup_left: '', dunk: '', layup_right: '' };
// コーナーは幅が狭いので、名前を短くして文字も小さくする
const NARROW_ZONES = ['J', 'E'];

/** 各区分の名前と成功率 */
export const buildAreaAnnotations = (court, zones) => {
  const positions = areaPositions(court);
  return zones.map((z) => {
    const percent = z.attempts > 0 ? (z.fg_pct * 100).toFixed(1) : '0.0';
    const isNarrow = NARROW_ZONES.includes(z.zone);
    let name = `<b>area ${z.zone}</b><br>`;
    if (z.zone in LAYUP_NAMES) name = '';
    else if (isNarrow) name = `<b>${z.zone}</b><br>`;
    return {
      x: positions[z.zone].u,
      y: positions[z.zone].v,
      text: `${name}${percent}%<br>(${z.made}/${z.attempts})`,
      showarrow: false,
      font: { size: isNarrow ? 9 : 11, color: '#ffffff' },
      bgcolor: 'rgba(40,40,40,0.82)',
      borderpad: isNarrow ? 1 : 3,
    };
  });
};

// ---------- ヒートマップ ----------

// 0% から 100% まで 10% ごとの色
export const HEAT_COLORS = [
  '#2b00ff', '#3a3aff', '#55ddff', '#55ffdd', '#55ff55', '#55ff00',
  '#66ff00', '#e6ff00', '#f7e600', '#e8440f', '#e60000',
];

const HEAT_EMPTY_COLOR = '#2b00ff';
const HEAT_EMPTY_SIZE = 4;
const FREQUENCY_ONE_SIZE = 38; // 1 試合あたり 1.0 回の円の直径（px）

/** 1 試合あたりの試投数 → 円の直径（面積が試投数に比例する） */
export const frequencySize = (frequency) => Math.max(HEAT_EMPTY_SIZE, FREQUENCY_ONE_SIZE * Math.sqrt(frequency));

const cellCenter = (heatmap, column, row) => ({
  u: (column + 0.5 - heatmap.columns / 2) * heatmap.cell_m,
  v: (row + 0.5) * heatmap.cell_m,
});

/** すべてのマスの点と、シュートがあったマスの円 */
export const buildHeatmapTraces = (heatmap) => {
  const dots = Array.from({ length: heatmap.columns * heatmap.rows }, (_, i) =>
    cellCenter(heatmap, i % heatmap.columns, Math.floor(i / heatmap.columns))
  );
  const filled = [...heatmap.cells].sort((a, b) => b.attempts - a.attempts);
  const centers = filled.map((c) => cellCenter(heatmap, c.column, c.row));
  return [
    {
      type: 'scatter',
      mode: 'markers',
      x: dots.map((p) => p.u),
      y: dots.map((p) => p.v),
      marker: { size: HEAT_EMPTY_SIZE, color: HEAT_EMPTY_COLOR },
      hoverinfo: 'skip',
      showlegend: false,
    },
    {
      type: 'scatter',
      mode: 'markers',
      x: centers.map((p) => p.u),
      y: centers.map((p) => p.v),
      marker: {
        size: filled.map((c) => frequencySize(c.attempts / heatmap.games)),
        color: filled.map((c) => HEAT_COLORS[Math.round(c.fg_pct * 10)]),
        opacity: 1,
      },
      text: filled.map(
        (c) => `成功率 ${(c.fg_pct * 100).toFixed(1)}%（${c.made}/${c.attempts}）<br>1試合あたり ${(c.attempts / heatmap.games).toFixed(1)} 回`
      ),
      hovertemplate: '%{text}<extra></extra>',
      showlegend: false,
    },
  ];
};

/** 黒い背景に合わせて、コートの線を白くする */
export const toWhiteLines = (shapes) =>
  shapes.map((shape) => ({ ...shape, line: { ...shape.line, color: '#ffffff', width: 2 } }));
