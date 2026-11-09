/** 分析アルゴリズム。 */
import {
  buildBoxScore,
  gameClockSec,
  playerKey,
  quarterLengthSec,
  quarterStartSec,
  SUB_IN_ACTION,
  SUB_OUT_ACTION,
} from './aggregations.js';
import {
  AREA_ZONE_NAMES,
  areaZone,
  courtGeometry,
  courtPosition,
  isPaintShot,
  RADIAL_ZONE_NAMES,
  radialZone,
  shotDistanceM,
} from './court.js';
import { filterEvents } from './filters.js';
import { ratio, uniqueSorted } from './utils.js';

const zoneLine = (zone, shots) => {
  const made = shots.filter((shot) => shot.is_made).length;
  return { zone, made, attempts: shots.length, fg_pct: ratio(made, shots.length) };
};

/** A〜K と、レイアップ左右・ダンクの成功数と試投数。ダンクは今のデータに記録がないので 0 本になる。 */
function areaZoneStats(located, layups) {
  return [
    ...AREA_ZONE_NAMES.map((zone) => zoneLine(zone, located.filter((shot) => areaZone(shot) === zone))),
    zoneLine('layup_left', layups.filter((shot) => shot.action.startsWith('左'))),
    zoneLine('dunk', []),
    zoneLine('layup_right', layups.filter((shot) => shot.action.startsWith('右'))),
  ];
}

const HEATMAP_CELL_M = 0.75;
const HEATMAP_COLUMNS = 20; // コートの幅 15m
const HEATMAP_ROWS = 19; // エンドラインからセンターラインの先まで（14m）

/** 0.75m 四方のマスごとの試投数と成功率。コートの外の点は、いちばん近いマスに入れる。 */
function heatmapStats(located) {
  const cellIndex = (value, count) => Math.min(count - 1, Math.max(0, Math.floor(value / HEATMAP_CELL_M)));
  const cells = new Map();
  for (const shot of located) {
    const { u, v } = courtPosition(shot.x, shot.y);
    const column = cellIndex(u + (HEATMAP_COLUMNS * HEATMAP_CELL_M) / 2, HEATMAP_COLUMNS);
    const row = cellIndex(v, HEATMAP_ROWS);
    const key = `${column},${row}`;
    if (!cells.has(key)) cells.set(key, { column, row, shots: [] });
    cells.get(key).shots.push(shot);
  }
  return {
    cell_m: HEATMAP_CELL_M,
    columns: HEATMAP_COLUMNS,
    rows: HEATMAP_ROWS,
    games: Math.max(1, uniqueSorted(located, 'game_id').length),
    cells: [...cells.values()].map(({ column, row, shots }) => {
      const made = shots.filter((shot) => shot.is_made).length;
      return { column, row, made, attempts: shots.length, fg_pct: ratio(made, shots.length) };
    }),
  };
}

/** 放射状エリアごとの成功数と試投数。シュートがないエリアも返す。 */
function radialZoneStats(located) {
  return RADIAL_ZONE_NAMES.map((zone) => {
    const shots = located.filter((shot) => radialZone(shot) === zone);
    const made = shots.filter((shot) => shot.is_made).length;
    return { zone, made, attempts: shots.length, fg_pct: ratio(made, shots.length) };
  });
}

/**
 * シュートのイベント（is_shot の行）から、シュートチャートの点とエリア別集計を作る。
 *
 * 点にするのは座標のあるフィールドゴール（2P / 3P）。座標がないレイアップは、左右が分かるので layups として返す。
 * それ以外の座標がないシュートの本数は、summary.unlocated_attempts として返す（チャート上部の注記に使う）。
 */
export function buildShotChart(shots) {
  const fieldGoals = shots.filter((e) => e.shot_points === 2 || e.shot_points === 3);
  const located = fieldGoals.filter((e) => e.x !== null && e.y !== null);
  const unlocated = fieldGoals.filter((e) => e.x === null || e.y === null);
  const layups = unlocated.filter((e) => /^(左|右)レイアップ/.test(e.action));

  return {
    court: courtGeometry(),
    shots: located.map((e) => ({
      game_id: e.game_id,
      team: e.team,
      jersey_number: e.jersey_number,
      action: e.action,
      quarter: e.quarter,
      time_sec: e.time_sec,
      is_made: e.is_made,
      area: e.area,
      x: e.x,
      y: e.y,
      distance_m: Math.round(shotDistanceM(e.x, e.y) * 100) / 100,
    })),
    layups: layups.map((e) => ({
      side: e.action.startsWith('左') ? 'left' : 'right',
      team: e.team,
      jersey_number: e.jersey_number,
      action: e.action,
      quarter: e.quarter,
      time_sec: e.time_sec,
      is_made: e.is_made,
    })),
    radial_zones: radialZoneStats(located),
    area_zones: areaZoneStats(located, layups),
    heatmap: heatmapStats(located),
    summary: {
      located_attempts: located.length,
      layup_attempts: layups.length,
      unlocated_attempts: unlocated.length - layups.length,
    },
  };
}

// ---------- 貢献度 ----------

const MINUTES_BASE = 40; // 「/40MIN」の基準（40 分）

/** プレータイム（分）。0〜14 秒は切り捨て、15〜44 秒は 0.5 分、45〜59 秒は繰り上げる。 */
export function playMinutes(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (rest < 15) return minutes;
  return rest < 45 ? minutes + 0.5 : minutes + 1;
}

/** 割り算。分母が 0 以下のときは、参考の表に合わせて 0 にする。 */
function div(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : 0;
}

/** 選手ごとの期待値を計算するための、シュートの成功数と試投数。 */
function expectedValueLine(shots) {
  const value = (points, target) => {
    const attempts = shots.filter(target);
    return div(points * attempts.filter((s) => s.is_made).length, attempts.length);
  };
  return {
    ev_ft: value(1, (s) => s.shot_points === 1),
    ev_2p_paint: value(2, (s) => s.shot_points === 2 && isPaintShot(s)),
    ev_2p_mid: value(2, (s) => s.shot_points === 2 && !isPaintShot(s)),
    ev_3p: value(3, (s) => s.shot_points === 3),
  };
}

/**
 * RPM（コートにいる間の得失点差）。キーは playerKey。
 *
 * 同じ秒に交代と得点があると時刻では前後が決まらないので、記録の行の順に、交代と得点を処理する。
 * 最初の交代が「戻」の選手、または交代せずに記録がある選手は、試合の最初からコートにいるとみなす。
 */
function plusMinusByPlayer(allEvents, { game_id: gameId = null, quarter = null }) {
  const result = new Map();
  const gamesEvents = filterEvents(allEvents, { game_id: gameId });

  for (const game of uniqueSorted(gamesEvents, 'game_id')) {
    const gameEvents = gamesEvents.filter((e) => e.game_id === game);

    // 選手ごとの最初の交代で、試合開始時にコートにいるかを決める
    const onCourt = new Map();
    for (const { team, jersey_number: jersey, action } of gameEvents) {
      if (jersey === null) continue;
      const key = playerKey(team, jersey);
      const isSub = action === SUB_IN_ACTION || action === SUB_OUT_ACTION;
      if (!onCourt.has(key)) onCourt.set(key, { team, isOn: true, hasSub: false });
      const player = onCourt.get(key);
      if (isSub && !player.hasSub) {
        player.hasSub = true;
        player.isOn = action === SUB_OUT_ACTION;
      }
    }

    for (const event of gameEvents) {
      const player = event.jersey_number === null ? null : onCourt.get(playerKey(event.team, event.jersey_number));
      if (player && event.action === SUB_IN_ACTION) player.isOn = true;
      if (player && event.action === SUB_OUT_ACTION) player.isOn = false;
      if (!event.is_shot || !event.is_made || (quarter !== null && event.quarter !== quarter)) continue;

      for (const [key, { team, isOn }] of onCourt) {
        if (!isOn) continue;
        const delta = team === event.team ? event.shot_points : -event.shot_points;
        result.set(key, (result.get(key) ?? 0) + delta);
      }
    }
  }
  return result;
}

/** ボックススコアの 1 行分から、貢献度の指標を計算する。式は画面の用語説明と同じ。 */
function contributionLine(p, { shots, games, plusMinus }) {
  const { fga, fgm, fta, ftm, tov, ast, pts } = p;
  const minutes = playMinutes(p.seconds_played);
  const per40 = (value) => div(value * MINUTES_BASE, minutes);
  const shotAttempts = fga + 0.44 * fta;
  return {
    jersey_number: p.jersey_number,
    eff: div(pts + p.reb + ast + p.stl + p.blk - (fga - fgm) - (fta - ftm) - tov, games),
    rpm: plusMinus,
    ...expectedValueLine(shots),
    ast_to: div(ast, tov),
    ast_pct: div(ast * 100, shotAttempts + ast + tov),
    tov_per40: per40(tov),
    tov_pct: div(tov * 100, shotAttempts + ast + tov),
    ft_set: div(fga, fta * 0.44),
    fg3a_rate: div(p.fg3a, fga),
    ts_pct: div(pts * 100, 2 * shotAttempts),
    usg_rate: div((shotAttempts + ast * 0.33 + tov) * MINUTES_BASE, minutes),
    fga_per40: per40(fga),
    pts_per40: per40(pts),
    fg_pct: div(fgm * 100, fga),
    efg_pct: div((fgm + 0.5 * p.fg3m) * 100, fga),
    reb_per40: per40(p.reb),
    // Game Score（Hollinger）
    game_score:
      pts + 0.4 * fgm - 0.7 * fga - 0.4 * (fta - ftm) + 0.7 * p.oreb + 0.3 * p.dreb + p.stl + 0.7 * ast + 0.7 * p.blk -
      0.4 * p.pf - tov,
  };
}

/** 攻撃回数（POSSESSION）。 */
const possessions = ({ fga, fta, tov }) => fga + 0.44 * fta + tov;

/** チーム全体の指標。 */
function teamMetrics({ fga, fgm, fta, ftm, tov, ast, pts }) {
  return {
    ppp: div(pts, Math.round(possessions({ fga, fta, tov }))), // 参考の表と同じく、整数にした攻撃回数で割る
    to_rate: div(tov * 100, possessions({ fga, fta, tov })),
    ftr: div(fta * 100, fga),
    ftm_pts: div(ftm * 100, pts),
    ast_rate: div(ast * 100, fgm),
  };
}

/**
 * チームごとの貢献度と期待値（shots_only は無視）。
 *
 * 選手は背番号の順。背番号不明（?番）の記録は、参考の表の Team/Coaches と同じく最後の行（jersey_number: null）にする。
 */
export function buildContribution(allEvents, { jersey_number: jerseyNumber = null, ...filter } = {}) {
  const box = buildBoxScore(allEvents, filter);
  const filtered = filterEvents(allEvents, { ...filter, shots_only: false });
  const plusMinus = plusMinusByPlayer(allEvents, filter);

  return {
    teams: box.teams.map((t) => {
      const teamEvents = filtered.filter((e) => e.team === t.team);
      const players = t.players
        .filter((p) => jerseyNumber === null || p.jersey_number === jerseyNumber)
        .sort((a, b) => {
          if (a.jersey_number === null || b.jersey_number === null) return a.jersey_number === null ? 1 : -1;
          return Number(a.jersey_number) - Number(b.jersey_number);
        })
        .map((p) => {
          const own = teamEvents.filter((e) => e.jersey_number === p.jersey_number);
          return contributionLine(p, {
            shots: own.filter((e) => e.is_shot),
            games: Math.max(1, uniqueSorted(own, 'game_id').length),
            plusMinus: p.jersey_number === null ? 0 : (plusMinus.get(playerKey(t.team, p.jersey_number)) ?? 0),
          });
        });
      return { team: t.team, metrics: teamMetrics(t.totals), players };
    }),
  };
}

// ---------- 詳細分析 ----------

const TURNOVER_ACTION = 'ターンオーバー';
const OFFENSIVE_FOUL_ACTION = 'オフェンスファウル(OF)';
const STEAL_ACTION = 'スティール';
const TURNOVER_POINT = /^ターンオーバーからの得点\((\d)P\)$/;
const OFFENSIVE_REBOUND_POINT = /^オフェンスリバウンドからの得点\((\d)P\)$/;

/** 得点の記録行の合計点。 */
function markerPoints(events, pattern) {
  return events.reduce((sum, { action }) => {
    const match = pattern.exec(action);
    return match ? sum + Number(match[1]) : sum;
  }, 0);
}

const madeAttempts = (shots) => ({ made: shots.filter((s) => s.is_made).length, attempts: shots.length });

/**
 * 1 試合のチーム統計と、選手ごとの種別の集計。
 *
 * 種別の細かい内訳は元データに記録がないので、ここでは計算しない。
 * ターンオーバーの「その他」は、オフェンスファウルに伴うものを除く（参考の表と一致するように判定した）。
 * 得点の記録行のチームは、ターンオーバーからの得点ではミスをした側（失点）、リバウンドからの得点では得点した側。
 */
export function buildDetailedAnalysis(allEvents, gameId) {
  const events = filterEvents(allEvents, { game_id: gameId });
  const { teams } = buildBoxScore(events, {});

  const totalsOf = (team) => teams.find((t) => t.team === team)?.totals;
  return {
    teams: teams.map((t) => {
      const { totals } = t;
      const opponent = totalsOf(teams.find((other) => other.team !== t.team)?.team);
      const teamEvents = events.filter((e) => e.team === t.team);
      const twoPoints = teamEvents.filter((e) => e.shot_points === 2);

      const isOffensiveFoulTurnover = (e) =>
        teamEvents.some(
          (foul) =>
            foul.action === OFFENSIVE_FOUL_ACTION &&
            foul.jersey_number === e.jersey_number &&
            foul.quarter === e.quarter &&
            foul.time_sec === e.time_sec,
        );

      const players = [...t.players]
        .sort((a, b) => {
          if (a.jersey_number === null || b.jersey_number === null) return a.jersey_number === null ? 1 : -1;
          return Number(a.jersey_number) - Number(b.jersey_number);
        })
        .map(({ jersey_number: jersey }) => {
          const own = teamEvents.filter((e) => e.jersey_number === jersey);
          return {
            jersey_number: jersey,
            steal_other: own.filter((e) => e.action === STEAL_ACTION).length,
            turnover_other: own.filter((e) => e.action === TURNOVER_ACTION && !isOffensiveFoulTurnover(e)).length,
          };
        });

      return {
        team: t.team,
        stats: {
          ...totals,
          ...teamMetrics(totals),
          possessions: possessions(totals),
          pace: possessions(totals) - totals.oreb,
          opp_oreb: opponent?.oreb ?? 0,
          opp_dreb: opponent?.dreb ?? 0,
          opp_reb: opponent?.reb ?? 0,
          oreb_pts: markerPoints(teamEvents, OFFENSIVE_REBOUND_POINT),
          tov_pts: markerPoints(teamEvents, TURNOVER_POINT),
          efg_pct: div((totals.fgm + 0.5 * totals.fg3m) * 100, totals.fga),
          two_mid: madeAttempts(twoPoints.filter((s) => !isPaintShot(s))),
          two_paint: madeAttempts(twoPoints.filter(isPaintShot)),
          layup_pts: twoPoints.filter((s) => s.is_made && s.action.includes('レイアップ')).length * 2,
        },
        players,
      };
    }),
  };
}

// ---------- ゲームフローチャート ----------

const FLOW_INTERVAL_SEC = 120;
const TIMEOUT_ACTION = 'タイムアウト';
const REBOUND_ACTION = /リバウンド$/;

/**
 * 1 試合の得点経過と、チームごとの集計。
 *
 * 得点は 2 分ごとの累計。タイムアウトは、その後で最初の 2 分の区切りに置く（参考の図と一致するように判定した）。
 * チームごとの集計は、クォーターを指定するとそのクォーターだけを数える。
 */
export function buildGameFlow(allEvents, gameId) {
  const events = filterEvents(allEvents, { game_id: gameId });
  const quarters = uniqueSorted(events, 'quarter');
  const lastQuarter = quarters.at(-1);
  const end = quarterStartSec(lastQuarter) + quarterLengthSec(lastQuarter);

  const samples = [];
  for (let t = 0; t < end; t += FLOW_INTERVAL_SEC) samples.push(t);
  samples.push(end);

  const scoreAt = (scores, t) => scores.reduce((sum, s) => (s.clock <= t ? sum + s.points : sum), 0);
  const statsOf = (team, quarter) => {
    const filter = { game_id: gameId, quarter };
    const { totals } = buildBoxScore(events, filter).teams.find((t) => t.team === team) ?? {};
    const teamEvents = filterEvents(events, { team, quarter });
    return {
      ...totals,
      team_reb: teamEvents.filter((e) => e.jersey_number === null && REBOUND_ACTION.test(e.action)).length,
      timeouts: teamEvents.filter((e) => e.action === TIMEOUT_ACTION).length,
    };
  };

  const teams = uniqueSorted(events, 'team').map((team) => {
    const teamEvents = events.filter((e) => e.team === team);
    const scores = teamEvents
      .filter((e) => e.is_shot && e.is_made)
      .map((e) => ({ clock: gameClockSec(e), points: e.shot_points }));
    return {
      team,
      series: samples.map((t) => ({ minute: t / 60, points: scoreAt(scores, t) })),
      timeouts: teamEvents
        .filter((e) => e.action === TIMEOUT_ACTION)
        .map((e) => {
          const t = samples.find((sample) => sample >= gameClockSec(e)) ?? end;
          return { minute: t / 60, points: scoreAt(scores, t) };
        }),
      stats: Object.fromEntries([null, ...quarters].map((q) => [q ?? 'all', statsOf(team, q)])),
    };
  });

  return { quarters, teams };
}
