/**
 * 画面が使うデータ処理。サーバーのプログラムは使わず、すべてブラウザの中で行う。
 *
 * 利用者が自分の PC から選んだファイルを読み、backend/core の集計処理にかける。
 * 試合データはサーバーに置かず、送りもしない。画面を閉じると消える。
 * 利用者の制限はサーバーの Basic 認証で行う（DEPLOY.md）。
 */
import { parseFilterRequest, parseGetEventsRequest } from '../../../backend/api/validation.js';
import { buildBoxScore, summarizeEvents } from '../../../backend/core/aggregations.js';
import { buildContribution, buildDetailedAnalysis, buildGameFlow, buildShotChart } from '../../../backend/core/analysis.js';
import { filterEvents } from '../../../backend/core/filters.js';
import {
  DataFormatError,
  SUPPORTED_EXTENSIONS,
  extensionOf,
  isGameListFile,
  isNonPlayByPlayFile,
  parseGameList,
  preprocess,
  readTableFromBytes,
} from '../../../backend/core/play_by_play.js';
import { uniqueSorted } from '../../../backend/core/utils.js';

// 読み込んだイベント。ブラウザの画面ごとに持つので、他の利用者には影響しない
let loadedEvents = null;
// 試合の一覧（game_list.xlsx。一緒に選んだときだけ）。試合 ID → 対戦日・大会名・チーム
let gameInfo = new Map();

const getLoadedEvents = () => {
  if (loadedEvents === null) throw new Error('データが読み込まれていません');
  return loadedEvents;
};

/** 試合の一覧にある情報。一覧にない試合は undefined。 */
export const getGameInfo = (gameId) => gameInfo.get(gameId);

/** 同じ試合が複数のファイルに入っていると二重に集計されるため、警告を作る。 */
const duplicateGameWarnings = (entries) => {
  const filesByGame = new Map();
  for (const f of entries) {
    for (const gameId of f.game_ids) {
      filesByGame.set(gameId, [...(filesByGame.get(gameId) ?? []), f.file_name]);
    }
  }
  return [...filesByGame]
    .filter(([, names]) => names.length > 1)
    .map(([gameId, names]) => `試合ID ${gameId} が複数のファイルに含まれています: ${names.join(', ')}`);
};

/** 1 ファイルを表として読む。読めなければ、ファイル名つきのエラーにする */
const readTable = async (name, bytes) => {
  if (!SUPPORTED_EXTENSIONS.includes(extensionOf(name))) {
    throw new Error(`${name}: 対応していない形式です（${SUPPORTED_EXTENSIONS.join(' / ')} のみ）`);
  }
  try {
    return await readTableFromBytes(name, bytes);
  } catch (e) {
    if (e instanceof DataFormatError) throw new Error(`${name}: ${e.message}`);
    throw new Error(`${name}: ファイルを読み取れませんでした`);
  }
};

/**
 * 利用者の PC から受け取ったファイル（[{ name, bytes }]）を読み込み、集計に使う。
 * game_list.xlsx があれば、対戦日・大会名・チームの並びに使う。ボックススコアのファイルは読み飛ばす
 * （フォルダの中身をまとめて選んでも読めるように）。
 */
export const loadLocalFiles = async (files) => {
  const entries = [];
  const allEvents = [];
  let games = [];
  const skipped = [];
  for (const { name, bytes } of files) {
    if (isGameListFile(name)) {
      games = parseGameList(await readTable(name, bytes), name);
      continue;
    }
    if (isNonPlayByPlayFile(name)) {
      skipped.push(name);
      continue;
    }
    const table = await readTable(name, bytes);
    const { events, warnings } = preprocess(table, name);
    allEvents.push(...events);
    entries.push({
      file_name: name,
      file_format: table.fileFormat,
      encoding: table.encoding,
      row_count: events.length,
      game_ids: uniqueSorted(events, 'game_id'),
      warnings,
    });
  }
  if (allEvents.length === 0) throw new Error('読み込める行がありません（試合ごとのプレーバイプレーの CSV / Excel を選んでください）');
  loadedEvents = allEvents;
  gameInfo = new Map(games.map((g) => [g.game_id, g]));

  return {
    files: entries.map(({ warnings, ...summary }) => summary),
    warnings: [
      ...(skipped.length ? [`プレーバイプレーではないため読み飛ばしました: ${skipped.join(', ')}`] : []),
      ...entries.flatMap((f) => f.warnings),
      ...duplicateGameWarnings(entries),
    ],
    ...summarizeEvents(allEvents),
  };
};

export const getEvents = async (req) => {
  const { filter, offset, limit } = parseGetEventsRequest(req);
  const events = filterEvents(getLoadedEvents(), filter);
  return { total: events.length, offset, limit, events: events.slice(offset, offset + limit) };
};

export const getShotChart = async (req) => {
  const { filter } = parseFilterRequest(req);
  return buildShotChart(filterEvents(getLoadedEvents(), { ...filter, shots_only: true }));
};

export const getBoxScore = async (req) => {
  const { filter } = parseFilterRequest(req);
  return buildBoxScore(getLoadedEvents(), filter);
};

export const getContribution = async (req) => {
  const { filter } = parseFilterRequest(req);
  return buildContribution(getLoadedEvents(), filter);
};

/** チームの並び。試合の一覧の Team A を先にする。 */
const orderTeams = (gameId, teams) => {
  const teamA = getGameInfo(gameId)?.team_a;
  return [...teams].sort((a, b) => Number(b.team === teamA) - Number(a.team === teamA));
};

/** トップ画面の試合の概要。得点はプレーバイプレーから計算する。 */
export const getGameOverview = async ({ game_id: gameId }) => {
  const { quarters, teams } = buildBoxScore(getLoadedEvents(), { game_id: gameId });
  const info = getGameInfo(gameId);
  return {
    date: info?.date ?? null,
    tournament: info?.name ?? '',
    quarters,
    teams: orderTeams(gameId, teams).map((t) => ({
      team: t.team,
      points: t.line_score.map((l) => l.points),
      total: t.totals.pts,
    })),
  };
};

/** 詳細分析（1 試合）。 */
export const getDetailedAnalysis = async ({ game_id: gameId }) => {
  const { teams } = buildDetailedAnalysis(getLoadedEvents(), gameId);
  return { teams: orderTeams(gameId, teams) };
};

/** ゲームフローチャート（1 試合）。 */
export const getGameFlow = async ({ game_id: gameId }) => {
  const { quarters, teams } = buildGameFlow(getLoadedEvents(), gameId);
  return { quarters, teams: orderTeams(gameId, teams) };
};

export const extractErrorMessage = (err) => (err instanceof Error ? err.message : String(err));
