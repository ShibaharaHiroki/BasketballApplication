import { useCallback, useMemo } from 'react';
import { Box, Flex, HStack, Radio, RadioGroup, Table, Tbody, Td, Text, Tr } from '@chakra-ui/react';
import { useAppContext } from '../../context/AppContext';
import { useAutoFetch } from '../../hooks/useAutoFetch';
import { getShotChart } from '../../services/api';
import {
  buildCourtShapes,
  buildShotBandAnnotations,
  buildShotBandShapes,
  courtAxes,
  shotBand,
  toCourtMeters,
} from '../../utils/court';
import { formatQuarter, formatTime, playerLabel } from '../../utils/format';
import { buildRadialAnnotations, buildRadialShapes, RATE_COLORS } from '../../utils/radialZones';
import {
  buildAreaAnnotations,
  buildAreaShapes,
  buildHeatmapTraces,
  frequencySize,
  HEAT_COLORS,
  toWhiteLines,
} from '../../utils/shotViews';
import BaseChart from '../common/BaseChart';
import EmptyState from '../common/EmptyState';

const MADE_CIRCLE_COLOR = '#3b4f8c';
const NUMBER_COLOR = '#3f3e3a';
const HEAT_BACKGROUND = '#000000';
const FREQUENCY_LEGEND = [0, 0.2, 0.4, 0.6, 0.8, 1];

const MODES = [
  { value: 'points', label: 'シュートチャート' },
  { value: 'radial', label: '放射状エリア別シュート成功率' },
  { value: 'area', label: 'エリア別シュート成功率' },
  { value: 'heatmap', label: 'ヒートマップ' },
];

const CHART_CONFIG = {
  // コートは固定表示（拡大・移動・範囲選択はしない）
  displayModeBar: false,
};

const DISTANCE_ROWS = [
  ['A', '0 m 〜 2.45 m'],
  ['B1, B2, B3', '2.45 m 〜 3.83 m'],
  ['C1, C2, C3, C4, C5', '3.83 m 〜 5.21 m'],
  ['D1, D2, D3, D4, D5', '5.21 m 〜 6.75 m'],
  ['E1, E2, E3, E4, E5', '6.75 m 〜 7.65 m'],
  ['F1, F2, F3', '7.65 m 〜'],
];

const shotHoverText = (s) =>
  `${playerLabel(s.jersey_number)}（${s.team}）<br>${s.action}<br>` +
  `${formatQuarter(s.quarter)} ${formatTime(s.time_sec)}` +
  (s.distance_m != null ? ` ・ ${s.distance_m.toFixed(1)}m` : '') +
  (s.area != null ? ` ・ エリア${s.area}` : '');

/** レイアップの表示位置。枠の中に左から等間隔に並べる */
const layupPoints = (chart) => {
  const { depth, boxes } = shotBand(chart.court);
  return ['left', 'right'].flatMap((side) => {
    const shots = chart.layups.filter((s) => s.side === side);
    const { from, to } = boxes[side];
    return shots.map((shot, i) => ({
      shot,
      u: to - ((to - from) * (i + 1)) / (shots.length + 1),
      v: -depth + 0.95,
    }));
  });
};

/** 背番号で表示し、成功は丸で囲む */
const buildShotTrace = (chart, made) => {
  const located = chart.shots
    .filter((s) => s.is_made === made)
    .map((shot) => ({ shot, ...toCourtMeters(chart.court, shot.x, shot.y) }));
  const points = [...located, ...layupPoints(chart).filter((p) => p.shot.is_made === made)];
  return {
    type: 'scatter',
    mode: made ? 'markers+text' : 'text',
    name: made ? '成功（丸印）' : '失敗',
    x: points.map((p) => p.u),
    y: points.map((p) => p.v),
    text: points.map((p) => p.shot.jersey_number ?? '?'),
    hovertext: points.map((p) => shotHoverText(p.shot)),
    hovertemplate: '%{hovertext}<extra></extra>',
    textfont: { size: 11, color: NUMBER_COLOR },
    textposition: 'middle center',
    marker: { symbol: 'circle-open', size: 22, color: MADE_CIRCLE_COLOR, line: { color: MADE_CIRCLE_COLOR, width: 2 } },
  };
};

/** 成功率の色の表示切り替えと凡例 */
const RateColorLegend = ({ showColor, onShowColorChange }) => (
  <>
    <Text fontWeight="bold" mb={1}>
      シュート成功率カラー表示
    </Text>
    <RadioGroup value={showColor ? 'on' : 'off'} onChange={(v) => onShowColorChange(v === 'on')} mb={2}>
      <HStack spacing={4}>
        <Radio size="sm" value="off">
          表示しない
        </Radio>
        <Radio size="sm" value="on">
          表示する
        </Radio>
      </HStack>
    </RadioGroup>
    <Flex mb={5}>
      {RATE_COLORS.map((color, i) => (
        <Box key={color} flex="1" bg={color} py={1} textAlign="center" fontSize="9px" color="gray.700">
          {i * 10}
        </Box>
      ))}
    </Flex>
  </>
);

/** エリア別シュート成功率の凡例 */
const AreaPanel = ({ showColor, onShowColorChange }) => (
  <Box w={{ base: '100%', lg: '280px' }} flexShrink={0} fontSize="sm">
    <RateColorLegend showColor={showColor} onShowColorChange={onShowColorChange} />
    <Text fontSize="xs" color="gray.500">
      集計は元データのエリア番号で行っています。線は区分の目安です。シュートがない区分は灰色で表示します。
    </Text>
  </Box>
);

/** 放射状エリアの色の凡例とゴールまでの距離 */
const RadialPanel = ({ showColor, onShowColorChange }) => (
  <Box w={{ base: '100%', lg: '280px' }} flexShrink={0} fontSize="sm">
    <RateColorLegend showColor={showColor} onShowColorChange={onShowColorChange} />
    <Text fontWeight="bold" mb={1}>
      ゴールまでの距離
    </Text>
    <Table size="sm" mb={3}>
      <Tbody>
        {DISTANCE_ROWS.map(([zones, range]) => (
          <Tr key={zones}>
            <Td bg="gray.200" px={2} fontSize="xs">
              {zones}
            </Td>
            <Td bg="gray.800" color="white" px={2} fontSize="xs" textAlign="right" whiteSpace="nowrap">
              {range}
            </Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
    <Text fontSize="xs" color="gray.500">
      エリアの境界は、シュートの座標から計算した目安です。座標のないシュート（レイアップなど）は含みません。
    </Text>
  </Box>
);

/** ヒートマップの凡例 */
const HeatmapPanel = () => (
  <Box w={{ base: '100%', lg: '280px' }} flexShrink={0} fontSize="sm" bg={HEAT_BACKGROUND} color="white" p={3} alignSelf="flex-start">
    <Text mb={2}>シュート頻度（1試合あたりの試投数）:</Text>
    <Flex justify="space-between" align="flex-end" mb={4}>
      {FREQUENCY_LEGEND.map((frequency) => {
        const size = `${frequencySize(frequency)}px`;
        return (
          <Flex key={frequency} direction="column" align="center" gap={1}>
            <Box w={size} h={size} borderRadius="full" bg="gray.500" />
            <Text fontSize="9px">{frequency.toFixed(1)}回</Text>
          </Flex>
        );
      })}
    </Flex>
    <Text mb={2}>シュート成功率:</Text>
    <Flex justify="space-between" mb={3}>
      {HEAT_COLORS.map((color, i) => (
        <Flex key={color} direction="column" align="center" gap={1}>
          <Box w="16px" h="16px" borderRadius="full" bg={color} />
          <Text fontSize="8px">{i * 10}</Text>
        </Flex>
      ))}
    </Flex>
    <Text fontSize="xs" color="gray.400">
      コートを 0.75m 四方に分けて集計しています。座標のないシュート（レイアップなど）は含みません。
    </Text>
  </Box>
);

/** シュートチャート（共通の絞り込み条件に連動） */
const ShotChart = () => {
  const {
    loadSummary,
    eventFilter,
    shotChart,
    setShotChart,
    shotChartMode,
    setShotChartMode,
    showRadialColor,
    setShowRadialColor,
  } = useAppContext();
  const isRadial = shotChartMode === 'radial';
  const isHeatmap = shotChartMode === 'heatmap';
  const isArea = shotChartMode === 'area';
  const excludesLayups = isRadial || isHeatmap;

  const fetchShotChart = useCallback(
    () => getShotChart({ filter: eventFilter }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadSummary, eventFilter]
  );
  useAutoFetch(loadSummary ? fetchShotChart : null, setShotChart, 'シュートチャートの取得に失敗しました');

  const data = useMemo(() => {
    if (!shotChart || isRadial || isArea) return [];
    if (isHeatmap) return buildHeatmapTraces(shotChart.heatmap);
    return [buildShotTrace(shotChart, true), buildShotTrace(shotChart, false)];
  }, [shotChart, isRadial, isArea, isHeatmap]);

  const layout = useMemo(() => {
    if (!shotChart) return {};
    const axes = courtAxes(shotChart.court);
    const base = { ...axes, dragmode: false, hovermode: 'closest', margin: { l: 8, r: 8, t: 8, b: 8 } };
    if (!isRadial) {
      const margin = 0.3;
      // リングを上にして、データの y が大きい側を左に表示する
      const flipped = {
        ...base,
        xaxis: { ...axes.xaxis, range: [...axes.xaxis.range].reverse() },
        yaxis: { ...axes.yaxis, range: [shotChart.court.half_court_length_m + margin, -shotBand(shotChart.court).depth - margin] },
      };
      const courtShapes = buildCourtShapes(shotChart.court);
      const bandShapes = buildShotBandShapes(shotChart.court);
      const bandLabels = buildShotBandAnnotations(shotChart.court);
      if (isHeatmap) {
        return {
          ...flipped,
          paper_bgcolor: HEAT_BACKGROUND,
          plot_bgcolor: HEAT_BACKGROUND,
          shapes: toWhiteLines(courtShapes),
          showlegend: false,
        };
      }
      if (isArea) {
        return {
          ...flipped,
          // 塗りの上にコートの線が見えるように、区分を先に描く
          shapes: [...buildAreaShapes(shotChart.court, shotChart.area_zones, showRadialColor), ...courtShapes],
          annotations: [...bandLabels, ...buildAreaAnnotations(shotChart.court, shotChart.area_zones)],
          showlegend: false,
        };
      }
      return {
        ...flipped,
        shapes: [...bandShapes, ...courtShapes],
        annotations: bandLabels,
        legend: { orientation: 'h', x: 0, y: 1, yanchor: 'bottom' },
      };
    }
    return {
      ...base,
      // リングを上にして表示する
      yaxis: { ...axes.yaxis, range: [...axes.yaxis.range].reverse() },
      shapes: [
        ...buildRadialShapes(shotChart.court, shotChart.radial_zones, showRadialColor),
        ...buildCourtShapes(shotChart.court),
      ],
      annotations: buildRadialAnnotations(shotChart.court, shotChart.radial_zones),
      showlegend: false,
    };
  }, [shotChart, isRadial, isArea, isHeatmap, showRadialColor]);

  if (!loadSummary) {
    return <EmptyState message="左のパネルの「PC のファイルを読み込む」で試合データを選んでください" />;
  }
  if (!shotChart) {
    return <EmptyState message="読み込み中…" />;
  }

  const { summary } = shotChart;
  return (
    <Flex direction="column" h="100%">
      <HStack justify="space-between" mb={2} flexWrap="wrap">
        <Text fontSize="sm" color="gray.600">
          シュート: {summary.located_attempts + (excludesLayups ? 0 : summary.layup_attempts)} 本
          {!excludesLayups && summary.layup_attempts > 0 && `（うちレイアップ ${summary.layup_attempts} 本は上の枠に表示）`}
          {excludesLayups && summary.layup_attempts > 0 && `（座標のないレイアップ ${summary.layup_attempts} 本は含みません）`}
          {summary.unlocated_attempts > 0 && `（座標のないシュート ${summary.unlocated_attempts} 本は含みません）`}
        </Text>
        <RadioGroup value={shotChartMode} onChange={setShotChartMode}>
          <HStack spacing={4} flexWrap="wrap">
            {MODES.map(({ value, label }) => (
              <Radio key={value} size="sm" value={value}>
                {label}
              </Radio>
            ))}
          </HStack>
        </RadioGroup>
      </HStack>
      <Flex flex="1" minH="300px" gap={4} direction={{ base: 'column', lg: 'row' }} overflowY={{ base: 'auto', lg: 'visible' }}>
        <Box flex="1" minW={0} minH="300px">
          {summary.located_attempts + summary.layup_attempts === 0 ? (
            <EmptyState message="条件に合うシュートがありません" />
          ) : (
            <BaseChart data={data} layout={layout} config={CHART_CONFIG} />
          )}
        </Box>
        {isRadial && <RadialPanel showColor={showRadialColor} onShowColorChange={setShowRadialColor} />}
        {isArea && <AreaPanel showColor={showRadialColor} onShowColorChange={setShowRadialColor} />}
        {isHeatmap && <HeatmapPanel />}
      </Flex>
    </Flex>
  );
};

export default ShotChart;
