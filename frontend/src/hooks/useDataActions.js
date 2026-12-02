import { useCallback } from 'react';
import { useAppContext } from '../context/AppContext';
import { loadLocalFiles } from '../services/api';
import { useApiAction } from './useApiAction';

const MAX_LOCAL_FILE_BYTES = 20 * 1024 * 1024;

/** PC で選んだファイル（File の配列）の中身を読む。サーバーには送らない */
const readLocalFiles = async (files) =>
  Promise.all(
    files.map(async (file) => {
      if (file.size > MAX_LOCAL_FILE_BYTES) {
        throw new Error(`${file.name}: ファイルが大きすぎます（上限 ${MAX_LOCAL_FILE_BYTES / 1024 / 1024} MB）`);
      }
      return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
    })
  );

/** 読み込み結果を表示に反映し、絞り込み条件と各画面の表示をリセットする */
const useApplyLoadResult = () => {
  const { setLoadSummary, setEventFilter, setEventsOffset, setEventsPage, setShotChart, setBoxScore, setContribution } =
    useAppContext();

  return useCallback(
    (res) => {
      setEventsPage(null);
      setShotChart(null);
      setBoxScore(null);
      setContribution(null);
      setEventFilter({});
      setEventsOffset(0);
      setLoadSummary(res);
    },
    [setLoadSummary, setEventFilter, setEventsOffset, setEventsPage, setShotChart, setBoxScore, setContribution]
  );
};

const loadedTitle = (r) => `${r.total_rows} 行を読み込みました`;

/** PC で選んだファイル（File の配列）を読み込む */
export const useLoadLocalFiles = () => {
  const runApi = useApiAction();
  const applyLoadResult = useApplyLoadResult();

  return useCallback(async (selected) => {
    if (selected.length === 0) return;
    const res = await runApi(async () => loadLocalFiles(await readLocalFiles(selected)), {
      errorTitle: 'データの読み込みに失敗しました',
      successTitle: loadedTitle,
    });
    if (res) applyLoadResult(res);
  }, [runApi, applyLoadResult]);
};
