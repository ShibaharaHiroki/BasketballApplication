import { useCallback, useState } from 'react';
import { Box, Flex, Heading, HStack, SimpleGrid, Text } from '@chakra-ui/react';
import { useAppContext } from '../../context/AppContext';
import { useAutoFetch } from '../../hooks/useAutoFetch';
import { getDetailedAnalysis } from '../../services/api';
import EmptyState from '../common/EmptyState';

const TEAM_COLORS = ['#88c240', '#5f5f50'];
const ACCENT = '#E0320C';
const NO_DATA = '-';
const BAR_AREA_PX = 150;

const percent = (made, attempts) => (attempts > 0 ? (made * 100) / attempts : 0);

// value がない指標は、計算方法が確認できていないもの
const SECTIONS = [
  {
    title: 'スコア比較',
    charts: [
      { title: '総得点比較', value: (s) => s.pts },
      { title: 'レイアップ得点比較', value: (s) => s.layup_pts },
      { title: '3ポイント得点比較', value: (s) => s.fg3m * 3 },
      { title: 'フリースロー得点比較', value: (s) => s.ftm },
      { title: 'ペイントエリア得点比較', value: (s) => s.two_paint.made * 2 },
    ],
  },
  {
    title: 'シュート比較',
    charts: [
      // 参考の表の値は、3P を除いた 2P の成功率と一致する
      { title: 'フィールドゴール得点比率（%）', value: (s) => percent(s.fgm - s.fg3m, s.fga - s.fg3a) },
      { title: '3ポイント得点比率（%）', value: (s) => percent(s.fg3m, s.fg3a) },
      { title: 'フリースロー得点比率（%）', value: (s) => percent(s.ftm, s.fta) },
    ],
  },
  {
    title: 'リバウンド比率',
    charts: [
      { title: 'オフェンスリバウンド数', value: (s) => s.oreb },
      { title: 'ディフェンスリバウンド数', value: (s) => s.dreb },
      { title: 'トータル得点比率（%）' },
    ],
  },
  {
    title: 'ボールハンドリング比率',
    charts: [
      { title: 'アシスト数', value: (s) => s.ast },
      { title: 'ターンオーバー数', value: (s) => s.tov },
      { title: 'スティール数', value: (s) => s.stl },
    ],
  },
];

const Bar = ({ value, max, color, label }) => {
  const height = max > 0 ? (value / max) * BAR_AREA_PX : 0;
  return (
    <Flex direction="column" justify="flex-end" align="center" flex="1" h="100%">
      <Text fontSize="sm" lineHeight="short">
        {label}
      </Text>
      <Box w="100%" h={`${height}px`} bg={color} />
    </Flex>
  );
};

const ChartBox = ({ title, value, teams }) => {
  const values = value ? teams.map((t) => value(t.stats)) : null;
  const max = values ? Math.max(...values) : 0;
  return (
    <Box textAlign="center">
      <Text color={ACCENT} fontSize="xs" fontWeight="bold" mb={1}>
        {title}
      </Text>
      <Flex
        mx="auto"
        w="150px"
        h={`${BAR_AREA_PX + 30}px`}
        px={3}
        gap={4}
        border="1px solid"
        borderColor="gray.800"
        align="stretch"
        justify="center"
      >
        {values ? (
          teams.map((t, i) => (
            <Bar key={t.team} value={values[i]} max={max} color={TEAM_COLORS[i]} label={Math.round(values[i])} />
          ))
        ) : (
          <Flex flex="1" align="center" justify="center" color="gray.500">
            {NO_DATA}
          </Flex>
        )}
      </Flex>
    </Box>
  );
};

/** 対戦比較表（1 試合の 2 チームの比較） */
const ComparisonView = () => {
  const { loadSummary, eventFilter } = useAppContext();
  const [analysis, setAnalysis] = useState(null);

  const gameIds = loadSummary?.game_ids ?? [];
  const gameId = eventFilter.game_id ?? (gameIds.length === 1 ? gameIds[0] : null);

  const fetchAnalysis = useCallback(() => getDetailedAnalysis({ game_id: gameId }), [gameId, loadSummary]); // eslint-disable-line react-hooks/exhaustive-deps
  useAutoFetch(gameId ? fetchAnalysis : null, setAnalysis, '対戦比較表の取得に失敗しました');

  if (!loadSummary) {
    return <EmptyState message="左のパネルの「PC のファイルを読み込む」で試合データを選んでください" />;
  }
  if (!gameId) {
    return <EmptyState message="上のメニューで試合を選んでください" />;
  }
  if (!analysis) {
    return <EmptyState message="読み込み中…" />;
  }

  return (
    <Box h="100%" overflowY="auto" pr={1}>
      <HStack spacing={5} mb={4} flexWrap="wrap">
        {analysis.teams.map((t, i) => (
          <HStack key={t.team} spacing={2}>
            <Box w="14px" h="14px" bg={TEAM_COLORS[i]} />
            <Text fontSize="sm">{t.team}</Text>
          </HStack>
        ))}
      </HStack>
      {SECTIONS.map((section) => (
        <Box key={section.title} mb={8}>
          <Heading size="sm" mb={3} pl={2} borderLeft="4px solid" borderColor={ACCENT}>
            {section.title}
          </Heading>
          <SimpleGrid columns={{ base: 2, md: 3 }} spacing={5} maxW="760px">
            {section.charts.map((chart) => (
              <ChartBox key={chart.title} title={chart.title} value={chart.value} teams={analysis.teams} />
            ))}
          </SimpleGrid>
        </Box>
      ))}
      <Text fontSize="xs" color="gray.500" mb={2}>
        「フィールドゴール得点比率」は 3P を除いた 2P の成功率です。「トータル得点比率」は、計算方法が確認できていないため表示していません。
      </Text>
    </Box>
  );
};

export default ComparisonView;
