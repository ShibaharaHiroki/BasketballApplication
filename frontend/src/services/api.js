/**
 * 画面が使うデータ処理。サーバーのプログラムは使わず、すべてブラウザの中で行う。
 *
 * 公開フォルダの data/ にある JSON（npm run data:build で作る）か、利用者が Google ドライブから選んだファイルを読み、
 * backend/core の集計処理にかける。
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
  preprocess,
  readTableFromBytes,
} from '../../../backend/core/play_by_play.js';
import { uniqueSorted } from '../../../backend/core/utils.js';

// 読み込んだイベント。ブラウザの画面ごとに持つので、他の利用者には影響しない
let loadedEvents = null;
// data/index.json の内容（ファイル名 → 一覧の項目）
let fileEntries = new Map();
// data/index.json の試合の一覧（試合 ID → 対戦日・大会名・チーム）
let gameInfo = new Map();

const fetchJson = async (path) => {
  const res = await fetch(`data/${path}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`data/${path} を読み込めませんでした（${res.status}）`);
  try {
    return await res.json();
  } catch {
    throw new Error(`data/${path} が見つからないか、形式が正しくありません`);
  }
};

const getLoadedEvents = () => {
  if (loadedEvents === null) throw new Error('データが読み込まれていません');
  return loadedEvents;
};

export const listFiles = async () => {
  const { files, games } = await fetchJson('index.json');
  fileEntries = new Map(files.map((f) => [f.file_name, f]));
  gameInfo = new Map(games.map((g) => [g.game_id, g]));
  return { files };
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

export const loadData = async ({ file_names: fileNames }) => {
  const entries = fileNames.map((name) => {
    const entry = fileEntries.get(name);
    if (!entry) throw new Error(`一覧にないファイルです: ${name}`);
    return entry;
  });
  const eventsByFile = await Promise.all(entries.map((f) => fetchJson(f.data_file)));
  const events = eventsByFile.flat();
  loadedEvents = events;

  return {
    files: entries.map(({ file_name, file_format, encoding, row_count, game_ids }) => ({
      file_name,
      file_format,
      encoding,
      row_count,
      game_ids,
    })),
    warnings: [...entries.flatMap((f) => f.warnings), ...duplicateGameWarnings(entries)],
    ...summarizeEvents(events),
  };
};

/**
 * 利用者の手元から受け取ったファイル（[{ name, bytes }]。Google ドライブから）を読み込む。
 * 公開されている試合データの代わりに、これを集計に使う。ファイルはサーバーに送らない。
 */
export const loadLocalFiles = async (files) => {
  const entries = [];
  const allEvents = [];
  for (const { name, bytes } of files) {
    if (!SUPPORTED_EXTENSIONS.includes(extensionOf(name))) {
      throw new Error(`${name}: 対応していない形式です（${SUPPORTED_EXTENSIONS.join(' / ')} のみ）`);
    }
    let table;
    try {
      table = await readTableFromBytes(name, bytes);
    } catch (e) {
      if (e instanceof DataFormatError) throw new Error(`${name}: ${e.message}`);
      throw new Error(`${name}: ファイルを読み取れませんでした`);
    }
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
  if (allEvents.length === 0) throw new Error('読み込める行がありません');
  loadedEvents = allEvents;

  return {
    files: entries.map(({ warnings, ...summary }) => summary),
    warnings: [...entries.flatMap((f) => f.warnings), ...duplicateGameWarnings(entries)],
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
