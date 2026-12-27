import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LogicalRange,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import { History } from 'lucide-react';
import { calcQuantile } from '../engine/s5ProR4';
import type {
  PriceMode,
  SignalMarker,
  StockAnalysis,
  SubChartTab,
  Timeframe,
} from '../types/stock';

interface StockChartProps {
  analysis: StockAnalysis;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  priceMode: PriceMode;
  onPriceModeChange: (pm: PriceMode) => void;
  theme: 'light' | 'dark';
  focusDate: string | null;
  onClearFocusDate: () => void;
  onBacktestEntryDate: (entryDate: string) => void;
}

type RangePreset = '3M' | '6M' | '1Y' | '3Y' | '5Y' | 'ALL';

interface UnifiedBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  prevClose: number | null;
  volume: number;
  volMa5: number | null;
  ma1: number | null;
  ma2: number | null;
  ma3: number | null;
  dy: number | null; // percentage e.g. 4.97
  pb: number | null;
  peTtm: number | null;
  bondYield10y: number | null;
  dividendSpread: number | null;
  pbPct: number | null;
  dyPct: number | null;
  valTemp: number | null;
  macdDif: number | null;
  macdDea: number | null;
  macdHist: number | null;
}

interface HoveredInfo extends UnifiedBar {
  markers: SignalMarker[];
}

const SUB_TABS: Array<{ id: SubChartTab; label: string }> = [
  { id: 'dy', label: '股息率' },
  { id: 'pb', label: 'PB' },
  { id: 'spread', label: '股债利差' },
  { id: 'val_temp', label: '估值温度' },
  { id: 'pe', label: 'PE' },
  { id: 'macd', label: 'MACD' },
];

function fmtVolWan(lots: number): string {
  if (lots >= 10000) return `${(lots / 10000).toFixed(2)}万手`;
  return `${Math.round(lots)}手`;
}

export function StockChart({
  analysis,
  timeframe,
  onTimeframeChange,
  priceMode,
  onPriceModeChange,
  theme,
  focusDate,
  onClearFocusDate,
  onBacktestEntryDate,
}: StockChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const hoveredRef = useRef<HoveredInfo | null>(null);
  const handlesRef = useRef<{
    candle: ISeriesApi<'Candlestick'> | null;
    ma1: ISeriesApi<'Line'> | null;
    ma2: ISeriesApi<'Line'> | null;
    ma3: ISeriesApi<'Line'> | null;
    markersPlugin: ISeriesMarkersPluginApi<Time> | null;
    vol: ISeriesApi<'Histogram'> | null;
    volMa: ISeriesApi<'Line'> | null;
    subPrimary: ISeriesApi<'Line'> | ISeriesApi<'Histogram'> | null;
    subSecondary: ISeriesApi<'Line'> | null;
    subTertiary: ISeriesApi<'Line'> | null;
    subKind: SubChartTab | null;
  }>({
    candle: null,
    ma1: null,
    ma2: null,
    ma3: null,
    markersPlugin: null,
    vol: null,
    volMa: null,
    subPrimary: null,
    subSecondary: null,
    subTertiary: null,
    subKind: null,
  });
  const orderLinesRef = useRef<IPriceLine[]>([]);
  const subPriceLinesRef = useRef<IPriceLine[]>([]);
  const barByTimeRef = useRef<Map<string, UnifiedBar>>(new Map());
  const markersByDateRef = useRef<Map<string, SignalMarker[]>>(new Map());
  const stockMetaRef = useRef<{ code: string; timeframe: Timeframe }>({
    code: analysis.position.code,
    timeframe,
  });
  const savedRangeRef = useRef<{ key: string; range: LogicalRange } | null>(null);
  const lastDataMetaRef = useRef<{
    chart: IChartApi | null;
    key: string;
    len: number;
    firstTime: string;
    lastTime: string;
  }>({ chart: null, key: '', len: 0, firstTime: '', lastTime: '' });
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const wasDraggedRef = useRef(false);

  const [showMA, setShowMA] = useState(true);
  const [showOrderLines, setShowOrderLines] = useState(true);
  const [showSignals, setShowSignals] = useState(true);
  const [subTab, setSubTab] = useState<SubChartTab>('dy');
  const [subCollapsed, setSubCollapsed] = useState(false);
  const [rangePreset, setRangePreset] = useState<RangePreset>('6M');
  const [presetSeq, setPresetSeq] = useState(0);
  const [hovered, setHovered] = useState<HoveredInfo | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    stockCode: string;
    timeframe: Timeframe;
    x: number;
    y: number;
    bar: HoveredInfo;
  } | null>(null);

  useEffect(() => {
    hoveredRef.current = hovered;
  }, [hovered]);

  useEffect(() => {
    if (!contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('#chart-context-menu')) return;
      if (target?.closest('.chart-canvas-wrap')) return;
      setContextMenu(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [contextMenu]);

  const activeMarkers = useMemo(() => {
    if (timeframe === 'daily') return analysis.dailyMarkers;
    if (timeframe === 'monthly') return analysis.monthlyMarkers;
    return analysis.weeklyMarkers;
  }, [analysis.dailyMarkers, analysis.weeklyMarkers, analysis.monthlyMarkers, timeframe]);

  const markersByDate = useMemo(() => {
    const map = new Map<string, SignalMarker[]>();
    for (const m of activeMarkers) {
      const list = map.get(m.time) ?? [];
      list.push(m);
      map.set(m.time, list);
    }
    return map;
  }, [activeMarkers]);

  const seriesBars: UnifiedBar[] = useMemo(() => {
    if (timeframe === 'daily') {
      const useRaw = priceMode === 'raw';
      return analysis.dailyBars.map((b, idx) => {
        const offset = useRaw ? b.rawClose - b.close : 0;
        const prev = idx > 0 ? analysis.dailyBars[idx - 1] : null;
        return {
          time: b.time,
          open: useRaw ? b.rawOpen : b.open,
          high: useRaw ? b.rawHigh : b.high,
          low: useRaw ? b.rawLow : b.low,
          close: useRaw ? b.rawClose : b.close,
          prevClose: prev ? (useRaw ? prev.rawClose : prev.close) : null,
          volume: b.volume,
          volMa5: b.volMa5,
          ma1: b.ma20 !== null ? b.ma20 + offset : null,
          ma2: b.ma60 !== null ? b.ma60 + offset : null,
          ma3: b.ma120 !== null ? b.ma120 + offset : null,
          dy: b.dy > 0 ? b.dy * 100 : null,
          pb: b.pb,
          peTtm: b.peTtm,
          bondYield10y: b.bondYield10y,
          dividendSpread: b.dividendSpread,
          pbPct: b.pbPct,
          dyPct: b.dyPct,
          valTemp: b.valTemp,
          macdDif: b.macdDif,
          macdDea: b.macdDea,
          macdHist: b.macdHist,
        };
      });
    }
    const sourceBars = timeframe === 'monthly' ? analysis.monthlyBars : analysis.weeklyBars;
    return sourceBars.map((b, idx) => ({
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      prevClose: idx > 0 ? sourceBars[idx - 1].close : null,
      volume: b.volume,
      volMa5: b.volMa5,
      ma1: b.ma5,
      ma2: b.ma20,
      ma3: b.ma60,
      dy: b.dy !== null && b.dy > 0 ? b.dy * 100 : null,
      pb: b.pb,
      peTtm: b.peTtm,
      bondYield10y: b.bondYield10y,
      dividendSpread: b.dividendSpread,
      pbPct: b.pbPct,
      dyPct: b.dyPct,
      valTemp: b.valTemp,
      macdDif: b.macdDif,
      macdDea: b.macdDea,
      macdHist: b.macdHist,
    }));
  }, [analysis.dailyBars, analysis.weeklyBars, analysis.monthlyBars, timeframe, priceMode]);

  const quantiles = useMemo(() => {
    const pbs = seriesBars.map((b) => b.pb).filter((v): v is number => v !== null && v > 0);
    const pes = seriesBars.map((b) => b.peTtm).filter((v): v is number => v !== null && v > 0);
    const spreads = seriesBars.map((b) => b.dividendSpread).filter((v): v is number => v !== null);
    return {
      pb20: calcQuantile(pbs, 0.2),
      pb50: calcQuantile(pbs, 0.5),
      pb80: calcQuantile(pbs, 0.8),
      pbMin: pbs.length > 0 ? Math.min(...pbs) : null,
      pbMax: pbs.length > 0 ? Math.max(...pbs) : null,
      pe20: calcQuantile(pes, 0.2),
      pe50: calcQuantile(pes, 0.5),
      pe80: calcQuantile(pes, 0.8),
      spread50: calcQuantile(spreads, 0.5),
    };
  }, [seriesBars]);

  const hasSubData = useMemo(() => {
    switch (subTab) {
      case 'dy':
        return seriesBars.some((b) => b.dy !== null && b.dy > 0);
      case 'pb':
        return seriesBars.some((b) => b.pb !== null && b.pb > 0);
      case 'spread':
        return seriesBars.some((b) => b.dividendSpread !== null);
      case 'val_temp':
        return seriesBars.some((b) => b.valTemp !== null);
      case 'pe':
        return seriesBars.some((b) => b.peTtm !== null && b.peTtm > 0);
      case 'macd':
        return seriesBars.some((b) => b.macdDif !== null);
    }
  }, [seriesBars, subTab]);

  const latestInfo: HoveredInfo | null = useMemo(() => {
    if (seriesBars.length === 0) return null;
    const last = seriesBars[seriesBars.length - 1];
    return {
      ...last,
      markers: markersByDate.get(last.time) ?? [],
    };
  }, [seriesBars, markersByDate]);

  const showPane2 = !subCollapsed && hasSubData;
  const hasSeriesBars = seriesBars.length > 0;

  // Effect 1: Structural chart lifecycle (only rebuilds when layout/theme/subTab/timeframe changes, never on live quote poll or position edit)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !hasSeriesBars) return;

    const isDark = theme === 'dark';
    const upColor = isDark ? '#f25c54' : '#d63638';
    const downColor = isDark ? '#34b37a' : '#15803d';
    const sellColor = isDark ? '#60a5fa' : '#1d4ed8';
    const r4BuyColor = isDark ? '#2dd4bf' : '#0f766e';
    const gridColor = isDark ? '#1f2631' : '#eef1f5';
    const borderColor = isDark ? '#2b3442' : '#dde3ea';
    const textColor = isDark ? '#9aa6b8' : '#475569';
    const mutedLine = isDark ? '#94a3b8' : '#64748b';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#161b22' : '#ffffff' },
        textColor,
        fontFamily: "'Inter', 'Noto Sans SC', sans-serif",
        fontSize: 11,
        panes: {
          separatorColor: borderColor,
          separatorHoverColor: isDark ? '#475569' : '#94a3b8',
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { labelBackgroundColor: isDark ? '#334155' : '#0f172a' },
        horzLine: { labelBackgroundColor: isDark ? '#334155' : '#0f172a' },
      },
      rightPriceScale: {
        borderColor,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor,
        timeVisible: false,
        rightOffset: 8,
        barSpacing: timeframe === 'daily' ? 8 : 7,
      },
      localization: {
        locale: 'zh-CN',
      },
    });
    chartRef.current = chart;

    // Pane 0: Candlestick + 3 MA lines + Markers plugin
    const candleSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor,
        downColor,
        borderUpColor: upColor,
        borderDownColor: downColor,
        wickUpColor: upColor,
        wickDownColor: downColor,
        priceLineVisible: true,
        lastValueVisible: true,
      },
      0,
    );

    const ma1 = chart.addSeries(
      LineSeries,
      {
        color: '#d97706',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      },
      0,
    );
    const ma2 = chart.addSeries(
      LineSeries,
      {
        color: '#2563eb',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      },
      0,
    );
    const ma3 = chart.addSeries(
      LineSeries,
      {
        color: mutedLine,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      },
      0,
    );
    const markersPlugin = createSeriesMarkers(candleSeries, []);

    // Pane 1: Volume Histogram + 5-bar Volume MA
    const volFormatter = (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(0)}万` : `${Math.round(v)}`);
    const volSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: 'custom', formatter: volFormatter },
        priceLineVisible: false,
        lastValueVisible: false,
      },
      1,
    );
    const volMaLine = chart.addSeries(
      LineSeries,
      {
        color: '#d97706',
        lineWidth: 1,
        priceFormat: { type: 'custom', formatter: volFormatter },
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      },
      1,
    );

    // Pane 2: Switchable Dividend / Valuation / Technical Sub-Chart
    let subPrimary: ISeriesApi<'Line'> | ISeriesApi<'Histogram'> | null = null;
    let subSecondary: ISeriesApi<'Line'> | null = null;
    let subTertiary: ISeriesApi<'Line'> | null = null;

    if (showPane2) {
      if (subTab === 'dy') {
        subPrimary = chart.addSeries(
          LineSeries,
          {
            color: r4BuyColor,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            priceFormat: { type: 'custom', formatter: (v: number) => `${v.toFixed(2)}%` },
          },
          2,
        );
      } else if (subTab === 'pb') {
        subPrimary = chart.addSeries(
          LineSeries,
          {
            color: sellColor,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(2) },
          },
          2,
        );
      } else if (subTab === 'spread') {
        subPrimary = chart.addSeries(
          LineSeries,
          {
            color: r4BuyColor,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            priceFormat: {
              type: 'custom',
              formatter: (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`,
            },
          },
          2,
        );
        subSecondary = chart.addSeries(
          LineSeries,
          {
            color: mutedLine,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            priceFormat: { type: 'custom', formatter: (v: number) => `${v.toFixed(2)}%` },
          },
          2,
        );
      } else if (subTab === 'val_temp') {
        subPrimary = chart.addSeries(
          LineSeries,
          {
            color: '#d97706',
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            priceFormat: { type: 'custom', formatter: (v: number) => `${v.toFixed(0)}°` },
          },
          2,
        );
      } else if (subTab === 'pe') {
        subPrimary = chart.addSeries(
          LineSeries,
          {
            color: sellColor,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(1) },
          },
          2,
        );
      } else if (subTab === 'macd') {
        subPrimary = chart.addSeries(
          HistogramSeries,
          {
            priceLineVisible: false,
            lastValueVisible: false,
            priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(2) },
          },
          2,
        );
        subSecondary = chart.addSeries(
          LineSeries,
          {
            color: '#d97706',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: true,
            priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(2) },
          },
          2,
        );
        subTertiary = chart.addSeries(
          LineSeries,
          {
            color: sellColor,
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            priceFormat: { type: 'custom', formatter: (v: number) => v.toFixed(2) },
          },
          2,
        );
      }

      const panes = chart.panes();
      if (panes[0]) panes[0].setStretchFactor(0.57);
      if (panes[1]) panes[1].setStretchFactor(0.19);
      if (panes[2]) panes[2].setStretchFactor(0.24);
    } else {
      const panes = chart.panes();
      if (panes[0]) panes[0].setStretchFactor(0.75);
      if (panes[1]) panes[1].setStretchFactor(0.25);
    }

    handlesRef.current = {
      candle: candleSeries,
      ma1,
      ma2,
      ma3,
      markersPlugin,
      vol: volSeries,
      volMa: volMaLine,
      subPrimary,
      subSecondary,
      subTertiary,
      subKind: showPane2 ? subTab : null,
    };
    orderLinesRef.current = [];
    subPriceLinesRef.current = [];

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHovered(null);
        return;
      }
      const tStr = String(param.time);
      const b = barByTimeRef.current.get(tStr);
      if (!b) {
        setHovered(null);
        return;
      }
      setHovered({
        ...b,
        markers: markersByDateRef.current.get(b.time) ?? [],
      });
    });

    // Bar click -> pop up context menu (suppressed after touch/mouse drags to avoid mobile swipe misfires)
    chart.subscribeClick((param) => {
      if (wasDraggedRef.current) {
        wasDraggedRef.current = false;
        return;
      }
      if (!param.time || !param.point) {
        setContextMenu(null);
        return;
      }
      const tStr = String(param.time);
      const b = barByTimeRef.current.get(tStr);
      if (!b) {
        setContextMenu(null);
        return;
      }
      const menuW = 248;
      const menuH = 114;
      const x = Math.max(8, Math.min(param.point.x + 10, el.clientWidth - menuW - 8));
      const y = Math.max(8, Math.min(param.point.y + 10, el.clientHeight - menuH - 8));
      setContextMenu({
        stockCode: stockMetaRef.current.code,
        timeframe: stockMetaRef.current.timeframe,
        x,
        y,
        bar: {
          ...b,
          markers: markersByDateRef.current.get(b.time) ?? [],
        },
      });
    });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });
        }
      }
    });
    ro.observe(el);

    return () => {
      const currentRange = chart.timeScale().getVisibleLogicalRange();
      if (currentRange) {
        savedRangeRef.current = {
          key: `${stockMetaRef.current.code}|${stockMetaRef.current.timeframe}`,
          range: currentRange,
        };
      }
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      handlesRef.current = {
        candle: null,
        ma1: null,
        ma2: null,
        ma3: null,
        markersPlugin: null,
        vol: null,
        volMa: null,
        subPrimary: null,
        subSecondary: null,
        subTertiary: null,
        subKind: null,
      };
      orderLinesRef.current = [];
      subPriceLinesRef.current = [];
    };
  }, [theme, showPane2, subTab, timeframe, hasSeriesBars]);

  // Effect 2: Incremental K-line, Volume, MA, Markers, and Sub-Chart Data Sync (preserves zoom/pan!)
  useEffect(() => {
    const chart = chartRef.current;
    const h = handlesRef.current;
    if (!chart || !h.candle || !h.ma1 || !h.ma2 || !h.ma3 || !h.vol || !h.volMa || seriesBars.length === 0) {
      return;
    }

    const isDark = theme === 'dark';
    const buyColor = isDark ? '#f87171' : '#c81e1e';
    const sellColor = isDark ? '#60a5fa' : '#1d4ed8';
    const r4BuyColor = isDark ? '#2dd4bf' : '#0f766e';
    const r4SellColor = isDark ? '#fbbf24' : '#b45309';
    const mutedLine = isDark ? '#94a3b8' : '#64748b';

    barByTimeRef.current = new Map(seriesBars.map((b) => [b.time, b]));
    markersByDateRef.current = markersByDate;
    stockMetaRef.current = { code: analysis.position.code, timeframe };

    h.ma1.applyOptions({ visible: showMA });
    h.ma2.applyOptions({ visible: showMA, lineWidth: analysis.orderPlan.isBearMa60 ? 2 : 1 });
    h.ma3.applyOptions({ visible: showMA });

    const viewportKey = `${analysis.position.code}|${timeframe}`;
    const dataKey = `${viewportKey}|${priceMode}`;
    const firstTime = seriesBars[0].time;
    const lastBar = seriesBars[seriesBars.length - 1];
    const prevMeta = lastDataMetaRef.current;
    const canIncrementalUpdate =
      prevMeta.chart === chart &&
      prevMeta.key === dataKey &&
      prevMeta.firstTime === firstTime &&
      seriesBars.length >= prevMeta.len &&
      seriesBars.length - prevMeta.len <= 2 &&
      lastBar.time >= prevMeta.lastTime;

    const volColor = (b: UnifiedBar) =>
      b.close >= b.open
        ? isDark
          ? 'rgba(242, 92, 84, 0.55)'
          : 'rgba(214, 54, 56, 0.50)'
        : isDark
          ? 'rgba(52, 179, 122, 0.55)'
          : 'rgba(21, 128, 61, 0.50)';

    const macdHistColor = (v: number) =>
      v >= 0
        ? isDark
          ? 'rgba(242, 92, 84, 0.72)'
          : 'rgba(214, 54, 56, 0.65)'
        : isDark
          ? 'rgba(52, 179, 122, 0.72)'
          : 'rgba(21, 128, 61, 0.65)';

    if (canIncrementalUpdate && prevMeta.len > 0) {
      // Fast live-quote incremental update: zero chart flicker, zero viewport jump!
      const startIdx = Math.max(0, prevMeta.len - 1);
      for (let i = startIdx; i < seriesBars.length; i++) {
        const b = seriesBars[i];
        const t = b.time as Time;
        h.candle.update({ time: t, open: b.open, high: b.high, low: b.low, close: b.close });
        if (b.ma1 !== null) h.ma1.update({ time: t, value: b.ma1 });
        if (b.ma2 !== null) h.ma2.update({ time: t, value: b.ma2 });
        if (b.ma3 !== null) h.ma3.update({ time: t, value: b.ma3 });
        h.vol.update({ time: t, value: b.volume, color: volColor(b) });
        if (b.volMa5 !== null) h.volMa.update({ time: t, value: b.volMa5 });

        if (h.subPrimary && h.subKind) {
          if (h.subKind === 'dy' && b.dy !== null) {
            (h.subPrimary as ISeriesApi<'Line'>).update({ time: t, value: b.dy });
          } else if (h.subKind === 'pb' && b.pb !== null) {
            (h.subPrimary as ISeriesApi<'Line'>).update({ time: t, value: b.pb });
          } else if (h.subKind === 'spread') {
            if (b.dividendSpread !== null) {
              (h.subPrimary as ISeriesApi<'Line'>).update({ time: t, value: b.dividendSpread });
            }
            if (h.subSecondary && b.bondYield10y !== null) {
              h.subSecondary.update({ time: t, value: b.bondYield10y });
            }
          } else if (h.subKind === 'val_temp' && b.valTemp !== null) {
            (h.subPrimary as ISeriesApi<'Line'>).update({ time: t, value: b.valTemp });
          } else if (h.subKind === 'pe' && b.peTtm !== null) {
            (h.subPrimary as ISeriesApi<'Line'>).update({ time: t, value: b.peTtm });
          } else if (h.subKind === 'macd') {
            if (b.macdHist !== null) {
              (h.subPrimary as ISeriesApi<'Histogram'>).update({
                time: t,
                value: b.macdHist,
                color: macdHistColor(b.macdHist),
              });
            }
            if (h.subSecondary && b.macdDif !== null) {
              h.subSecondary.update({ time: t, value: b.macdDif });
            }
            if (h.subTertiary && b.macdDea !== null) {
              h.subTertiary.update({ time: t, value: b.macdDea });
            }
          }
        }
      }
    } else {
      // Full series population (initial load, stock/timeframe/priceMode change, or structural rebuild)
      const prevSameViewport =
        prevMeta.chart === chart && prevMeta.key.startsWith(`${viewportKey}|`)
          ? chart.timeScale().getVisibleLogicalRange()
          : null;

      h.candle.setData(
        seriesBars.map((b) => ({
          time: b.time as Time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        })),
      );
      h.ma1.setData(
        seriesBars
          .filter((b) => b.ma1 !== null)
          .map((b) => ({ time: b.time as Time, value: b.ma1 as number })),
      );
      h.ma2.setData(
        seriesBars
          .filter((b) => b.ma2 !== null)
          .map((b) => ({ time: b.time as Time, value: b.ma2 as number })),
      );
      h.ma3.setData(
        seriesBars
          .filter((b) => b.ma3 !== null)
          .map((b) => ({ time: b.time as Time, value: b.ma3 as number })),
      );
      h.vol.setData(
        seriesBars.map((b) => ({
          time: b.time as Time,
          value: b.volume,
          color: volColor(b),
        })),
      );
      h.volMa.setData(
        seriesBars
          .filter((b) => b.volMa5 !== null)
          .map((b) => ({ time: b.time as Time, value: b.volMa5 as number })),
      );

      if (h.subPrimary && h.subKind) {
        for (const ln of subPriceLinesRef.current) {
          h.subPrimary.removePriceLine(ln);
        }
        subPriceLinesRef.current = [];

        if (h.subKind === 'dy') {
          const dySeries = h.subPrimary as ISeriesApi<'Line'>;
          dySeries.setData(
            seriesBars
              .filter((b) => b.dy !== null)
              .map((b) => ({ time: b.time as Time, value: b.dy as number })),
          );
          subPriceLinesRef.current.push(
            dySeries.createPriceLine({
              price: 5.0,
              color: r4BuyColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
              title: 'R4 加底仓 5.0%',
            }),
            dySeries.createPriceLine({
              price: 4.0,
              color: mutedLine,
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: false,
              title: 'L3/L4 门控 4.0%',
            }),
            dySeries.createPriceLine({
              price: 3.2,
              color: r4SellColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
              title: 'R4 减底仓 3.2%',
            }),
          );
        } else if (h.subKind === 'pb') {
          const pbSeries = h.subPrimary as ISeriesApi<'Line'>;
          pbSeries.setData(
            seriesBars
              .filter((b) => b.pb !== null)
              .map((b) => ({ time: b.time as Time, value: b.pb as number })),
          );
          if (quantiles.pb20 !== null) {
            subPriceLinesRef.current.push(
              pbSeries.createPriceLine({
                price: quantiles.pb20,
                color: r4BuyColor,
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: false,
                title: `20%低估 ${quantiles.pb20.toFixed(2)}`,
              }),
            );
          }
          if (quantiles.pb50 !== null) {
            subPriceLinesRef.current.push(
              pbSeries.createPriceLine({
                price: quantiles.pb50,
                color: mutedLine,
                lineWidth: 1,
                lineStyle: LineStyle.Dotted,
                axisLabelVisible: false,
                title: `中位 ${quantiles.pb50.toFixed(2)}`,
              }),
            );
          }
          if (quantiles.pb80 !== null) {
            subPriceLinesRef.current.push(
              pbSeries.createPriceLine({
                price: quantiles.pb80,
                color: r4SellColor,
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: false,
                title: `80%偏贵 ${quantiles.pb80.toFixed(2)}`,
              }),
            );
          }
          if (
            quantiles.pbMin !== null &&
            quantiles.pbMax !== null &&
            quantiles.pbMin < 1.0 &&
            quantiles.pbMax > 1.0
          ) {
            subPriceLinesRef.current.push(
              pbSeries.createPriceLine({
                price: 1.0,
                color: buyColor,
                lineWidth: 1,
                lineStyle: LineStyle.SparseDotted,
                axisLabelVisible: false,
                title: 'PB=1.0 破净线',
              }),
            );
          }
        } else if (h.subKind === 'spread') {
          const spreadSeries = h.subPrimary as ISeriesApi<'Line'>;
          spreadSeries.setData(
            seriesBars
              .filter((b) => b.dividendSpread !== null)
              .map((b) => ({ time: b.time as Time, value: b.dividendSpread as number })),
          );
          if (h.subSecondary) {
            h.subSecondary.setData(
              seriesBars
                .filter((b) => b.bondYield10y !== null)
                .map((b) => ({ time: b.time as Time, value: b.bondYield10y as number })),
            );
          }
          subPriceLinesRef.current.push(
            spreadSeries.createPriceLine({
              price: 3.0,
              color: r4BuyColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
              title: '+3.0% 黄金性价比',
            }),
            spreadSeries.createPriceLine({
              price: 2.0,
              color: r4SellColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: false,
              title: '+2.0% 红利基准线',
            }),
          );
        } else if (h.subKind === 'val_temp') {
          const tempSeries = h.subPrimary as ISeriesApi<'Line'>;
          tempSeries.setData(
            seriesBars
              .filter((b) => b.valTemp !== null)
              .map((b) => ({ time: b.time as Time, value: b.valTemp as number })),
          );
          subPriceLinesRef.current.push(
            tempSeries.createPriceLine({
              price: 25,
              color: r4BuyColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
              title: '25° 低估便宜区',
            }),
            tempSeries.createPriceLine({
              price: 50,
              color: mutedLine,
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: false,
              title: '50° 中枢',
            }),
            tempSeries.createPriceLine({
              price: 75,
              color: r4SellColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
              title: '75° 偏贵警惕区',
            }),
          );
        } else if (h.subKind === 'pe') {
          const peSeries = h.subPrimary as ISeriesApi<'Line'>;
          peSeries.setData(
            seriesBars
              .filter((b) => b.peTtm !== null)
              .map((b) => ({ time: b.time as Time, value: b.peTtm as number })),
          );
          if (quantiles.pe20 !== null) {
            subPriceLinesRef.current.push(
              peSeries.createPriceLine({
                price: quantiles.pe20,
                color: r4BuyColor,
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: false,
                title: `20%低估 ${quantiles.pe20.toFixed(1)}`,
              }),
            );
          }
          if (quantiles.pe50 !== null) {
            subPriceLinesRef.current.push(
              peSeries.createPriceLine({
                price: quantiles.pe50,
                color: mutedLine,
                lineWidth: 1,
                lineStyle: LineStyle.Dotted,
                axisLabelVisible: false,
                title: `中位 ${quantiles.pe50.toFixed(1)}`,
              }),
            );
          }
          if (quantiles.pe80 !== null) {
            subPriceLinesRef.current.push(
              peSeries.createPriceLine({
                price: quantiles.pe80,
                color: r4SellColor,
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: false,
                title: `80%偏贵 ${quantiles.pe80.toFixed(1)}`,
              }),
            );
          }
        } else if (h.subKind === 'macd') {
          (h.subPrimary as ISeriesApi<'Histogram'>).setData(
            seriesBars
              .filter((b) => b.macdHist !== null)
              .map((b) => ({
                time: b.time as Time,
                value: b.macdHist as number,
                color: macdHistColor(b.macdHist as number),
              })),
          );
          if (h.subSecondary) {
            h.subSecondary.setData(
              seriesBars
                .filter((b) => b.macdDif !== null)
                .map((b) => ({ time: b.time as Time, value: b.macdDif as number })),
            );
          }
          if (h.subTertiary) {
            h.subTertiary.setData(
              seriesBars
                .filter((b) => b.macdDea !== null)
                .map((b) => ({ time: b.time as Time, value: b.macdDea as number })),
            );
          }
        }
      }

      // Restore user zoom/pan when rebuilding for the SAME stock+timeframe (e.g. subTab/theme/priceMode switch)
      const restoreRange =
        prevSameViewport ??
        (savedRangeRef.current?.key === viewportKey ? savedRangeRef.current.range : null);
      if (restoreRange) {
        chart.timeScale().setVisibleLogicalRange(restoreRange);
      } else {
        const total = seriesBars.length;
        const countMap: Record<RangePreset, number> =
          timeframe === 'daily'
            ? { '3M': 66, '6M': 132, '1Y': 250, '3Y': total, '5Y': total, ALL: total }
            : timeframe === 'weekly'
              ? { '3M': 26, '6M': 52, '1Y': 104, '3Y': 156, '5Y': 260, ALL: total }
              : { '3M': 60, '6M': 60, '1Y': 12, '3Y': 36, '5Y': 60, ALL: total };
        const showBars = Math.min(total, countMap[rangePreset]);
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, total - showBars),
          to: total + 6,
        });
      }
      savedRangeRef.current = null;
    }

    lastDataMetaRef.current = {
      chart,
      key: dataKey,
      len: seriesBars.length,
      firstTime,
      lastTime: lastBar.time,
    };

    // Update Historical B/S Signal Markers in-place
    if (h.markersPlugin) {
      if (showSignals && activeMarkers.length > 0) {
        const sorted = [...activeMarkers].sort((a, b) => a.time.localeCompare(b.time));
        const lcMarkers: SeriesMarker<Time>[] = sorted.map((m) => {
          if (m.kind === 'B_S5') {
            return {
              time: m.time as Time,
              position: 'belowBar',
              shape: 'arrowUp',
              color: buyColor,
              text: m.shortLabel,
              size: 1.15,
            };
          }
          if (m.kind === 'S_S5') {
            return {
              time: m.time as Time,
              position: 'aboveBar',
              shape: 'arrowDown',
              color: sellColor,
              text: m.shortLabel,
              size: 1.15,
            };
          }
          if (m.kind === 'B_R4') {
            return {
              time: m.time as Time,
              position: 'belowBar',
              shape: 'circle',
              color: r4BuyColor,
              text: m.shortLabel,
              size: 1.1,
            };
          }
          return {
            time: m.time as Time,
            position: 'aboveBar',
            shape: 'square',
            color: r4SellColor,
            text: m.shortLabel,
            size: 1.1,
          };
        });
        h.markersPlugin.setMarkers(lcMarkers);
      } else {
        h.markersPlugin.setMarkers([]);
      }
    }
  }, [
    seriesBars,
    activeMarkers,
    markersByDate,
    quantiles,
    showMA,
    showSignals,
    analysis.orderPlan.isBearMa60,
    analysis.position.code,
    timeframe,
    priceMode,
    theme,
    showPane2,
    subTab,
    rangePreset,
  ]);

  // Effect 3: Live S5-Pro Horizontal Order Lines (L1~L4, T-Cost, Take-Profit S / Preview S, R4 Sell) — zero viewport reset!
  useEffect(() => {
    const candleSeries = handlesRef.current.candle;
    if (!candleSeries) return;

    for (const ln of orderLinesRef.current) {
      candleSeries.removePriceLine(ln);
    }
    orderLinesRef.current = [];

    if (!showOrderLines) return;

    const isDark = theme === 'dark';
    const buyColor = isDark ? '#f87171' : '#c81e1e';
    const sellColor = isDark ? '#60a5fa' : '#1d4ed8';
    const r4SellColor = isDark ? '#fbbf24' : '#b45309';

    const plan = analysis.orderPlan;
    const pos = analysis.position;

    plan.levels.forEach((lv, idx) => {
      const tierNum = idx + 1;
      const isNext = pos.tier === idx && tierNum <= plan.maxTier;
      const isBlocked = tierNum > plan.maxTier;
      const isFilled = idx < pos.tier;
      if (isFilled) return;

      orderLinesRef.current.push(
        candleSeries.createPriceLine({
          price: lv,
          color: isBlocked
            ? isDark
              ? '#475569'
              : '#94a3b8'
            : isNext
              ? buyColor
              : isDark
                ? 'rgba(248, 113, 113, 0.55)'
                : 'rgba(200, 30, 30, 0.45)',
          lineWidth: isNext ? 2 : 1,
          lineStyle: isNext ? LineStyle.Dashed : LineStyle.Dotted,
          axisLabelVisible: true,
          title: isBlocked ? `L${tierNum} (DY<4%禁)` : isNext ? `▶ B-L${tierNum}` : `L${tierNum}`,
        }),
      );
    });

    if (pos.tShares > 0 && pos.tAvgCost > 0) {
      orderLinesRef.current.push(
        candleSeries.createPriceLine({
          price: pos.tAvgCost,
          color: isDark ? '#cbd5e1' : '#334155',
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          axisLabelVisible: true,
          title: 'T仓均价',
        }),
      );
    }

    if (plan.nextSell) {
      orderLinesRef.current.push(
        candleSeries.createPriceLine({
          price: plan.nextSell.price,
          color: sellColor,
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `▶ S止盈 (+${(plan.nextSell.tpRate * 100).toFixed(0)}%)`,
        }),
      );
    } else if (plan.previewSellPrice !== null) {
      const tpPct = (plan.previewSellTpRate * 100).toFixed(0);
      orderLinesRef.current.push(
        candleSeries.createPriceLine({
          price: plan.previewSellPrice,
          color: isDark ? 'rgba(96, 165, 250, 0.58)' : 'rgba(29, 78, 216, 0.48)',
          axisLabelColor: isDark ? '#1e3a5f' : '#dbeafe',
          axisLabelTextColor: isDark ? '#93c5fd' : '#1d4ed8',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `预S (L1+${tpPct}%)`,
        }),
      );
    }

    if (plan.r4SellPrice !== null) {
      const isOverheated = plan.r4Zone === 'overheated';
      orderLinesRef.current.push(
        candleSeries.createPriceLine({
          price: plan.r4SellPrice,
          color: isOverheated
            ? r4SellColor
            : isDark
              ? 'rgba(251, 191, 36, 0.62)'
              : 'rgba(180, 83, 9, 0.52)',
          axisLabelColor: isOverheated ? r4SellColor : isDark ? '#451a03' : '#fef3c7',
          axisLabelTextColor: isOverheated ? '#ffffff' : isDark ? '#fcd34d' : '#92400e',
          lineWidth: isOverheated ? 2 : 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: isOverheated ? '▶ S·R4 减底仓' : 'S·R4 (DY<3.2%)',
        }),
      );
    }
  }, [showOrderLines, analysis.orderPlan, analysis.position, theme, showPane2, subTab, timeframe, hasSeriesBars]);

  // Effect 4: Explicit user click on a range preset button (3M / 6M / 1Y / 3Y / 5Y / ALL)
  useEffect(() => {
    if (presetSeq === 0 || !chartRef.current || seriesBars.length === 0) return;
    const total = seriesBars.length;
    const countMap: Record<RangePreset, number> =
      timeframe === 'daily'
        ? { '3M': 66, '6M': 132, '1Y': 250, '3Y': total, '5Y': total, ALL: total }
        : timeframe === 'weekly'
          ? { '3M': 26, '6M': 52, '1Y': 104, '3Y': 156, '5Y': 260, ALL: total }
          : { '3M': 60, '6M': 60, '1Y': 12, '3Y': 36, '5Y': 60, ALL: total };
    const showBars = Math.min(total, countMap[rangePreset]);
    chartRef.current.timeScale().setVisibleLogicalRange({
      from: Math.max(0, total - showBars),
      to: total + 6,
    });
  }, [presetSeq, rangePreset, seriesBars.length, timeframe]);

  // Smoothly scroll chart to focused B/S signal date
  useEffect(() => {
    if (!focusDate || !chartRef.current || seriesBars.length === 0) return;
    const idx = seriesBars.findIndex((b) => b.time >= focusDate);
    if (idx >= 0) {
      const span = timeframe === 'daily' ? 45 : timeframe === 'weekly' ? 24 : 12;
      chartRef.current.timeScale().setVisibleLogicalRange({
        from: Math.max(0, idx - span),
        to: Math.min(seriesBars.length + 5, idx + span),
      });
    }
    onClearFocusDate();
  }, [focusDate, seriesBars, timeframe, onClearFocusDate]);

  const info = hovered ?? latestInfo;
  const chgPct =
    info && info.prevClose && info.prevClose > 0
      ? ((info.close - info.prevClose) / info.prevClose) * 100
      : null;

  const maLabels = timeframe === 'daily' ? ['MA20', 'MA60', 'MA120'] : ['MA5', 'MA20', 'MA60'];
  const activeCallout = info?.markers[0] ?? null;

  // Compact badge values for each bottom tab using latest bar
  const getTabBadge = (tab: SubChartTab): string | null => {
    if (!latestInfo) return null;
    switch (tab) {
      case 'dy':
        return latestInfo.dy !== null ? `${latestInfo.dy.toFixed(2)}%` : null;
      case 'pb':
        return latestInfo.pb !== null ? latestInfo.pb.toFixed(2) : null;
      case 'spread':
        return latestInfo.dividendSpread !== null
          ? `${latestInfo.dividendSpread >= 0 ? '+' : ''}${latestInfo.dividendSpread.toFixed(2)}%`
          : null;
      case 'val_temp':
        return latestInfo.valTemp !== null ? `${latestInfo.valTemp.toFixed(0)}°` : null;
      case 'pe':
        return latestInfo.peTtm !== null ? latestInfo.peTtm.toFixed(1) : null;
      case 'macd':
        return latestInfo.macdHist !== null
          ? `${latestInfo.macdHist >= 0 ? '+' : ''}${latestInfo.macdHist.toFixed(2)}`
          : null;
    }
  };

  // Bottom readout summary for active sub-chart
  const subMetaText = useMemo(() => {
    if (!info) return '';
    switch (subTab) {
      case 'dy':
        return info.dy !== null
          ? `TTM股息率 ${info.dy.toFixed(2)}%${info.dyPct !== null ? ` · 近3年分位 ${(info.dyPct * 100).toFixed(1)}%` : ''} · R4 阈值：≥5.0% 加底仓 / 4.0% 深层门控 / <3.2% 减底仓`
          : '暂无历史股息率数据';
      case 'pb':
        return info.pb !== null
          ? `市净率 PB ${info.pb.toFixed(2)}${info.pbPct !== null ? ` · 近3年分位 ${(info.pbPct * 100).toFixed(1)}%` : ''}${quantiles.pb20 !== null && quantiles.pb50 !== null && quantiles.pb80 !== null ? ` · 20%/50%/80%分位线: ${quantiles.pb20.toFixed(2)} / ${quantiles.pb50.toFixed(2)} / ${quantiles.pb80.toFixed(2)}` : ''}`
          : '该标的暂无历史 PB 数据';
      case 'spread':
        return info.dividendSpread !== null
          ? `红利股债利差 ${info.dividendSpread >= 0 ? '+' : ''}${info.dividendSpread.toFixed(2)}%（股息率 ${info.dy?.toFixed(2) ?? '--'}% − 中国10年国债 ${info.bondYield10y?.toFixed(2) ?? '--'}%）· 灰虚线为10Y国债收益率，利差越高类债性价比越强`
          : '暂无股债利差数据';
      case 'val_temp':
        return info.valTemp !== null
          ? `综合估值温度 ${info.valTemp.toFixed(1)}°（50% PB分位${info.pbPct !== null ? ` ${(info.pbPct * 100).toFixed(1)}%` : ''} + 50% 反向股息率分位${info.dyPct !== null ? ` ${((1 - info.dyPct) * 100).toFixed(1)}%` : ''}）· <25° 极便宜 / >75° 偏贵`
          : '数据窗口不足，暂无法计算综合估值温度';
      case 'pe':
        return info.peTtm !== null
          ? `滚动市盈率 PE-TTM ${info.peTtm.toFixed(1)}${quantiles.pe20 !== null && quantiles.pe50 !== null && quantiles.pe80 !== null ? ` · 20%/50%/80%分位线: ${quantiles.pe20.toFixed(1)} / ${quantiles.pe50.toFixed(1)} / ${quantiles.pe80.toFixed(1)}` : ''}`
          : '该标的暂无历史 PE-TTM 数据';
      case 'macd':
        return info.macdDif !== null && info.macdDea !== null && info.macdHist !== null
          ? `MACD(12,26,9) · DIF ${info.macdDif.toFixed(2)} · DEA ${info.macdDea.toFixed(2)} · 柱 ${info.macdHist >= 0 ? '+' : ''}${info.macdHist.toFixed(2)}（可辅助确认 S5-Pro 深坑底背离）`
          : 'MACD 计算中';
    }
  }, [info, subTab, quantiles]);

  return (
    <div className="panel">
      {/* Toolbar */}
      <div className="chart-toolbar">
        <div className="toolbar-group">
          <div className="segmented" role="tablist" aria-label="周期切换">
            <button
              id="btn-tf-intraday"
              type="button"
              className="seg-btn"
              onClick={() => onTimeframeChange('intraday')}
            >
              分时
            </button>
            <button
              id="btn-tf-intraday5d"
              type="button"
              className="seg-btn"
              onClick={() => onTimeframeChange('intraday5d')}
            >
              5日
            </button>
            <button
              id="btn-tf-daily"
              type="button"
              className={`seg-btn ${timeframe === 'daily' ? 'active' : ''}`}
              onClick={() => onTimeframeChange('daily')}
            >
              日线
            </button>
            <button
              id="btn-tf-weekly"
              type="button"
              className={`seg-btn ${timeframe === 'weekly' ? 'active' : ''}`}
              onClick={() => onTimeframeChange('weekly')}
            >
              周线
            </button>
            <button
              id="btn-tf-monthly"
              type="button"
              className={`seg-btn ${timeframe === 'monthly' ? 'active' : ''}`}
              onClick={() => onTimeframeChange('monthly')}
            >
              月线
            </button>
          </div>

          {timeframe === 'daily' && (
            <div className="segmented" role="tablist" aria-label="复权方式">
              <button
                id="btn-adj-qfq"
                type="button"
                className={`seg-btn ${priceMode === 'qfq' ? 'active' : ''}`}
                onClick={() => onPriceModeChange('qfq')}
              >
                前复权
              </button>
              <button
                id="btn-adj-raw"
                type="button"
                className={`seg-btn ${priceMode === 'raw' ? 'active' : ''}`}
                onClick={() => onPriceModeChange('raw')}
              >
                未复权
              </button>
            </div>
          )}

          <div className="segmented" aria-label="时间跨度">
            {(timeframe === 'monthly'
              ? (['1Y', '3Y', '5Y', 'ALL'] as RangePreset[])
              : (['3M', '6M', '1Y', 'ALL'] as RangePreset[])
            ).map((preset) => {
              const activePreset: RangePreset =
                timeframe === 'monthly'
                  ? rangePreset === '3M' || rangePreset === '6M'
                    ? '5Y'
                    : rangePreset
                  : rangePreset === '3Y' || rangePreset === '5Y'
                    ? '6M'
                    : rangePreset;
              return (
                <button
                  key={preset}
                  type="button"
                  className={`seg-btn ${activePreset === preset ? 'active' : ''}`}
                  onClick={() => {
                    setRangePreset(preset);
                    setPresetSeq((n) => n + 1);
                  }}
                >
                  {preset === 'ALL' ? '全部' : preset}
                </button>
              );
            })}
          </div>
        </div>

        <div className="toolbar-group">
          <button
            id="toggle-ma"
            type="button"
            className={`toggle-chip ${showMA ? 'active' : ''}`}
            onClick={() => setShowMA((v) => !v)}
          >
            均线
          </button>
          <button
            id="toggle-orders"
            type="button"
            className={`toggle-chip ${showOrderLines ? 'active' : ''}`}
            onClick={() => setShowOrderLines((v) => !v)}
          >
            挂单线 L1~L4/S
          </button>
          <button
            id="toggle-signals"
            type="button"
            className={`toggle-chip ${showSignals ? 'active' : ''}`}
            onClick={() => setShowSignals((v) => !v)}
          >
            历史 B/S 点位
          </button>
        </div>
      </div>

      {/* Fixed-height 2-row Legend: Row 1 OHLCV; Row 2 MA + Sub-indicator (always visible, zero shift) */}
      <div className="legend-stack">
        <div className="legend-bar mono">
          {info ? (
            <>
              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{info.time}</span>
              <span>开 {info.open.toFixed(2)}</span>
              <span>高 {info.high.toFixed(2)}</span>
              <span>低 {info.low.toFixed(2)}</span>
              <span className={chgPct !== null ? (chgPct > 0 ? 'up' : chgPct < 0 ? 'down' : 'flat') : ''}>
                收 {info.close.toFixed(2)}
                {chgPct !== null && ` (${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)`}
              </span>
              <span>量 {fmtVolWan(info.volume)}</span>
            </>
          ) : (
            <span>移动光标查看 K 线、成交量与策略信号详情</span>
          )}
        </div>

        <div id="legend-indicator-row" className="legend-sub-row indicator-row mono">
          {info ? (
            <>
              {showMA && (
                <>
                  <span className="legend-item" style={{ color: '#d97706' }}>
                    <span className="legend-dot" style={{ background: '#d97706' }} />
                    {maLabels[0]} {info.ma1 !== null ? info.ma1.toFixed(2) : '--'}
                  </span>
                  <span className="legend-item" style={{ color: '#2563eb' }}>
                    <span className="legend-dot" style={{ background: '#2563eb' }} />
                    {maLabels[1]} {info.ma2 !== null ? info.ma2.toFixed(2) : '--'}
                  </span>
                  <span className="legend-item" style={{ color: 'var(--text-muted)' }}>
                    <span className="legend-dot" style={{ background: 'var(--text-muted)' }} />
                    {maLabels[2]} {info.ma3 !== null ? info.ma3.toFixed(2) : '--'}
                  </span>
                </>
              )}
              {subTab === 'dy' && info.dy !== null && (
                <span style={{ color: 'var(--r4-buy-color)', fontWeight: 600 }}>
                  TTM股息率 {info.dy.toFixed(2)}%
                </span>
              )}
              {subTab === 'pb' && info.pb !== null && (
                <span style={{ color: 'var(--sell-color)', fontWeight: 600 }}>
                  PB {info.pb.toFixed(2)}
                  {info.pbPct !== null ? ` (分位 ${(info.pbPct * 100).toFixed(0)}%)` : ''}
                </span>
              )}
              {subTab === 'spread' && info.dividendSpread !== null && (
                <span style={{ color: 'var(--r4-buy-color)', fontWeight: 600 }}>
                  股债利差 {info.dividendSpread >= 0 ? '+' : ''}
                  {info.dividendSpread.toFixed(2)}% (10Y国债 {info.bondYield10y?.toFixed(2)}%)
                </span>
              )}
              {subTab === 'val_temp' && info.valTemp !== null && (
                <span style={{ color: '#d97706', fontWeight: 600 }}>
                  估值温度 {info.valTemp.toFixed(1)}°
                </span>
              )}
              {subTab === 'pe' && info.peTtm !== null && (
                <span style={{ color: 'var(--sell-color)', fontWeight: 600 }}>
                  PE-TTM {info.peTtm.toFixed(1)}
                </span>
              )}
              {subTab === 'macd' &&
                info.macdDif !== null &&
                info.macdDea !== null &&
                info.macdHist !== null && (
                  <span style={{ color: '#d97706', fontWeight: 600 }}>
                    DIF {info.macdDif.toFixed(2)} · DEA {info.macdDea.toFixed(2)} · MACD{' '}
                    {info.macdHist >= 0 ? '+' : ''}
                    {info.macdHist.toFixed(2)}
                  </span>
                )}
            </>
          ) : (
            <span>—</span>
          )}
        </div>
      </div>

      {/* Multi-pane Lightweight Chart Canvas with floating B/S signal overlay & bar-click context menu */}
      <div
        className={`chart-canvas-wrap ${!showPane2 ? 'compact' : ''}`}
        onPointerDown={(e) => {
          pointerStartRef.current = { x: e.clientX, y: e.clientY };
          wasDraggedRef.current = false;
        }}
        onPointerMove={(e) => {
          const st = pointerStartRef.current;
          if (!st) return;
          if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 8) {
            wasDraggedRef.current = true;
          }
        }}
        onPointerUp={() => {
          pointerStartRef.current = null;
        }}
        onContextMenu={(e) => {
          const bar = hoveredRef.current;
          const el = containerRef.current;
          if (!bar || !el) return;
          e.preventDefault();
          const rect = el.getBoundingClientRect();
          const menuW = 248;
          const menuH = 114;
          const x = Math.max(8, Math.min(e.clientX - rect.left + 8, rect.width - menuW - 8));
          const y = Math.max(8, Math.min(e.clientY - rect.top + 8, rect.height - menuH - 8));
          setContextMenu({
            stockCode: analysis.position.code,
            timeframe,
            x,
            y,
            bar,
          });
        }}
      >
        {activeCallout && (
          <div
            id="legend-signal-overlay"
            className={`signal-floating-overlay ${
              activeCallout.kind === 'B_S5'
                ? 'buy'
                : activeCallout.kind === 'S_S5'
                  ? 'sell'
                  : activeCallout.kind === 'B_R4'
                    ? 'r4-buy'
                    : 'r4-sell'
            }`}
            title={`${activeCallout.shortLabel} · ${activeCallout.title} · ${activeCallout.detail}`}
          >
            <strong className="mono" style={{ flexShrink: 0 }}>
              {activeCallout.shortLabel}
            </strong>
            <span style={{ fontWeight: 600, flexShrink: 0 }}>{activeCallout.title}</span>
            <span style={{ flexShrink: 0 }}>·</span>
            <span className="signal-detail-text">{activeCallout.detail}</span>
          </div>
        )}

        {contextMenu &&
          contextMenu.stockCode === analysis.position.code &&
          contextMenu.timeframe === timeframe && (
            <div
              id="chart-context-menu"
              className="chart-context-menu"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              role="menu"
              aria-label="K线操作菜单"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="chart-ctx-header mono">
                <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                  {timeframe === 'monthly' ? contextMenu.bar.time.slice(0, 7) : contextMenu.bar.time}
                  {timeframe === 'weekly' ? ' 周线' : timeframe === 'monthly' ? ' 月线' : ''}
                </span>
                <span>收 {contextMenu.bar.close.toFixed(2)}</span>
                {contextMenu.bar.dy !== null && (
                  <span style={{ color: 'var(--r4-buy-color)' }}>
                    息 {contextMenu.bar.dy.toFixed(2)}%
                  </span>
                )}
              </div>

              <div className="chart-ctx-list">
                <button
                  id="btn-ctx-backtest"
                  type="button"
                  role="menuitem"
                  className="chart-ctx-item"
                  onClick={() => {
                    const dt = contextMenu.bar.time;
                    setContextMenu(null);
                    onBacktestEntryDate(dt);
                  }}
                >
                  <History size={14} className="chart-ctx-icon" />
                  <span className="chart-ctx-text">
                    <strong>回测买点</strong>
                    <small>以此日建底仓，按策略交易至今日</small>
                  </span>
                </button>
              </div>
            </div>
          )}

        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      </div>

      {/* Graceful notice when a stock/ETF lacks data for the selected valuation tab */}
      {!subCollapsed && !hasSubData && (
        <div className="subchart-empty-banner">
          当前标的暂无「{SUB_TABS.find((t) => t.id === subTab)?.label}」历史数据（如 ETF 或次新股），可点击下方页签切换至 MACD 或其他指标。
        </div>
      )}

      {/* Bottom Sub-Chart Indicator Tab Strip (放在副图下方) */}
      <div className="subchart-footer">
        <div className="subchart-tabbar">
          <div className="subchart-tabs" role="tablist" aria-label="副图指标页签">
            {SUB_TABS.map((tab) => {
              const badgeVal = getTabBadge(tab.id);
              const isActive = !subCollapsed && subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`subtab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`subchart-tab ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setSubTab(tab.id);
                    setSubCollapsed(false);
                  }}
                >
                  <span>{tab.label}</span>
                  {badgeVal && <span className="subchart-tab-val">{badgeVal}</span>}
                </button>
              );
            })}
          </div>

          <button
            id="btn-toggle-subchart"
            type="button"
            className="btn btn-sm"
            onClick={() => setSubCollapsed((v) => !v)}
            title={subCollapsed ? '展开副图面板' : '收起副图面板'}
          >
            {subCollapsed ? '展开' : '收起'}
          </button>
        </div>

        <div className="subchart-meta mono">
          <span>{!subCollapsed && subMetaText ? subMetaText : '点击任意 K 线或成交量柱，可弹出「回测买点」菜单'}</span>
          {!subCollapsed && subMetaText && (
            <span style={{ color: 'var(--text-faint)' }}>点击 K 线/量柱可回测买点</span>
          )}
        </div>

        {showOrderLines && (
          <div id="kline-sell-status-bar" className="intraday-line-status-row">
            {analysis.orderPlan.nextSell ? (
              <span id="kline-sell-pill" className="intraday-status-pill mono sell">
                实盘卖线 ▶ S止盈 {analysis.orderPlan.nextSell.price.toFixed(2)}（T仓 +
                {(analysis.orderPlan.nextSell.tpRate * 100).toFixed(0)}% ·{' '}
                {analysis.orderPlan.nextSell.modeLabel}）
              </span>
            ) : analysis.orderPlan.previewSellPrice !== null ? (
              <span id="kline-sell-pill" className="intraday-status-pill mono preview-sell">
                空仓参考 预S(L1+{(analysis.orderPlan.previewSellTpRate * 100).toFixed(0)}%){' '}
                {analysis.orderPlan.previewSellPrice.toFixed(2)}（买入 L1 后转实盘卖单）
              </span>
            ) : (
              <span id="kline-sell-pill" className="intraday-status-pill mono sell-empty">
                无实盘卖线：请补充 T 仓成本均价以生成止盈 S 线
              </span>
            )}
            {analysis.orderPlan.r4SellPrice !== null && (
              <span id="kline-r4-sell-pill" className="intraday-status-pill mono r4-sell">
                R4 过热减仓卖点(DY&lt;3.2%) {analysis.orderPlan.r4SellPrice.toFixed(2)}
                {analysis.orderPlan.lastPrice > 0 &&
                  `（${
                    analysis.orderPlan.r4SellPrice > analysis.orderPlan.lastPrice
                      ? `+${(((analysis.orderPlan.r4SellPrice - analysis.orderPlan.lastPrice) / analysis.orderPlan.lastPrice) * 100).toFixed(1)}%`
                      : '已触发'
                  }）`}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
