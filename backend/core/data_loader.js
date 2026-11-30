/**
 * 入力フォルダの読み込み。
 *
 * 入力フォルダ（DATA_DIR）にあるプレーバイプレーの CSV / Excel を読み込み、
 * 列名を英語の snake_case にそろえた 1 つのイベント配列にまとめる。
 * 中身の解釈（列名の対応・シュートの判定など）は play_by_play.js で行い、ここではフォルダの読み書きだけを行う。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SUPPORTED_EXTENSIONS, normalizeText, preprocess, readTableFromBytes, renameColumns } from './play_by_play.js';
import { compareAsc, localIsoSeconds, uniqueSorted } from './utils.js';

export { DataFormatError, classifyShot, normalizeText, preprocess, renameColumns } from './play_by_play.js';

const BACKEND_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEFAULT_DATA_DIR = 'data/input';

// 同じフォルダに出力される、プレーバイプレーではないファイル
const NON_PLAY_BY_PLAY_FILE = /_box_score\.csv$|^game_list\.xlsx$/i;

// 試合の一覧。画面で使う列だけを読む（試合映像の URL などは読まない）
const GAME_LIST_FILE = 'game_list.xlsx';
const GAME_LIST_COLUMNS = {
  'Game ID': 'game_id',
  Date: 'date',
  Name: 'name',
  'Team A': 'team_a',
  'Team B': 'team_b',
};

/** 入力フォルダに読み込めるファイルがない、または指定のファイルがない。 */
export class FileNotFoundError extends Error {}

// ---------- 入力フォルダ ----------

export function getDataDir() {
  return path.resolve(BACKEND_DIR, process.env.DATA_DIR || DEFAULT_DATA_DIR);
}

/** 入力フォルダ内の対応ファイル一覧（Excel の一時ファイル ~$ は除く）。 */
export function listDataFiles() {
  const dataDir = getDataDir();
  if (!fs.existsSync(dataDir) || !fs.statSync(dataDir).isDirectory()) return [];

  const files = [];
  for (const name of fs.readdirSync(dataDir).sort(compareAsc)) {
    const stat = fs.statSync(path.join(dataDir, name));
    if (name.startsWith('~$') || !stat.isFile() || NON_PLAY_BY_PLAY_FILE.test(name)) continue;
    if (!SUPPORTED_EXTENSIONS.includes(path.extname(name).toLowerCase())) continue;
    files.push({ file_name: name, size_bytes: stat.size, modified_at: localIsoSeconds(stat.mtime) });
  }
  return files;
}

/** CSV / Excel をすべて文字列として読む。{ header, rows, fileFormat, encoding } を返す。 */
export async function readTable(filePath) {
  return readTableFromBytes(filePath, fs.readFileSync(filePath));
}

/** 試合の一覧（ファイルがなければ空）。試合 ID のない行は、対応するプレーバイプレーがないので除く。 */
export async function readGameList() {
  const filePath = path.join(getDataDir(), GAME_LIST_FILE);
  if (!fs.existsSync(filePath)) return [];

  const rows = renameColumns(await readTable(filePath), GAME_LIST_COLUMNS, GAME_LIST_FILE);
  return rows
    .map((raw) => Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, normalizeText(value)])))
    .filter((row) => row.game_id !== '')
    .map((row) => {
      const date = new Date(row.date);
      return { ...row, date: Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10) };
    });
}

/** 指定したファイル（null ならフォルダ内すべて）を読み込んで結合する。{ events, loaded } を返す。 */
export async function loadFiles(fileNames = null) {
  const dataDir = getDataDir();
  const available = listDataFiles().map((f) => f.file_name);

  let targets = available;
  if (fileNames !== null) {
    const unknown = fileNames.filter((name) => !available.includes(name));
    if (unknown.length > 0) {
      throw new FileNotFoundError(`入力フォルダにないファイルです: ${unknown.join(', ')}`);
    }
    targets = fileNames;
  }
  if (targets.length === 0) {
    throw new FileNotFoundError(`入力フォルダに読み込めるファイルがありません: ${dataDir}`);
  }

  const allEvents = [];
  const loaded = [];
  for (const name of targets) {
    const table = await readTable(path.join(dataDir, name));
    const { events, warnings } = preprocess(table, name);
    allEvents.push(...events);
    loaded.push({
      file_name: name,
      file_format: table.fileFormat,
      encoding: table.encoding,
      row_count: events.length,
      game_ids: uniqueSorted(events, 'game_id'),
      warnings,
    });
  }

  // 同じ試合が複数ファイルに入っていると二重に集計されるため警告する
  const filesByGame = new Map();
  for (const f of loaded) {
    for (const gameId of f.game_ids) {
      filesByGame.set(gameId, [...(filesByGame.get(gameId) ?? []), f.file_name]);
    }
  }
  for (const [gameId, names] of filesByGame) {
    if (names.length > 1) {
      loaded.at(-1).warnings.push(`試合ID ${gameId} が複数のファイルに含まれています: ${names.join(', ')}`);
    }
  }

  return { events: allEvents, loaded };
}
