import { useCallback, useMemo, useState } from 'react';
import { Box, Heading, HStack, Select, Table, Tbody, Td, Text, Th, Thead, Tr } from '@chakra-ui/react';
import { useAppContext } from '../../context/AppContext';
import { useAutoFetch } from '../../hooks/useAutoFetch';
import { getGameFlow } from '../../services/api';
import { formatQuarter } from '../../utils/format';
import BaseChart from '../common/BaseChart';
import EmptyState from '../common/EmptyState';

const TEAM_COLORS = ['#2b00ff', '#e60000'];
const GRID_COLOR = '#c9c8c3';
const ALL = 'all';

const percent = (made, attempts) => (attempts > 0 ? ((made * 100) / attempts).toFixed(1) : '0.0');

const STAT_ROWS = [
  { label: 'PTS', value: (s) => s.pts },
  { label: 'ファウル', value: (s) => s.pf },
  { label: '2P', value: (s) => s.fgm - s.fg3m },
  { label: '2P成功率(%)', value: (s) => percent(s.fgm - s.fg3m, s.fga - s.fg3a) },
  { label: '3P', value: (s) => s.fg3m },
  { label: '3P成功率(%)', value: (s) => percent(s.fg3m, s.fg3a) },
  { label: 'フリースロー', value: (s) => s.ftm },
  { label: 'フリースロー成功率(%)', value: (s) => percent(s.ftm, s.fta) },
  { label: 'アシスト', value: (s) => s.ast },
  { label: 'スティール', value: (s) => s.stl },
  { label: 'ブロック', value: (s) => s.blk },
  { label: 'ターンオーバー', value: (s) => s.tov },
  { label: 'オフェンスRD', value: (s) => s.oreb },
  { label: 'ディフェンスRD', value: (s) => s.dreb },
  { label: 'チームRD', value: (s) => s.team_reb },
  { label: 'タイムアウト', value: (s) => s.timeouts },
];

const CHART_CONFIG = { displayModeBar: false };

const StatsTable = ({ teams, quarter }) => {
  const [a, b] = teams;
  const header = { bg: 'gray.300', color: 'gray.700', textAlign: 'center', fontSize: 'sm', textTransform: 'none', letterSpacing: 0 };
  const statsOf = (team) => team?.stats[quarter];
  return (
    <Table size="sm" mb={8}>
      <Thead>
        <Tr>
          <Th {...header} w="38%">
            {a?.team}
          </Th>
          <Th {...header} />
          <Th {...header} w="38%">
            {b?.team}
          </Th>
        </Tr>
      </Thead>
      <Tbody>
        {STAT_ROWS.map(({ label, value }) => (
          <Tr key={label}>
            <Td textAlign="right">{a && value(statsOf(a))}</Td>
            <Td bg="gray.800" color="white" textAlign="center" fontWeight="bold" fontSize="xs">
              {label}
            </Td>
            <Td>{b && value(statsOf(b))}</Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
};

/** 選んだクォーターの範囲（分）。ALL は試合全体 */
const quarterRange = (flow, quarter) => {
  const minutes = flow.teams[0].series.map((p) => p.minute);
  if (quarter === ALL) return [0, minutes.at(-1)];
  const start = quarter <= 4 ? (quarter - 1) * 10 : 40 + (quarter - 5) * 5;
  return [start, start + (quarter <= 4 ? 10 : 5)];
};

const FlowChart = ({ flow, quarter }) => {
  const [from, to] = quarterRange(flow, quarter);
  const inRange = useCallback((p) => p.minute >= from && p.minute <= to, [from, to]);

  const data = useMemo(
    () =>
      flow.teams.flatMap((t, i) => {
        const timeouts = t.timeouts.filter(inRange);
        const series = t.series.filter(inRange);
        return [
          {
            type: 'scatter',
            mode: 'lines',
            name: t.team,
            x: series.map((p) => p.minute),
            y: series.map((p) => p.points),
            line: { color: TEAM_COLORS[i], width: 2 },
            hovertemplate: `${t.team}<br>%{x} 分: %{y} 点<extra></extra>`,
          },
          {
            type: 'scatter',
            mode: 'markers',
            name: `TO:${t.team}`,
            x: timeouts.map((p) => p.minute),
            y: timeouts.map((p) => p.points),
            marker: { color: TEAM_COLORS[i], size: 11 },
            hovertemplate: `タイムアウト（${t.team}）<br>%{x} 分までに取得<extra></extra>`,
          },
        ];
      }),
    [flow, inRange]
  );

  const layout = useMemo(() => {
    const visible = flow.teams.flatMap((t) => t.series.filter(inRange).map((p) => p.points));
    const axis = { gridcolor: GRID_COLOR, linecolor: '#3f3e3a', zeroline: false, fixedrange: true };
    return {
      margin: { l: 56, r: 24, t: 12, b: 56 },
      hovermode: 'closest',
      dragmode: false,
      xaxis: { ...axis, title: { text: '経過時間（分）' }, range: [from, to], dtick: quarter === ALL ? 5 : 2 },
      yaxis: { ...axis, title: { text: '得点' }, range: [Math.min(...visible), Math.max(...visible) + 5], dtick: 10 },
      legend: { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.18 },
    };
  }, [flow, from, to, quarter, inRange]);

  return (
    <Box h="480px">
      <BaseChart data={data} layout={layout} config={CHART_CONFIG} />
    </Box>
  );
};

/** ゲームフローチャート（1 試合の得点経過とチームごとの集計） */
const GameFlowView = () => {
  const { loadSummary, eventFilter } = useAppContext();
  const [flow, setFlow] = useState(null);
  const [selectedQuarter, setSelectedQuarter] = useState(ALL);

  const gameIds = loadSummary?.game_ids ?? [];
  const gameId = eventFilter.game_id ?? (gameIds.length === 1 ? gameIds[0] : null);

  const fetchFlow = useCallback(() => getGameFlow({ game_id: gameId }), [gameId, loadSummary]); // eslint-disable-line react-hooks/exhaustive-deps
  useAutoFetch(gameId ? fetchFlow : null, setFlow, 'ゲームフローチャートの取得に失敗しました');

  if (!loadSummary) {
    return <EmptyState message="左のパネルの「PC のファイルを読み込む」で試合データを選んでください" />;
  }
  if (!gameId) {
    return <EmptyState message="上のメニューで試合を選んでください" />;
  }
  if (!flow) {
    return <EmptyState message="読み込み中…" />;
  }

  // 試合を変えて、そのクォーターがなくなったときは ALL に戻す
  const quarter = selectedQuarter !== ALL && flow.quarters.includes(selectedQuarter) ? selectedQuarter : ALL;

  return (
    <Box h="100%" overflowY="auto" pr={1}>
      <HStack mb={3}>
        <Text fontSize="sm" whiteSpace="nowrap">
          クォーター：
        </Text>
        <Select
          size="sm"
          w="110px"
          data-testid="flow-quarter"
          value={String(quarter)}
          onChange={(e) => setSelectedQuarter(e.target.value === ALL ? ALL : Number(e.target.value))}
        >
          <option value={ALL}>ALL</option>
          {flow.quarters.map((q) => (
            <option key={q} value={q}>
              {formatQuarter(q)}
            </option>
          ))}
        </Select>
      </HStack>
      <StatsTable teams={flow.teams} quarter={quarter} />
      <Heading size="sm" mb={2}>
        得点経過
      </Heading>
      <FlowChart flow={flow} quarter={quarter} />
      <Text fontSize="xs" color="gray.500" mt={2} mb={2}>
        得点は 2 分ごとの累計です。TO はタイムアウトで、取得した時刻の次の 2 分の区切りに表示します。
      </Text>
    </Box>
  );
};

export default GameFlowView;
