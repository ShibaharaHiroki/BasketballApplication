import { useCallback, useState } from 'react';
import { Box, Button, Flex, SimpleGrid, Table, Tbody, Td, Text, Th, Thead, Tr, useToast } from '@chakra-ui/react';
import { useAppContext } from '../../context/AppContext';
import { useAutoFetch } from '../../hooks/useAutoFetch';
import { getGameOverview } from '../../services/api';
import { formatQuarter } from '../../utils/format';
import EmptyState from '../common/EmptyState';

const ACCENT = '#E0320C';

// view があるボタンは既存の画面へ移動する。ないものは、ボタンだけ用意している
const ACTIONS = [
  { label: 'ランニングスコア' },
  { label: 'ボックススコア', view: 'boxScore' },
  { label: 'シュートチャート', view: 'shotChart' },
  { label: '対戦比較表', view: 'comparison' },
  { label: 'ランキングデータ' },
  { label: 'Play by Play Video' },
  { label: '戦評' },
  { label: 'CSVダウンロード' },
  { label: 'ボックススコアCSV' },
  { label: 'ゲームフローチャート', view: 'gameFlow' },
  { label: '試合レポート' },
];

// データにない項目。値は表示せず、項目名だけを出す
const OFFICIALS = ['主審', '副審', 'タイマー', 'スコアラー', 'Aスコアラー', '24秒オペレーター'];

const TeamImage = ({ team }) => (
  <Box w={{ base: '100%', md: '190px' }} flexShrink={0} textAlign="center">
    <Flex
      h="150px"
      align="center"
      justify="center"
      bg="gray.300"
      border="6px solid"
      borderColor="gray.100"
      borderRadius="md"
      color="whiteAlpha.900"
      fontWeight="bold"
      mb={2}
    >
      NO IMAGE
    </Flex>
    <Text color={ACCENT}>{team}</Text>
  </Box>
);

const InfoRow = ({ label, value }) => (
  <Tr>
    <Td colSpan={3} bg="gray.300" color="gray.700" textAlign="center" py={2} fontSize="sm">
      {label}：{value}
    </Td>
  </Tr>
);

const ScoreTable = ({ overview }) => {
  const { quarters, teams, tournament, date } = overview;
  const [a, b] = teams;
  const teamHeader = { bg: 'gray.300', color: 'gray.700', textAlign: 'center', textTransform: 'none', fontSize: 'sm', letterSpacing: 0, w: '40%' };
  const centerCell = { bg: 'gray.800', color: 'white', textAlign: 'center', w: '20%' };

  return (
    <Table size="sm" sx={{ td: { borderColor: 'gray.200' } }}>
      <Thead>
        <Tr>
          <Th {...teamHeader}>{a?.team}</Th>
          <Th {...centerCell} textTransform="none" fontSize="sm" letterSpacing={0} fontWeight="normal">
            Quarter
          </Th>
          <Th {...teamHeader}>{b?.team}</Th>
        </Tr>
      </Thead>
      <Tbody>
        {quarters.map((quarter, i) => (
          <Tr key={quarter} bg={i % 2 === 0 ? 'gray.100' : 'white'}>
            <Td textAlign="center" color={ACCENT}>
              {a?.points[i]}
            </Td>
            <Td {...centerCell}>{formatQuarter(quarter)}</Td>
            <Td textAlign="center" color={ACCENT}>
              {b?.points[i]}
            </Td>
          </Tr>
        ))}
        <Tr bg="gray.800" color="white">
          <Td textAlign="center">{a?.total}</Td>
          <Td textAlign="center">Total</Td>
          <Td textAlign="center">{b?.total}</Td>
        </Tr>
        <InfoRow label="大会名" value={tournament} />
        <InfoRow label="会場" value="" />
        <InfoRow label="対戦日" value={date ?? ''} />
      </Tbody>
    </Table>
  );
};

/** トップ画面。選んだ試合の概要と、各機能へのボタンを出す */
const GameOverview = () => {
  const { loadSummary, eventFilter, setActiveView } = useAppContext();
  const toast = useToast();
  const [overview, setOverview] = useState(null);

  const gameIds = loadSummary?.game_ids ?? [];
  const gameId = eventFilter.game_id ?? (gameIds.length === 1 ? gameIds[0] : null);

  const fetchOverview = useCallback(() => getGameOverview({ game_id: gameId }), [gameId, loadSummary]); // eslint-disable-line react-hooks/exhaustive-deps
  useAutoFetch(gameId ? fetchOverview : null, setOverview, '試合の概要の取得に失敗しました');

  if (!loadSummary) {
    return <EmptyState message="左のパネルの「PC のファイルを読み込む」で試合データを選んでください" />;
  }
  if (!gameId) {
    return <EmptyState message="上のメニューで試合を選んでください" />;
  }
  if (!overview) {
    return <EmptyState message="読み込み中…" />;
  }

  const handleAction = ({ label, view }) => {
    if (view) setActiveView(view);
    else toast({ title: `「${label}」は準備中です`, status: 'info', duration: 2000, isClosable: true });
  };

  return (
    <Box h="100%" overflowY="auto" pr={1}>
      <Box maxW="1000px" mx="auto" p={{ base: 3, md: 6 }} border="1px solid" borderColor="gray.700" borderRadius="xl">
        <Flex gap={6} direction={{ base: 'column', md: 'row' }} align={{ base: 'stretch', md: 'flex-start' }} mb={6}>
          <TeamImage team={overview.teams[0]?.team} />
          <Box flex="1" minW={0}>
            <ScoreTable overview={overview} />
            <Text color={ACCENT} fontSize="sm" mt={2}>
              {OFFICIALS.map((name) => `${name}：`).join('　')}
            </Text>
          </Box>
          <TeamImage team={overview.teams[1]?.team} />
        </Flex>
        <SimpleGrid columns={{ base: 2, md: 4 }} spacing={3}>
          {ACTIONS.map((action) => (
            <Button
              key={action.label}
              onClick={() => handleAction(action)}
              bg={ACCENT}
              color="white"
              _hover={{ bg: '#C22A09' }}
              _active={{ bg: '#A82407' }}
              fontSize="sm"
              whiteSpace="normal"
            >
              {action.label}
            </Button>
          ))}
        </SimpleGrid>
      </Box>
    </Box>
  );
};

export default GameOverview;
