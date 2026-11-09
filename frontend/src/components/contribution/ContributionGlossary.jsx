import {
  Accordion,
  AccordionButton,
  AccordionIcon,
  AccordionItem,
  AccordionPanel,
  Box,
  Stack,
  Text,
} from '@chakra-ui/react';
import DataTable from '../common/DataTable';

const text = (key, header) => ({ key, header, render: (row) => <Text whiteSpace="normal">{row[key]}</Text> });

const COLUMNS = [
  { key: 'term', header: '用語', render: (row) => <Text fontWeight="bold">{row.term}</Text> },
  { key: 'good', header: 'Good', render: (row) => row.good },
  { key: 'bad', header: 'Bad', render: (row) => row.bad },
  text('description', '解説'),
  text('formula', '式'),
];

const TERMS = [
  { term: 'AST/TO', good: '2.5以上', bad: '1以下', description: 'アシスト能力を評価する指標。TO 1回に対してアシストを何回できるか。', formula: 'Assists ÷ Turnovers' },
  { term: 'AST%', good: '40%', description: 'シュート、TO、アシストの項目の中で、アシストの記録がつく割合。この数字が高ければ高いほど、パス・ファーストという選手。', formula: '(Assists × 100) ÷ {FGA + (FTA × 0.44) + Assists + Turnovers}' },
  { term: 'TO/40MIN', good: '3以下', bad: '4以上', description: '40分出場した場合に換算したTO数。', formula: 'Turnovers ÷ (プレータイム ÷ 40)' },
  { term: 'TO%', good: '10以下', bad: '15以上', description: 'シュートやアシストに対するミスの発生率。', formula: '(Turnovers × 100) ÷ {FGA + (FTA × 0.44) + Assists + Turnovers}' },
  { term: 'FT Set', good: '5以下', bad: '10以上', description: '何本シュートを打つ時にフリースローを打っているか。', formula: 'FGA ÷ (FTA × 0.44)' },
  { term: '3PA/FGA', description: '3Pシューターを見分ける指標。例）0.5 = シュートの半分は3P。', formula: '3PA ÷ FGA' },
  { term: 'TRUE SHOOTING%', good: '55%以上', bad: '50%以下', description: '3P、2P、フリースローを総合した、シュートの能力を見る指標。ある選手がシュートにかかわった時の得点につながる確率。', formula: 'PTS ÷ {2 × (FGA + 0.44 × FTA)}' },
  { term: 'USAGE RATE', good: '20を超えると多い', description: 'コート上でボールにどれだけからんでいるかという指標。この数字が多い選手はゲーム中ボールを持つ機会が多いと考えられる。', formula: '{FGA + (FTA × 0.44) + (AST × 0.33) + TO} × 40 ÷ プレータイム' },
  { term: 'FGA/40MIN', good: '10以上は多い', description: '40分間出場した場合に換算したシュート数。', formula: 'FGA ÷ (プレータイム ÷ 40)' },
  { term: 'Point/40MIN', description: '40分間出場した場合に換算した得点。', formula: 'PTS ÷ (プレータイム ÷ 40)' },
  { term: 'FG%', description: 'フィールドゴールの成功率。', formula: 'FG ÷ FGA' },
  { term: 'EFG%', good: '55%以上は高い', description: '3Pシュートの効果を加味したシュートの確率。', formula: '(FG + 0.5 × 3PM) ÷ FGA' },
  { term: 'RBD/40MIN', good: '8以上は多い', description: '40分間出場した場合に換算したリバウンド数。', formula: 'REBOUND ÷ (プレータイム ÷ 40)' },
  { term: 'Game Score', good: '10以上は貢献度大', description: '選手のゲームにおける生産性を示す指標。', formula: 'PTS + 0.4 × FG − 0.7 × FGA − 0.4 × (FTA − FT) + 0.7 × ORB + 0.3 × DRB + STL + 0.7 × AST + 0.7 × BLK − 0.4 × PF − TO' },
  { term: 'EFF', description: 'チームへの貢献度を表す数値。', formula: '{(PTS + REB + AST + STL + BLK) − ((3PA + 2PA − 3PM − 2PM) + (FTA − FTM) + TO)} ÷ G' },
  { term: 'RPM', description: '該当プレイヤーがコートにいる時間において、相手チームとの得失点差を表す指標。RPMが高ければ、該当プレイヤーがコートにいる時間帯は優位に試合を進められている証拠。', formula: 'コートにいる間の得点 − 失点' },
  { term: '期待値', description: 'シュート1本あたりに期待できる得点。', formula: 'FT: 1 × 成功数 ÷ 試投数／2Pペイント内: 2 × 成功数 ÷ 試投数／2Pミドル: 2 × ペイント外の成功数 ÷ 試投数／3P: 3 × 成功数 ÷ 試投数' },
  { term: 'PPP', description: '1回の攻撃で期待できる得点。', formula: 'PTS ÷ POSSESSION（POSSESSION = FGA + 0.44 × FTA + TO を四捨五入）' },
  { term: 'TO率', description: 'シュートが打てずに攻撃が終わる割合。', formula: 'TO ÷ (FGA + 0.44 × FTA + TO) × 100' },
  { term: 'FTR', description: '全フィールドゴール試投数に対するフリースロー本数の比率。', formula: '(FTA ÷ FGA) × 100' },
  { term: 'FTM/PTS', description: '全得点におけるフリースローでの得点の割合。', formula: '(FTM ÷ PTS) × 100' },
  { term: 'AST RATE', description: 'ASTでシュートが決まった割合。', formula: '(AST ÷ FGM) × 100' },
];

const NOTES = [
  'プレータイムの算出方法: 0〜14秒は切り捨て、15〜44秒は0.5分、45〜59秒は繰り上げ。例）10分14秒 → 10.0分、10分20秒 → 10.5分、10分47秒 → 11.0分',
  '分母が0のときは0.0と表示します。',
  'FGA: フィールドゴール試投数 / FTA: フリースロー試投数 / TO: ターンオーバー / G: 試合数',
];

/** 貢献度の用語説明。普段は閉じておく */
const ContributionGlossary = () => (
  <Accordion allowToggle mb={4}>
    <AccordionItem border="1px" borderColor="gray.200" borderRadius="md">
      <AccordionButton>
        <Box as="span" flex="1" textAlign="left" fontSize="sm" fontWeight="bold">
          用語説明
        </Box>
        <AccordionIcon />
      </AccordionButton>
      <AccordionPanel>
        <DataTable columns={COLUMNS} rows={TERMS} getRowKey={(row) => row.term} fill={false} dense />
        <Stack spacing={1} mt={3}>
          {NOTES.map((note) => (
            <Text key={note} fontSize="xs" color="gray.600">
              {note}
            </Text>
          ))}
        </Stack>
      </AccordionPanel>
    </AccordionItem>
  </Accordion>
);

export default ContributionGlossary;
