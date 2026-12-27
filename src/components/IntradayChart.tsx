import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BaselineSeries,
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
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { BellRing, RefreshCw } from 'lucide-react';
import {
  buildIntradayOrderLineStatus,
  detectIntradayCrossings,
  selectVisibleIntradayLevels,
} from '../engine/intraday';
import type {
  IntradayBundle,
  IntradayCrossing,
  IntradayPoint,
  StockAnalysis,
  Timeframe,
} from '../types/stock';

interface IntradayChartProps {
  analysis: StockAnalysis;
  intraday: IntradayBundle | null;
  loading: boolean;
  mode: 'intraday' | 'intraday5d';
  onTimeframeChange: (tf: Timeframe) => void;
  theme: 'light' | 'dark';
  alertEnabled: boolean;
  onOpenAlertModal: () => void;
}

interface HoveredMinute {
  point: IntradayPoint;
  crossing: IntradayCrossing | null;
}

function fmtMinuteVol(lots: number): string {
  if (lots >= 10000) return `${(lots / 10000).toFixed(2)}万手`;
  return `${Math.round(lots)}手`;
}

export function IntradayChart({
  analysis,
  intraday,
  loading,
  mode,
  onTimeframeChange,
  theme,
  alertEnabled,
  onOpenAlertModal,
}: IntradayChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<'Baseline'> | null>(null);
  const vwapSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const volSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const prevCloseLineRef = useRef<IPriceLine | null>(null);
  const orderLinesRef = useRef<IPriceLine[]>([]);
  const ptByTimeRef = useRef<Map<number, IntradayPoint>>(new Map());
  const crossingByTimeRef = useRef<Map<number, IntradayCrossing>>(new Map());
  const fittedViewportKeyRef = useRef<string>('');
  const lastDataMetaRef = useRef<{
    chart: IChartApi | null;
    code: string;
    mode: string;
    len: number;
    firstTime: number;
    lastTime: number;
  }>({ chart: null, code: '', mode: '', len: 0, firstTime: 0, lastTime: 0 });

  const [showVwap, setShowVwap] = useState(true);
  const [showOrderLines, setShowOrderLines] = useState(true);
  const [hovered, setHovered] = useState<HoveredMinute | null>(null);

  const points = useMemo(() => {
    if (!intraday) return [];
    return mode === 'intraday' ? intraday.points1d : intraday.points5d;
  }, [intraday, mode]);

  const hasPoints = points.length > 0;

  const basePrevClose = useMemo(() => {
    if (points.length === 0) return analysis.quote.prevClose;
    return mode === 'intraday'
      ? intraday?.prevClose || analysis.quote.prevClose
      : points[0].prevClose || analysis.quote.prevClose;
  }, [points, mode, intraday, analysis.quote.prevClose]);

  const crossings = useMemo(
    () => detectIntradayCrossings(points, analysis.orderPlan),
    [points, analysis.orderPlan],
  );

  const crossingByTime = useMemo(() => {
    const map = new Map<number, IntradayCrossing>();
    for (const c of crossings) {
      map.set(c.time, c);
    }
    return map;
  }, [crossings]);

  const levelVis = useMemo(
    () => selectVisibleIntradayLevels(points, basePrevClose, analysis.orderPlan, analysis.position),
    [points, basePrevClose, analysis.orderPlan, analysis.position],
  );

  const lineStatus = useMemo(
    () => buildIntradayOrderLineStatus(analysis.orderPlan, analysis.position, levelVis),
    [analysis.orderPlan, analysis.position, levelVis],
  );

  const latestPoint = points.length > 0 ? points[points.length - 1] : null;

  // Effect 1: Structural chart lifecycle (only rebuilds on mode/theme/mount, never on live quote poll)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !hasPoints) return;

    const isDark = theme === 'dark';
    const upColor = isDark ? '#f25c54' : '#d63638';
    const downColor = isDark ? '#34b37a' : '#15803d';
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
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      timeScale: {
        borderColor,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 4,
        tickMarkFormatter: (t: UTCTimestamp) => {
          const d = new Date((t as number) * 1000);
          const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
          const dd = String(d.getUTCDate()).padStart(2, '0');
          const hh = String(d.getUTCHours()).padStart(2, '0');
          const min = String(d.getUTCMinutes()).padStart(2, '0');
          if (mode === 'intraday5d') {
            return hh === '09' && min === '30' ? `${mm}-${dd}` : `${hh}:${min}`;
          }
          return `${hh}:${min}`;
        },
      },
      localization: {
        locale: 'zh-CN',
        timeFormatter: (t: UTCTimestamp) => {
          const d = new Date((t as number) * 1000);
          const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
          const dd = String(d.getUTCDate()).padStart(2, '0');
          const hh = String(d.getUTCHours()).padStart(2, '0');
          const min = String(d.getUTCMinutes()).padStart(2, '0');
          return mode === 'intraday5d' ? `${mm}-${dd} ${hh}:${min}` : `${hh}:${min}`;
        },
      },
    });

    const priceSeries = chart.addSeries(
      BaselineSeries,
      {
        baseValue: { type: 'price', price: 0 },
        topLineColor: upColor,
        topFillColor1: isDark ? 'rgba(242, 92, 84, 0.22)' : 'rgba(214, 54, 56, 0.18)',
        topFillColor2: 'rgba(214, 54, 56, 0.01)',
        bottomLineColor: downColor,
        bottomFillColor1: 'rgba(21, 128, 61, 0.01)',
        bottomFillColor2: isDark ? 'rgba(52, 179, 122, 0.22)' : 'rgba(21, 128, 61, 0.18)',
        lineWidth: 2,
        priceLineVisible: true,
        lastValueVisible: true,
      },
      0,
    );

    const vwapSeries = chart.addSeries(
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

    const volFormatter = (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(1)}万` : `${Math.round(v)}`);
    const volSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: 'custom', formatter: volFormatter },
        priceLineVisible: false,
        lastValueVisible: false,
      },
      1,
    );

    const markersPlugin = createSeriesMarkers(priceSeries, []);

    const panes = chart.panes();
    if (panes[0]) panes[0].setStretchFactor(0.73);
    if (panes[1]) panes[1].setStretchFactor(0.27);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHovered(null);
        return;
      }
      const p = ptByTimeRef.current.get(Number(param.time));
      if (!p) {
        setHovered(null);
        return;
      }
      setHovered({
        point: p,
        crossing: crossingByTimeRef.current.get(p.time) ?? null,
      });
    });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) chart.applyOptions({ width, height });
      }
    });
    ro.observe(el);

    chartRef.current = chart;
    priceSeriesRef.current = priceSeries;
    vwapSeriesRef.current = vwapSeries;
    volSeriesRef.current = volSeries;
    markersPluginRef.current = markersPlugin;
    prevCloseLineRef.current = null;
    orderLinesRef.current = [];
    fittedViewportKeyRef.current = '';

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      priceSeriesRef.current = null;
      vwapSeriesRef.current = null;
      volSeriesRef.current = null;
      markersPluginRef.current = null;
      prevCloseLineRef.current = null;
      orderLinesRef.current = [];
    };
  }, [mode, theme, hasPoints]);

  // Effect 2: Incremental intraday data, VWAP, prevClose baseline, and crossing markers update
  useEffect(() => {
    const chart = chartRef.current;
    const priceSeries = priceSeriesRef.current;
    const vwapSeries = vwapSeriesRef.current;
    const volSeries = volSeriesRef.current;
    if (!chart || !priceSeries || !vwapSeries || !volSeries || points.length === 0) return;

    const isDark = theme === 'dark';
    const buyColor = isDark ? '#f87171' : '#c81e1e';
    const sellColor = isDark ? '#60a5fa' : '#1d4ed8';

    ptByTimeRef.current = new Map(points.map((p) => [p.time, p]));
    crossingByTimeRef.current = crossingByTime;

    priceSeries.applyOptions({
      baseValue: { type: 'price', price: basePrevClose },
    });
    vwapSeries.applyOptions({ visible: showVwap });

    const code = analysis.position.code;
    const firstTime = points[0].time;
    const lastPt = points[points.length - 1];
    const prevMeta = lastDataMetaRef.current;
    const canIncrementalUpdate =
      prevMeta.chart === chart &&
      prevMeta.code === code &&
      prevMeta.mode === mode &&
      prevMeta.firstTime === firstTime &&
      points.length >= prevMeta.len &&
      points.length - prevMeta.len <= 2 &&
      lastPt.time >= prevMeta.lastTime;

    if (canIncrementalUpdate && prevMeta.len > 0) {
      // Update modified tail points in-place without resetting zoom/pan
      const startIdx = Math.max(0, prevMeta.len - 1);
      for (let i = startIdx; i < points.length; i++) {
        const p = points[i];
        const prevPx = i > 0 ? points[i - 1].price : p.prevClose;
        priceSeries.update({ time: p.time as UTCTimestamp, value: p.price });
        vwapSeries.update({ time: p.time as UTCTimestamp, value: p.avgPrice });
        volSeries.update({
          time: p.time as UTCTimestamp,
          value: p.volume,
          color:
            p.price >= prevPx
              ? isDark
                ? 'rgba(242, 92, 84, 0.58)'
                : 'rgba(214, 54, 56, 0.52)'
              : isDark
                ? 'rgba(52, 179, 122, 0.58)'
                : 'rgba(21, 128, 61, 0.52)',
        });
      }
    } else {
      priceSeries.setData(
        points.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.price,
        })),
      );
      vwapSeries.setData(
        points.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.avgPrice,
        })),
      );
      volSeries.setData(
        points.map((p, idx) => {
          const prevPx = idx > 0 ? points[idx - 1].price : p.prevClose;
          return {
            time: p.time as UTCTimestamp,
            value: p.volume,
            color:
              p.price >= prevPx
                ? isDark
                  ? 'rgba(242, 92, 84, 0.58)'
                  : 'rgba(214, 54, 56, 0.52)'
                : isDark
                  ? 'rgba(52, 179, 122, 0.58)'
                  : 'rgba(21, 128, 61, 0.52)',
          };
        }),
      );
    }

    lastDataMetaRef.current = {
      chart,
      code,
      mode,
      len: points.length,
      firstTime,
      lastTime: lastPt.time,
    };

    // Update previous-close baseline without recreating chart
    if (prevCloseLineRef.current) {
      priceSeries.removePriceLine(prevCloseLineRef.current);
      prevCloseLineRef.current = null;
    }
    if (basePrevClose > 0) {
      prevCloseLineRef.current = priceSeries.createPriceLine({
        price: basePrevClose,
        color: isDark ? '#64748b' : '#94a3b8',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: mode === 'intraday' ? `昨收 ${basePrevClose.toFixed(2)}` : `期初昨收 ${basePrevClose.toFixed(2)}`,
      });
    }

    // Update B/S crossing markers in-place
    if (markersPluginRef.current) {
      const lcMarkers: SeriesMarker<Time>[] = crossings.map((c) => ({
        time: c.time as UTCTimestamp,
        position: c.kind === 'BUY_CROSS' ? 'belowBar' : 'aboveBar',
        shape: c.kind === 'BUY_CROSS' ? 'arrowUp' : 'arrowDown',
        color: c.kind === 'BUY_CROSS' ? buyColor : sellColor,
        text: `${c.label} ${c.hhmm}`,
        size: 1.15,
      }));
      markersPluginRef.current.setMarkers(lcMarkers);
    }

    // Only fit initial viewport when stock or intraday mode changes (never on 15s quote refresh!)
    const viewportKey = `${code}|${mode}`;
    if (fittedViewportKeyRef.current !== viewportKey) {
      const pad = Math.max(8, Math.round(points.length * 0.04));
      chart.timeScale().setVisibleLogicalRange({
        from: -pad,
        to: points.length - 1 + pad,
      });
      fittedViewportKeyRef.current = viewportKey;
    }
  }, [points, basePrevClose, showVwap, crossings, crossingByTime, mode, theme, analysis.position.code]);

  // Effect 3: Order lines sync in-place (zero chart destruction or viewport reset)
  useEffect(() => {
    const priceSeries = priceSeriesRef.current;
    if (!priceSeries) return;

    for (const ln of orderLinesRef.current) {
      priceSeries.removePriceLine(ln);
    }
    orderLinesRef.current = [];

    if (!showOrderLines) return;

    const isDark = theme === 'dark';
    const buyColor = isDark ? '#f87171' : '#c81e1e';
    const sellColor = isDark ? '#60a5fa' : '#1d4ed8';

    for (const ln of levelVis.visibleLines) {
      let created: IPriceLine;
      if (ln.kind === 'preview_sell') {
        created = priceSeries.createPriceLine({
          price: ln.price,
          color: isDark ? 'rgba(96, 165, 250, 0.58)' : 'rgba(29, 78, 216, 0.48)',
          axisLabelColor: isDark ? '#1e3a5f' : '#dbeafe',
          axisLabelTextColor: isDark ? '#93c5fd' : '#1d4ed8',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: ln.title,
        });
      } else if (ln.kind === 'r4_sell') {
        const isOverheated = analysis.orderPlan.r4Zone === 'overheated';
        created = priceSeries.createPriceLine({
          price: ln.price,
          color: isOverheated
            ? isDark
              ? '#fbbf24'
              : '#b45309'
            : isDark
              ? 'rgba(251, 191, 36, 0.65)'
              : 'rgba(180, 83, 9, 0.55)',
          axisLabelColor: isOverheated
            ? isDark
              ? '#fbbf24'
              : '#b45309'
            : isDark
              ? '#451a03'
              : '#fef3c7',
          axisLabelTextColor: isOverheated ? '#ffffff' : isDark ? '#fcd34d' : '#92400e',
          lineWidth: isOverheated ? 2 : 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: ln.title,
        });
      } else {
        created = priceSeries.createPriceLine({
          price: ln.price,
          color:
            ln.kind === 'buy'
              ? buyColor
              : ln.kind === 'sell'
                ? sellColor
                : isDark
                  ? '#cbd5e1'
                  : '#334155',
          lineWidth: ln.kind === 'cost' ? 1 : 2,
          lineStyle: ln.kind === 'cost' ? LineStyle.SparseDotted : LineStyle.Dashed,
          axisLabelVisible: true,
          title: ln.title,
        });
      }
      orderLinesRef.current.push(created);
    }
  }, [showOrderLines, levelVis.visibleLines, analysis.orderPlan.r4Zone, theme, mode, hasPoints]);

  const activePoint = hovered?.point ?? latestPoint;
  const activeCrossing = hovered
    ? hovered.crossing
    : crossings.length > 0
      ? crossings[crossings.length - 1]
      : null;
  const pctFromPrev =
    activePoint && basePrevClose > 0
      ? ((activePoint.price - basePrevClose) / basePrevClose) * 100
      : null;

  return (
    <div className="panel">
      {/* Shared Timeframe Toolbar */}
      <div className="chart-toolbar">
        <div className="toolbar-group">
          <div className="segmented" role="tablist" aria-label="周期切换">
            <button
              id="btn-tf-intraday"
              type="button"
              className={`seg-btn ${mode === 'intraday' ? 'active' : ''}`}
              onClick={() => onTimeframeChange('intraday')}
            >
              分时
            </button>
            <button
              id="btn-tf-intraday5d"
              type="button"
              className={`seg-btn ${mode === 'intraday5d' ? 'active' : ''}`}
              onClick={() => onTimeframeChange('intraday5d')}
            >
              5日
            </button>
            <button
              id="btn-tf-daily"
              type="button"
              className="seg-btn"
              onClick={() => onTimeframeChange('daily')}
            >
              日线
            </button>
            <button
              id="btn-tf-weekly"
              type="button"
              className="seg-btn"
              onClick={() => onTimeframeChange('weekly')}
            >
              周线
            </button>
            <button
              id="btn-tf-monthly"
              type="button"
              className="seg-btn"
              onClick={() => onTimeframeChange('monthly')}
            >
              月线
            </button>
          </div>
        </div>

        <div className="toolbar-group">
          <button
            id="toggle-vwap"
            type="button"
            className={`toggle-chip ${showVwap ? 'active' : ''}`}
            onClick={() => setShowVwap((v) => !v)}
          >
            分时均价
          </button>
          <button
            id="toggle-intraday-orders"
            type="button"
            className={`toggle-chip ${showOrderLines ? 'active' : ''}`}
            onClick={() => setShowOrderLines((v) => !v)}
          >
            B/S 挂单线
          </button>
          <button
            id="btn-intraday-alert-cfg"
            type="button"
            className={`toggle-chip ${alertEnabled ? 'active' : ''}`}
            onClick={onOpenAlertModal}
          >
            <BellRing size={12} />
            {alertEnabled ? '穿线报警已开' : '穿线报警已关'}
          </button>
        </div>
      </div>

      {/* Fixed-height 2-row Intraday Legend: Row 2 stats always visible; crossing floats below over canvas */}
      <div className="legend-stack">
        <div className="legend-bar mono">
          {activePoint ? (
            <>
              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                {activePoint.date} {activePoint.hhmm}
              </span>
              <span className={pctFromPrev !== null ? (pctFromPrev > 0 ? 'up' : pctFromPrev < 0 ? 'down' : 'flat') : ''}>
                价 {activePoint.price.toFixed(2)}
                {pctFromPrev !== null && ` (${pctFromPrev >= 0 ? '+' : ''}${pctFromPrev.toFixed(2)}%)`}
              </span>
              {showVwap && (
                <span className="legend-item" style={{ color: '#d97706' }}>
                  <span className="legend-dot" style={{ background: '#d97706' }} />
                  均价 {activePoint.avgPrice.toFixed(2)}
                </span>
              )}
            </>
          ) : (
            <span>正在加载分时走势数据...</span>
          )}
        </div>

        <div id="intraday-legend-indicator-row" className="legend-sub-row indicator-row mono">
          {activePoint ? (
            <>
              <span>昨收 {basePrevClose.toFixed(2)}</span>
              <span>分时量 {fmtMinuteVol(activePoint.volume)}</span>
              <span>累计 {fmtMinuteVol(activePoint.cumVolume)}</span>
            </>
          ) : (
            <span>—</span>
          )}
        </div>
      </div>

      {/* Intraday Canvas with floating B/S crossing overlay (zero layout shift) */}
      <div className="chart-canvas-wrap compact">
        {activeCrossing && points.length > 0 && (
          <div
            id="intraday-signal-overlay"
            className={`signal-floating-overlay ${activeCrossing.kind === 'BUY_CROSS' ? 'buy' : 'sell'}`}
            title={`${activeCrossing.label} · ${activeCrossing.detail}`}
          >
            <strong className="mono" style={{ flexShrink: 0 }}>
              {activeCrossing.label}
            </strong>
            <span style={{ fontWeight: 600, flexShrink: 0 }}>
              {mode === 'intraday' ? '今日分时穿越' : '5日分时穿越'}
            </span>
            <span style={{ flexShrink: 0 }}>·</span>
            <span className="signal-detail-text">{activeCrossing.detail}</span>
          </div>
        )}
        {loading && points.length === 0 ? (
          <div className="empty-state" style={{ height: '100%', justifyContent: 'center' }}>
            <RefreshCw size={20} className="spin" />
            <span>正在拉取 {analysis.position.name} 分时行情...</span>
          </div>
        ) : points.length === 0 ? (
          <div className="empty-state" style={{ height: '100%', justifyContent: 'center' }}>
            <span>暂无分时数据，请点击刷新重试</span>
          </div>
        ) : (
          <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        )}
      </div>

      {/* Intraday B/S Crossing & Explicit Buy/Sell Line Status Footer */}
      <div className="subchart-footer">
        <div className="subchart-meta mono">
          <span>
            {crossings.length > 0
              ? `${mode === 'intraday' ? '今日' : '近5日'}共触发 ${crossings.length} 次 B/S 穿线（最近：${crossings[crossings.length - 1].date.slice(5)} ${crossings[crossings.length - 1].hhmm} ${crossings[crossings.length - 1].label} @ ${crossings[crossings.length - 1].price.toFixed(2)}）`
              : `${mode === 'intraday' ? '今日' : '近5日'}分时暂未穿过当前活跃 B/S 挂单线`}
          </span>
        </div>

        <div id="intraday-line-status-bar" className="intraday-line-status-row">
          <span
            id="intraday-buy-status"
            className={`intraday-status-pill mono ${
              lineStatus.buyState === 'active' ? 'buy' : 'muted'
            }`}
          >
            {lineStatus.buyText}
          </span>
          <span
            id="intraday-sell-status"
            className={`intraday-status-pill mono ${
              lineStatus.sellState === 'active'
                ? 'sell'
                : lineStatus.sellState === 'empty'
                  ? analysis.orderPlan.previewSellPrice !== null
                    ? 'preview-sell'
                    : 'sell-empty'
                  : 'muted'
            }`}
          >
            {lineStatus.sellText}
          </span>
        </div>
      </div>
    </div>
  );
}
