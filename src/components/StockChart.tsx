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
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import type {
  PriceMode,
  SignalMarker,
  StockAnalysis,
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
}

type RangePreset = '3M' | '6M' | '1Y' | 'ALL';

interface HoveredInfo {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  prevClose: number | null;
  volume: number;
  ma1: number | null;
  ma2: number | null;
  ma3: number | null;
  dy: number | null;
  markers: SignalMarker[];
}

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
}: StockChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  const [showMA, setShowMA] = useState(true);
  const [showOrderLines, setShowOrderLines] = useState(true);
  const [showSignals, setShowSignals] = useState(true);
  const [showDyPane, setShowDyPane] = useState(true);
  const [rangePreset, setRangePreset] = useState<RangePreset>('6M');
  const [hovered, setHovered] = useState<HoveredInfo | null>(null);

  const activeMarkers = useMemo(() => {
    return timeframe === 'daily' ? analysis.dailyMarkers : analysis.weeklyMarkers;
  }, [analysis.dailyMarkers, analysis.weeklyMarkers, timeframe]);

  const markersByDate = useMemo(() => {
    const map = new Map<string, SignalMarker[]>();
    for (const m of activeMarkers) {
      const list = map.get(m.time) ?? [];
      list.push(m);
      map.set(m.time, list);
    }
    return map;
  }, [activeMarkers]);

  const seriesBars = useMemo(() => {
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
        };
      });
    }
    return analysis.weeklyBars.map((b, idx) => ({
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      prevClose: idx > 0 ? analysis.weeklyBars[idx - 1].close : null,
      volume: b.volume,
      volMa5: b.volMa5,
      ma1: b.ma5,
      ma2: b.ma20,
      ma3: b.ma60,
      dy: b.dy !== null ? b.dy * 100 : null,
    }));
  }, [analysis.dailyBars, analysis.weeklyBars, timeframe, priceMode]);

  const latestInfo: HoveredInfo | null = useMemo(() => {
    if (seriesBars.length === 0) return null;
    const last = seriesBars[seriesBars.length - 1];
    return {
      time: last.time,
      open: last.open,
      high: last.high,
      low: last.low,
      close: last.close,
      prevClose: last.prevClose,
      volume: last.volume,
      ma1: last.ma1,
      ma2: last.ma2,
      ma3: last.ma3,
      dy: last.dy,
      markers: markersByDate.get(last.time) ?? [],
    };
  }, [seriesBars, markersByDate]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || seriesBars.length === 0) return;

    const isDark = theme === 'dark';
    const upColor = isDark ? '#f25c54' : '#d63638';
    const downColor = isDark ? '#34b37a' : '#15803d';
    const buyColor = isDark ? '#f87171' : '#c81e1e';
    const sellColor = isDark ? '#60a5fa' : '#1d4ed8';
    const r4BuyColor = isDark ? '#2dd4bf' : '#0f766e';
    const r4SellColor = isDark ? '#fbbf24' : '#b45309';
    const gridColor = isDark ? '#1f2631' : '#eef1f5';
    const borderColor = isDark ? '#2b3442' : '#dde3ea';
    const textColor = isDark ? '#9aa6b8' : '#475569';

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

    // Pane 0: Candlestick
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

    candleSeries.setData(
      seriesBars.map((b) => ({
        time: b.time as Time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      })),
    );

    // Moving Averages on Pane 0
    if (showMA) {
      const maConfigs = [
        { key: 'ma1' as const, color: '#d97706', width: 1 as const },
        { key: 'ma2' as const, color: '#2563eb', width: (analysis.orderPlan.isBearMa60 ? 2 : 1) as 1 | 2 },
        { key: 'ma3' as const, color: isDark ? '#94a3b8' : '#64748b', width: 1 as const },
      ];
      for (const cfg of maConfigs) {
        const line = chart.addSeries(
          LineSeries,
          {
            color: cfg.color,
            lineWidth: cfg.width,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          },
          0,
        );
        const pts = seriesBars
          .filter((b) => b[cfg.key] !== null)
          .map((b) => ({ time: b.time as Time, value: b[cfg.key] as number }));
        line.setData(pts);
      }
    }

    // Historical B/S Signal Markers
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
      createSeriesMarkers(candleSeries, lcMarkers);
    }

    // Live S5-Pro Horizontal Order Lines (L1~L4, T-Cost, Take-Profit S)
    if (showOrderLines) {
      const plan = analysis.orderPlan;
      const pos = analysis.position;

      plan.levels.forEach((lv, idx) => {
        const tierNum = idx + 1;
        const isNext = pos.tier === idx && tierNum <= plan.maxTier;
        const isBlocked = tierNum > plan.maxTier;
        const isFilled = idx < pos.tier;
        if (isFilled) return;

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
        });
      });

      if (pos.tShares > 0 && pos.tAvgCost > 0) {
        candleSeries.createPriceLine({
          price: pos.tAvgCost,
          color: isDark ? '#cbd5e1' : '#334155',
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          axisLabelVisible: true,
          title: 'T仓均价',
        });
      }

      if (plan.nextSell) {
        candleSeries.createPriceLine({
          price: plan.nextSell.price,
          color: sellColor,
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `▶ S止盈 (+${(plan.nextSell.tpRate * 100).toFixed(0)}%)`,
        });
      }
    }

    // Pane 1: Volume Histogram + 5-bar Volume MA
    const volSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: {
          type: 'custom',
          formatter: (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(0)}万` : `${Math.round(v)}`),
        },
        priceLineVisible: false,
        lastValueVisible: false,
      },
      1,
    );
    volSeries.setData(
      seriesBars.map((b) => ({
        time: b.time as Time,
        value: b.volume,
        color:
          b.close >= b.open
            ? isDark
              ? 'rgba(242, 92, 84, 0.55)'
              : 'rgba(214, 54, 56, 0.50)'
            : isDark
              ? 'rgba(52, 179, 122, 0.55)'
              : 'rgba(21, 128, 61, 0.50)',
      })),
    );

    const volMaLine = chart.addSeries(
      LineSeries,
      {
        color: '#d97706',
        lineWidth: 1,
        priceFormat: {
          type: 'custom',
          formatter: (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(0)}万` : `${Math.round(v)}`),
        },
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      },
      1,
    );
    volMaLine.setData(
      seriesBars
        .filter((b) => b.volMa5 !== null)
        .map((b) => ({ time: b.time as Time, value: b.volMa5 as number })),
    );

    // Pane 2: TTM Dividend Yield % + R4 Threshold Bands
    const hasDyData = seriesBars.some((b) => b.dy !== null && b.dy > 0);
    if (showDyPane && hasDyData) {
      const dySeries = chart.addSeries(
        LineSeries,
        {
          color: r4BuyColor,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
          priceFormat: {
            type: 'custom',
            formatter: (v: number) => `${v.toFixed(2)}%`,
          },
        },
        2,
      );
      dySeries.setData(
        seriesBars
          .filter((b) => b.dy !== null)
          .map((b) => ({ time: b.time as Time, value: b.dy as number })),
      );
      dySeries.createPriceLine({
        price: 5.0,
        color: r4BuyColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: 'R4 加底仓 5.0%',
      });
      dySeries.createPriceLine({
        price: 4.0,
        color: isDark ? '#94a3b8' : '#64748b',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: 'L3/L4 门控 4.0%',
      });
      dySeries.createPriceLine({
        price: 3.2,
        color: r4SellColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: 'R4 减底仓 3.2%',
      });

      const panes = chart.panes();
      if (panes[0]) panes[0].setStretchFactor(0.58);
      if (panes[1]) panes[1].setStretchFactor(0.2);
      if (panes[2]) panes[2].setStretchFactor(0.22);
    } else {
      const panes = chart.panes();
      if (panes[0]) panes[0].setStretchFactor(0.75);
      if (panes[1]) panes[1].setStretchFactor(0.25);
    }

    // Apply visible range preset
    const total = seriesBars.length;
    const countMap: Record<RangePreset, number> =
      timeframe === 'daily'
        ? { '3M': 66, '6M': 132, '1Y': 250, ALL: total }
        : { '3M': 26, '6M': 52, '1Y': 104, ALL: total };
    const showBars = Math.min(total, countMap[rangePreset]);
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, total - showBars),
      to: total + 6,
    });

    // Crosshair hover legend updates
    const barByTime = new Map(seriesBars.map((b) => [b.time, b]));
    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHovered(null);
        return;
      }
      const tStr = String(param.time);
      const b = barByTime.get(tStr);
      if (!b) {
        setHovered(null);
        return;
      }
      setHovered({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        prevClose: b.prevClose,
        volume: b.volume,
        ma1: b.ma1,
        ma2: b.ma2,
        ma3: b.ma3,
        dy: b.dy,
        markers: markersByDate.get(b.time) ?? [],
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
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [
    seriesBars,
    activeMarkers,
    markersByDate,
    analysis.orderPlan,
    analysis.position,
    timeframe,
    theme,
    showMA,
    showOrderLines,
    showSignals,
    showDyPane,
    rangePreset,
  ]);

  // Smoothly scroll chart to focused B/S signal date
  useEffect(() => {
    if (!focusDate || !chartRef.current || seriesBars.length === 0) return;
    const idx = seriesBars.findIndex((b) => b.time >= focusDate);
    if (idx >= 0) {
      const span = timeframe === 'daily' ? 45 : 24;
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

  return (
    <div className="panel">
      {/* Toolbar */}
      <div className="chart-toolbar">
        <div className="toolbar-group">
          <div className="segmented" role="tablist" aria-label="周期切换">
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
            {(['3M', '6M', '1Y', 'ALL'] as RangePreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                className={`seg-btn ${rangePreset === preset ? 'active' : ''}`}
                onClick={() => setRangePreset(preset)}
              >
                {preset === 'ALL' ? '全部' : preset}
              </button>
            ))}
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
          <button
            id="toggle-dy-pane"
            type="button"
            className={`toggle-chip ${showDyPane ? 'active' : ''}`}
            onClick={() => setShowDyPane((v) => !v)}
          >
            股息率副图 (R4)
          </button>
        </div>
      </div>

      {/* Live Crosshair OHLCV + MA + DY Legend */}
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
            {info.dy !== null && (
              <span style={{ color: 'var(--r4-buy-color)', fontWeight: 600 }}>
                TTM股息率 {info.dy.toFixed(2)}%
              </span>
            )}
          </>
        ) : (
          <span>移动光标查看 K 线、成交量与策略信号详情</span>
        )}
      </div>

      {/* Contextual Signal Callout when hovering a B/S bar */}
      {activeCallout && (
        <div
          className={`signal-callout ${
            activeCallout.kind === 'B_S5'
              ? 'buy'
              : activeCallout.kind === 'S_S5'
                ? 'sell'
                : activeCallout.kind === 'B_R4'
                  ? 'r4-buy'
                  : 'r4-sell'
          }`}
        >
          <strong>{activeCallout.shortLabel}</strong>
          <span>{activeCallout.title}</span>
          <span>·</span>
          <span>{activeCallout.detail}</span>
        </div>
      )}

      {/* Multi-pane Lightweight Chart Canvas */}
      <div className="chart-canvas-wrap">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      </div>
    </div>
  );
}
