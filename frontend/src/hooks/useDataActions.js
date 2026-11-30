import { useCallback } from 'react';
import { useAppContext } from '../context/AppContext';
import { listFiles, loadData, loadLocalFiles } from '../services/api';
import { chooseFilesFromDrive } from '../services/googleDrive';
import { useApiAction } from './useApiAction';

/** 公開されている試合データの一覧を取得する */
export const useReloadDataFiles = () => {
  const { setDataFiles, setSelectedFileNames } = useAppContext();
  const runApi = useApiAction();

  return useCallback(async () => {
    const res = await runApi(listFiles, { errorTitle: '試合データの一覧を取得できません' });
    if (!res) return;
    setDataFiles(res.files);
    setSelectedFileNames(res.files.map((f) => f.file_name));
  }, [runApi, setDataFiles, setSelectedFileNames]);
};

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

/** 選択中のファイルを読み込む */
export const useLoadSelectedFiles = () => {
  const { selectedFileNames } = useAppContext();
  const runApi = useApiAction();
  const applyLoadResult = useApplyLoadResult();

  return useCallback(async () => {
    const res = await runApi(() => loadData({ file_names: selectedFileNames }), {
      errorTitle: 'データの読み込みに失敗しました',
      successTitle: loadedTitle,
    });
    if (res) applyLoadResult(res);
  }, [runApi, selectedFileNames, applyLoadResult]);
};

/** Google ドライブでファイルを選んで読み込む。ボタンのクリックから直接呼ぶ */
export const useLoadFromDrive = () => {
  const runApi = useApiAction();
  const applyLoadResult = useApplyLoadResult();

  return useCallback(async () => {
    const files = await runApi(chooseFilesFromDrive, { errorTitle: 'Google ドライブから受け取れませんでした' });
    if (!files || files.length === 0) return;
    const res = await runApi(() => loadLocalFiles(files), {
      errorTitle: 'データの読み込みに失敗しました',
      successTitle: loadedTitle,
    });
    if (res) applyLoadResult(res);
  }, [runApi, applyLoadResult]);
};
