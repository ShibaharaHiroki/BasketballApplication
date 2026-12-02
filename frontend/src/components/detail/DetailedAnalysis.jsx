import { useCallback, useState } from 'react';
import { Box, Heading, Stack, Table, TableContainer, Tbody, Td, Text, Th, Thead, Tr } from '@chakra-ui/react';
import { useAppContext } from '../../context/AppContext';
import { useAutoFetch } from '../../hooks/useAutoFetch';
import { getDetailedAnalysis } from '../../services/api';
import EmptyState from '../common/EmptyState';

const NO_DATA = '-';
const HIGHLIGHT = 'red.500';

const number = (value, digits = 1) => value.toFixed(digits);
const percent = (value) => `${number(value)} %`;
const safeRatio = (made, attempts) => (attempts > 0 ? (made * 100) / attempts : 0);
const shooting = ({ made, attempts }) => `${made}/${attempts} ${percent(safeRatio(made, attempts))}`;
const dominance = (own, opponent) => `${own}/(${opponent}+${own}) ${percent(safeRatio(own, own + opponent))}`;

// グループの区切りの前に、線を入れる行に separator を付ける。highlight は Four Factors
const TEAM_ROWS = [
  { label: '得点(PTS)', value: (s) => s.pts },
  { label: '攻撃回数(POSSESSION)', value: (s) => `${number(s.possessions, 0)} 回` },
  { label: '攻撃時間(POSSESSION TIME)', value: () => NO_DATA },
  { label: '得点効率（1回の攻撃で期待出来る得点）：PPP（POINT PER POSSESSION）', value: (s) => number(s.ppp, 2) },
  { label: 'コートを行き来する回数(PACE)', value: (s) => `${number(s.pace, 0)} 回` },
  { label: 'オフェンスリバウンド支配率', highlight: true, separator: true, value: (s) => dominance(s.oreb, s.opp_dreb) },
  { label: 'オフェンスリバウンドポイント', value: (s) => `${s.oreb_pts} 点` },
  { label: 'ディフェンスリバウンド支配率', value: (s) => dominance(s.dreb, s.opp_oreb) },
  {
    label: 'トータルリバウンド支配率',
    // 両チームとも、左のチーム + 右のチームの順に書く
    value: (s, side) => {
      const [left, right] = side === 0 ? [s.reb, s.opp_reb] : [s.opp_reb, s.reb];
      return `${s.reb}/(${left}+${right}) ${percent(safeRatio(s.reb, left + right))}`;
    },
  },
  { label: 'シュート効率 3Pに付加価値をつけた値：EFG（Effective Field Goal）', highlight: true, separator: true, value: (s) => percent(s.efg_pct) },
  { label: 'TO(ターンオーバー)', value: (s) => s.tov },
  { label: 'シュートが打てずに攻撃が終わる割合：TO率', highlight: true, value: (s) => percent(s.to_rate) },
  { label: 'ターンオーバーポイント', value: (s) => `${s.tov_pts} 点` },
  { label: '全フィールドゴール試投数に対するフリースロー本数の比率：FTR', highlight: true, value: (s) => percent(s.ftr) },
  { label: '全得点におけるフリースローでの得点の割合：FTM / PTS', value: (s) => `${s.ftm}/${s.pts} ${percent(s.ftm_pts)}` },
  { label: '3P', separator: true, value: (s) => shooting({ made: s.fg3m, attempts: s.fg3a }) },
  { label: '2P', value: (s) => shooting({ made: s.fgm - s.fg3m, attempts: s.fga - s.fg3a }) },
  { label: '2P MID', value: (s) => shooting(s.two_mid) },
  { label: '2P Paint', value: (s) => shooting(s.two_paint) },
  { label: 'FT(フリースロー)', value: (s) => shooting({ made: s.ftm, attempts: s.fta }) },
  { label: 'AST(アシスト)', value: (s) => s.ast },
  { label: 'ASTでシュートが決まった割合: AST RATE', value: (s) => percent(s.ast_rate) },
  { label: 'STL(スティール)', value: (s) => s.stl },
  { label: 'BLK(ブロック)', value: (s) => s.blk },
];

const TEAM_NOTES = [
  '※注1）PPP：計算式：PTS / POSSESSION',
  '※注2）EFG%：計算式：（FGM＋0.5×3PM） / FGA',
  '※注3）TO%：シュートが打てずに攻撃が終わる割合。計算式：TO /（FGA＋0.44×FTA＋TO）',
  '※注4）FTR：計算式：FTA / FGA',
  '※注5）FTM / PTS：計算式：（FTM / PTS）×100',
  '※注6）AST Rate：計算式：AST / FGM×100',
  '※注7）ターンオーバーポイント：ターンオーバーからの失点',
  'POSSESSION：FGA＋0.44×FTA＋TO（PPP は四捨五入した回数で計算）　PACE：POSSESSION − OR',
  '攻撃時間は、計算方法が確認できていないため表示していません。',
];

const ATTACK_TYPES = ['セットオフェンス', 'アーリーオフェンス', 'ファストブレイク'];

const DEFENSE_GROUPS = [
  ['マンツーマン', 'ゾーン', '速攻', 'その他'],
  ['フルコートマンツーマン', 'フルコートマンツーマンプレス', 'ハーフコートマンツーマン', 'ハーフコートマンツーマンプレス', '3/4Qマンツーマン', '3/4Qマンツーマンプレス'],
  ['2-3', '3-2', '1-3-1'],
  ['2-2-1からハーフコートで2-3', '2-2-1からハーフコートでマンツーマン'],
  ['1-2-1-1からハーフコートで2-3', '1-2-1-1からハーフコートでマンツーマン'],
];

// value がない列は、元データに記録がないもの
const PLAYER_GROUPS = [
  {
    label: 'シュート種別',
    columns: ['ジャンプシュート', 'ドライブ', 'ステップイン', 'ドライブからのジャンプシュート', 'ドライブから貰ってジャンプシュート', 'アリウープ', 'オフェンスリバウンドシュート', 'その他'].map((label) => ({ label })),
  },
  {
    label: 'スティール種別',
    columns: [...['ドリブルカット', 'パスカット', 'シュートブロック'].map((label) => ({ label })), { label: 'その他', value: (p) => p.steal_other }],
  },
  {
    label: 'ターンオーバー種別',
    columns: [
      ...['アウトオブバウンズ', 'バックパス', 'キックボール', 'イリーガルドリブル', 'トラヴェリング', '3秒', '8秒', '24秒', 'スローイン時の5秒', 'ボールキープ時の5秒', 'ゴール・テンディング', 'インタフェア', 'パスミス', 'キャッチミス', 'キープミス'].map((label) => ({ label })),
      { label: 'その他', value: (p) => p.turnover_other },
    ],
  },
];

const cellBorder = { border: '1px solid', borderColor: 'gray.200' };
const darkHeader = { bg: 'gray.800', color: 'white', textAlign: 'center', fontSize: 'sm', textTransform: 'none', letterSpacing: 0, ...cellBorder };
const labelCell = { bg: 'gray.200', textAlign: 'center', fontWeight: 'bold', fontSize: 'xs', ...cellBorder };
const valueCell = { textAlign: 'center', fontSize: 'sm', ...cellBorder };

const Section = ({ title, children }) => (
  <Box mb={8}>
    <Heading size="sm" color="gray.600" mb={2}>
      {title}
    </Heading>
    {children}
  </Box>
);

const NoDataNote = () => (
  <Text fontSize="xs" color="gray.500" mt={2}>
    「-」は、元データ（CSV）に記録がなく集計できない項目です。
  </Text>
);

const TeamStats = ({ teams: [a, b] }) => (
  <Section title="チーム統計情報">
    <Table size="sm">
      <Thead>
        <Tr>
          <Th {...darkHeader} w="28%">
            {a?.team}
          </Th>
          <Th {...darkHeader} />
          <Th {...darkHeader} w="28%">
            {b?.team}
          </Th>
        </Tr>
      </Thead>
      <Tbody>
        {TEAM_ROWS.map(({ label, value, highlight, separator }) => {
          const color = highlight ? HIGHLIGHT : undefined;
          const top = separator ? { borderTop: '3px double', borderTopColor: 'gray.500' } : {};
          return (
            <Tr key={label}>
              <Td {...valueCell} {...top} color={color}>
                {a && value(a.stats, 0)}
              </Td>
              <Td {...labelCell} {...top} color={color}>
                {label}
              </Td>
              <Td {...valueCell} {...top} color={color}>
                {b && value(b.stats, 1)}
              </Td>
            </Tr>
          );
        })}
      </Tbody>
    </Table>
    <Stack spacing={0.5} mt={2}>
      {TEAM_NOTES.map((note) => (
        <Text key={note} fontSize="xs" color="gray.600">
          {note}
        </Text>
      ))}
      <Text fontSize="xs" color={HIGHLIGHT}>
        ※ Four Factors（EFG%、TO%、FTR%、ORB%）：オフェンスを評価する指標
      </Text>
    </Stack>
  </Section>
);

const AttackTypes = ({ teams: [a, b] }) => (
  <Section title="攻撃種別">
    <Table size="sm">
      <Thead>
        <Tr>
          <Th {...darkHeader} w="33%">
            {a?.team}
          </Th>
          <Th {...darkHeader} />
          <Th {...darkHeader} w="33%">
            {b?.team}
          </Th>
        </Tr>
      </Thead>
      <Tbody>
        {ATTACK_TYPES.map((label) => (
          <Tr key={label}>
            <Td {...valueCell}>{NO_DATA}</Td>
            <Td {...labelCell}>{label}</Td>
            <Td {...valueCell}>{NO_DATA}</Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
    <NoDataNote />
  </Section>
);

const DefenseTypes = ({ teams: [a, b] }) => {
  const teamHead = (team, opponent) => (
    <>
      <Box as="span" display="block" color="white">
        {team?.team}
      </Box>
      <Box as="span" display="block" fontWeight="normal" fontSize="xs" color="whiteAlpha.800">
        {opponent?.team} に対して
      </Box>
    </>
  );
  const subHeader = { ...valueCell, fontSize: 'xs', textTransform: 'none', letterSpacing: 0, fontWeight: 'normal', color: 'gray.700' };
  return (
    <Section title="ディフェンス種別">
      <TableContainer>
        <Table size="sm">
          <Thead>
            <Tr>
              <Th {...darkHeader} colSpan={2}>
                {teamHead(a, b)}
              </Th>
              <Th rowSpan={2} {...cellBorder} textAlign="center" color={HIGHLIGHT} fontSize="sm" textTransform="none" letterSpacing={0}>
                ディフェンスチーム側から見た指標
              </Th>
              <Th {...darkHeader} colSpan={2}>
                {teamHead(b, a)}
              </Th>
            </Tr>
            <Tr>
              <Th {...subHeader}>得点を取られた回数・率</Th>
              <Th {...subHeader}>得点を抑えられた回数・率</Th>
              <Th {...subHeader}>得点を取られた回数・率</Th>
              <Th {...subHeader}>得点を抑えられた回数・率</Th>
            </Tr>
          </Thead>
          <Tbody>
            {DEFENSE_GROUPS.flatMap((group, g) =>
              group.map((label, i) => {
                const top = g > 0 && i === 0 ? { borderTop: '3px double', borderTopColor: 'gray.500' } : {};
                return (
                  <Tr key={label}>
                    <Td {...valueCell} {...top}>{NO_DATA}</Td>
                    <Td {...valueCell} {...top}>{NO_DATA}</Td>
                    <Td {...labelCell} {...top}>{label}</Td>
                    <Td {...valueCell} {...top}>{NO_DATA}</Td>
                    <Td {...valueCell} {...top}>{NO_DATA}</Td>
                  </Tr>
                );
              })
            )}
          </Tbody>
        </Table>
      </TableContainer>
      <NoDataNote />
    </Section>
  );
};

const PlayerTypes = ({ team }) => {
  const columns = PLAYER_GROUPS.flatMap((g) => g.columns);
  const smallHeader = { ...labelCell, px: 1, py: 2, whiteSpace: 'normal', minW: '44px', maxW: '60px', textTransform: 'none', letterSpacing: 0, fontSize: '11px', color: 'gray.700' };
  return (
    <Box mb={6}>
      <Box {...darkHeader} textAlign="left" fontWeight="bold" px={3} py={1.5}>
        {team.team}
      </Box>
      <TableContainer>
        <Table size="sm">
          <Thead>
            <Tr>
              <Th rowSpan={2} {...smallHeader} minW="96px">
                No.
              </Th>
              {PLAYER_GROUPS.map((g) => (
                <Th key={g.label} colSpan={g.columns.length} {...smallHeader} maxW="none">
                  {g.label}
                </Th>
              ))}
            </Tr>
            <Tr>
              {columns.map((c, i) => (
                <Th key={`${c.label}-${i}`} {...smallHeader}>
                  {c.label}
                </Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>
            {team.players.map((p) => (
              <Tr key={p.jersey_number ?? 'team'}>
                <Td {...valueCell}>{p.jersey_number ?? 'Team/Coaches'}</Td>
                {columns.map((c, i) => (
                  <Td key={`${c.label}-${i}`} {...valueCell} px={1}>
                    {c.value ? c.value(p) : NO_DATA}
                  </Td>
                ))}
              </Tr>
            ))}
          </Tbody>
        </Table>
      </TableContainer>
    </Box>
  );
};

/** 詳細分析（1 試合のチーム統計と、攻撃・ディフェンス・選手別の種別） */
const DetailedAnalysis = () => {
  const { loadSummary, eventFilter } = useAppContext();
  const [analysis, setAnalysis] = useState(null);

  const gameIds = loadSummary?.game_ids ?? [];
  const gameId = eventFilter.game_id ?? (gameIds.length === 1 ? gameIds[0] : null);

  const fetchAnalysis = useCallback(() => getDetailedAnalysis({ game_id: gameId }), [gameId, loadSummary]); // eslint-disable-line react-hooks/exhaustive-deps
  useAutoFetch(gameId ? fetchAnalysis : null, setAnalysis, '詳細分析の取得に失敗しました');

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
      <TeamStats teams={analysis.teams} />
      <AttackTypes teams={analysis.teams} />
      <DefenseTypes teams={analysis.teams} />
      <Section title="選手別の種別">
        {analysis.teams.map((team) => (
          <PlayerTypes key={team.team} team={team} />
        ))}
        <NoDataNote />
      </Section>
    </Box>
  );
};

export default DetailedAnalysis;
