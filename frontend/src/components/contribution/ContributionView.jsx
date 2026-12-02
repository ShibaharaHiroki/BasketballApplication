import { useCallback } from 'react';
import { Box, Heading, Text } from '@chakra-ui/react';
import { useAppContext } from '../../context/AppContext';
import { useAutoFetch } from '../../hooks/useAutoFetch';
import { getContribution } from '../../services/api';
import { formatDecimal } from '../../utils/format';
import DataTable from '../common/DataTable';
import EmptyState from '../common/EmptyState';
import ContributionGlossary from './ContributionGlossary';

const metric = (key, header) => ({
  key,
  header,
  isNumeric: true,
  render: (row) => formatDecimal(row[key]),
});

const CONTRIBUTION_COLUMNS = [
  { key: 'no', header: 'No.', render: (p) => p.jersey_number ?? 'Team/Coaches' },
  metric('eff', 'EFF'),
  { key: 'rpm', header: 'RPM', isNumeric: true, render: (p) => p.rpm },
  metric('ev_ft', '期待値 FT'),
  metric('ev_2p_paint', '期待値 2P PAINT'),
  metric('ev_2p_mid', '期待値 2P MID'),
  metric('ev_3p', '期待値 3P'),
  metric('ast_to', 'AST/TO'),
  metric('ast_pct', 'AST%'),
  metric('tov_per40', 'TO/40MIN'),
  metric('tov_pct', 'TO%'),
  metric('ft_set', 'FT Set'),
  metric('fg3a_rate', '3PA/FGA'),
  metric('ts_pct', 'TRUE SHOOTING%'),
  metric('usg_rate', 'USAGE RATE'),
  metric('fga_per40', 'FGA/40MIN'),
  metric('pts_per40', 'Point/40MIN'),
  metric('fg_pct', 'FG%'),
  metric('efg_pct', 'EFG%'),
  metric('reb_per40', 'RBD/40MIN'),
  metric('game_score', 'Game Score'),
];

const TEAM_COLUMNS = [
  { key: 'ppp', header: 'PPP', isNumeric: true, render: (row) => formatDecimal(row.ppp, 2) },
  metric('to_rate', 'TO率'),
  metric('ftr', 'FTR'),
  metric('ftm_pts', 'FTM/PTS'),
  metric('ast_rate', 'AST RATE'),
];

/** 貢献度・期待値と用語説明（共通の絞り込み条件に連動） */
const ContributionView = () => {
  const { loadSummary, eventFilter, contribution, setContribution } = useAppContext();

  const fetchContribution = useCallback(
    () => getContribution({ filter: eventFilter }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadSummary, eventFilter]
  );
  useAutoFetch(loadSummary ? fetchContribution : null, setContribution, '貢献度・期待値の取得に失敗しました');

  if (!loadSummary) {
    return <EmptyState message="左のパネルの「PC のファイルを読み込む」で試合データを選んでください" />;
  }
  if (!contribution) {
    return <EmptyState message="読み込み中…" />;
  }

  return (
    <Box h="100%" overflowY="auto" pr={1}>
      {contribution.teams.map((t) => (
        <Box key={t.team} mb={6}>
          <Heading size="sm" mb={2}>
            {t.team}
          </Heading>
          <DataTable
            columns={CONTRIBUTION_COLUMNS}
            rows={t.players}
            getRowKey={(p) => p.jersey_number ?? 'team'}
            fill={false}
            dense
          />
          <Text fontSize="xs" fontWeight="bold" color="gray.600" mt={3} mb={1}>
            チーム指標
          </Text>
          <Box maxW="480px">
            <DataTable columns={TEAM_COLUMNS} rows={[t.metrics]} getRowKey={() => 'team'} fill={false} dense />
          </Box>
        </Box>
      ))}
      <ContributionGlossary />
    </Box>
  );
};

export default ContributionView;
