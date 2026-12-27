import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { RefreshCw, X } from 'lucide-react';
import { SECTOR_BENCHMARKS, SECTOR_LINE_PALETTE } from '../config/sectors';
import type {
  SectorBenchmarkId,
  SectorIntradayPoint,
  SectorIntradaySeries,
  SectorQuote,
} from '../types/sector';

interface SectorComparisonChartProps {
  selectedSymbols: string[];
  primarySymbol: string | null;
  quotes: Record<string, SectorQuote>;
  intradayMap: Record<string, SectorIntradaySeries>;
  benchmarkId: SectorBenchmarkId;
  onBenchmarkChange: (id: SectorBenchmarkId) => void;
  mode: 'intraday' | 'intraday5d';
  onModeChange: (mode: 'intraday' | 'intraday5d') => void;
  onFocusPrimary: (symbol: string) => void;
  onRemoveOverlay: (symbol: string) => void;
  loading: boolean;
  theme: 'light' | 'dark';
}

interface HoveredSnapshot {
  timeLabel: string;
  values: Array<{
    symbol: string;
    name: string;
    color: string;
    pct: number;
    isBenchmark?: boolean;
  }>;
}

function fmtSignedPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

export function SectorComparisonChart({
  selectedSymbols,
  primarySymbol,
  quotes,
  intradayMap,
  benchmarkId,
  onBenchmarkChange,
  mode,
  onModeChange,
  onFocusPrimary,
  onRemoveOverlay,
  loading,
  theme,
}: SectorComparisonChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [showVolume, setShowVolume] = useState(true);
  const [hovered, setHovered] = useState<HoveredSnapshot | null>(null);

  const activePrimary =
    primarySymbol && selectedSymbols.includes(primarySymbol)
      ? primarySymbol
      : selectedSymbols[0] ?? null;

  const plottedItems = useMemo(() => {
    return selectedSymbols.map((symbol, idx) => {
      const series = intradayMap[symbol];
      const pts: SectorIntradayPoint[] = series
        ? mode === 'intraday'
          ? series.points1d
          : series.points5d
        : [];
      const quote = quotes[symbol];
      const latestPct =
        pts.length > 0 ? pts[pts.length - 1].pct : quote ? quote.changePct : null;
      return {
        symbol,
        name: quote?.name ?? symbol,
        color: SECTOR_LINE_PALETTE[idx % SECTOR_LINE_PALETTE.length],
        points: pts,
        latestPct,
        isPrimary: symbol === activePrimary,
      };
    });
  }, [selectedSymbols, intradayMap, mode, quotes, activePrimary]);

  const benchmarkInfo = useMemo(() => {
    if (benchmarkId === 'none') return null;
    const def = SECTOR_BENCHMARKS.find((b) => b.id === benchmarkId);
    const series = intradayMap[benchmarkId];
    const pts: SectorIntradayPoint[] = series
      ? mode === 'intraday'
        ? series.points1d
        : series.points5d
      : [];
    const quote = quotes[benchmarkId];
    const latestPct =
      pts.length > 0 ? pts[pts.length - 1].pct : quote ? quote.changePct : null;
    return {
      symbol: benchmarkId,
      name: def?.name ?? quote?.name ?? benchmarkId,
      points: pts,
      latestPct,
    };
  }, [benchmarkId, intradayMap, mode, quotes]);

  const hasAnyPoints = useMemo(
    () =>
      plottedItems.some((item) => item.points.length > 0) ||
      (benchmarkInfo !== null && benchmarkInfo.points.length > 0),
    [plottedItems, benchmarkInfo],
  );

  // Build default idle snapshot from latest minute
  const latestSnapshot = useMemo<HoveredSnapshot | null>(() => {
    const firstWithPts = plottedItems.find((i) => i.points.length > 0) ?? null;
    const lastPt = firstWithPts
      ? firstWithPts.points[firstWithPts.points.length - 1]
      : benchmarkInfo && benchmarkInfo.points.length > 0
        ? benchmarkInfo.points[benchmarkInfo.points.length - 1]
        : null;
    if (!lastPt) return null;

    const values: HoveredSnapshot['values'] = [];
    for (const item of plottedItems) {
      if (item.latestPct !== null) {
        values.push({
          symbol: item.symbol,
          name: item.name,
          color: item.color,
          pct: item.latestPct,
        });
      }
    }
    if (benchmarkInfo && benchmarkInfo.latestPct !== null) {
      values.push({
        symbol: benchmarkInfo.symbol,
        name: benchmarkInfo.name,
        color: '#64748b',
        pct: benchmarkInfo.latestPct,
        isBenchmark: true,
      });
    }

    return {
      timeLabel: mode === 'intraday' ? `${lastPt.date} ${lastPt.hhmm}` : `${lastPt.date.slice(5)} ${lastPt.hhmm}`,
      values,
    };
  }, [plottedItems, benchmarkInfo, mode]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !hasAnyPoints) return;

    const isDark = theme === 'dark';
    const gridColor = isDark ? '#1f2631' : '#eef1f5';
    const borderColor = isDark ? '#2b3442' : '#dde3ea';
    const textColor = isDark ? '#9aa6b8' : '#475569';
    const benchColor = isDark ? '#94a3b8' : '#64748b';
    const upBar = isDark ? 'rgba(242, 92, 84, 0.28)' : 'rgba(214, 54, 56, 0.22)';
    const downBar = isDark ? 'rgba(52, 179, 122, 0.28)' : 'rgba(21, 128, 61, 0.20)';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#161b22' : '#ffffff' },
        textColor,
        fontFamily: "'Inter', 'Noto Sans SC', sans-serif",
        fontSize: 11,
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
        scaleMargins: {
          top: 0.08,
          bottom: showVolume ? 0.24 : 0.08,
        },
      },
      timeScale: {
        borderColor,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 2,
        fixLeftEdge: false,
        fixRightEdge: false,
        tickMarkFormatter: (time: Time) => {
          if (typeof time !== 'number') return '';
          const d = new Date(time * 1000);
          const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
          const dd = String(d.getUTCDate()).padStart(2, '0');
          const hh = String(d.getUTCHours()).padStart(2, '0');
          const mi = String(d.getUTCMinutes()).padStart(2, '0');
          if (mode === 'intraday5d') {
            return `${mm}-${dd} ${hh}:${mi}`;
          }
          return `${hh}:${mi}`;
        },
      },
      localization: {
        locale: 'zh-CN',
        timeFormatter: (time: Time) => {
          if (typeof time !== 'number') return '';
          const d = new Date(time * 1000);
          const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
          const dd = String(d.getUTCDate()).padStart(2, '0');
          const hh = String(d.getUTCHours()).padStart(2, '0');
          const mi = String(d.getUTCMinutes()).padStart(2, '0');
          return mode === 'intraday5d' ? `${mm}-${dd} ${hh}:${mi}` : `${hh}:${mi}`;
        },
      },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true },
    });

    const pctPriceFormat = {
      type: 'custom' as const,
      minMove: 0.01,
      formatter: (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`,
    };

    // Track per-timestamp lookup maps for smooth crosshair hover readout
    const pointMaps: Array<{
      symbol: string;
      name: string;
      color: string;
      isBenchmark?: boolean;
      byTime: Map<number, SectorIntradayPoint>;
    }> = [];

    let baselineAttached = false;
    let maxLen = 0;

    // 1. Optional subtle volume histogram for the primary focused sector at bottom
    if (showVolume) {
      const primaryItem = plottedItems.find((i) => i.isPrimary) ?? plottedItems[0];
      if (primaryItem && primaryItem.points.length > 0) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceScaleId: 'sector-vol',
          priceFormat: { type: 'volume' },
          lastValueVisible: false,
          priceLineVisible: false,
        });
        chart.priceScale('sector-vol').applyOptions({
          scaleMargins: { top: 0.80, bottom: 0.0 },
          visible: false,
        });
        volSeries.setData(
          primaryItem.points.map((p, idx) => {
            const prev = idx > 0 ? primaryItem.points[idx - 1].price : p.price;
            return {
              time: p.time as UTCTimestamp,
              value: p.volume,
              color: p.price >= prev ? upBar : downBar,
            };
          }),
        );
      }
    }

    // 2. Benchmark dashed reference curve (rendered underneath sector lines)
    if (benchmarkInfo && benchmarkInfo.points.length > 0) {
      const bmSeries = chart.addSeries(LineSeries, {
        color: benchColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: benchmarkInfo.name,
        priceFormat: pctPriceFormat,
        lastValueVisible: true,
        priceLineVisible: false,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 3,
      });
      bmSeries.setData(
        benchmarkInfo.points.map((p) => ({
          time: p.time as UTCTimestamp,
          value: Number(p.pct.toFixed(3)),
        })),
      );
      if (!baselineAttached) {
        bmSeries.createPriceLine({
          price: 0,
          color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(100, 116, 139, 0.42)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: false,
          title: '',
        });
        baselineAttached = true;
      }
      maxLen = Math.max(maxLen, benchmarkInfo.points.length);
      const byTime = new Map<number, SectorIntradayPoint>();
      for (const p of benchmarkInfo.points) byTime.set(p.time, p);
      pointMaps.push({
        symbol: benchmarkInfo.symbol,
        name: benchmarkInfo.name,
        color: benchColor,
        isBenchmark: true,
        byTime,
      });
    }

    // 3. Sector percentage curves
    for (const item of plottedItems) {
      if (item.points.length === 0) continue;
      const lineSeries = chart.addSeries(LineSeries, {
        color: item.color,
        lineWidth: item.isPrimary ? 2 : 2,
        title: item.name,
        priceFormat: pctPriceFormat,
        lastValueVisible: true,
        priceLineVisible: false,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 3.5,
      });
      lineSeries.setData(
        item.points.map((p) => ({
          time: p.time as UTCTimestamp,
          value: Number(p.pct.toFixed(3)),
        })),
      );
      if (!baselineAttached) {
        lineSeries.createPriceLine({
          price: 0,
          color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(100, 116, 139, 0.42)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: false,
          title: '',
        });
        baselineAttached = true;
      }
      maxLen = Math.max(maxLen, item.points.length);
      const byTime = new Map<number, SectorIntradayPoint>();
      for (const p of item.points) byTime.set(p.time, p);
      pointMaps.push({
        symbol: item.symbol,
        name: item.name,
        color: item.color,
        byTime,
      });
    }

    // Pad edges slightly so 09:30 and 15:00 ticks are never clipped
    if (maxLen > 0) {
      const pad = Math.max(4, Math.round(maxLen * 0.025));
      chart.timeScale().setVisibleLogicalRange({
        from: -pad,
        to: maxLen - 1 + pad,
      });
    } else {
      chart.timeScale().fitContent();
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        setHovered(null);
        return;
      }
      const ts = param.time;
      const values: HoveredSnapshot['values'] = [];
      let label = '';
      for (const entry of pointMaps) {
        const pt = entry.byTime.get(ts);
        if (pt) {
          if (!label) {
            label = mode === 'intraday' ? `${pt.date} ${pt.hhmm}` : `${pt.date.slice(5)} ${pt.hhmm}`;
          }
          values.push({
            symbol: entry.symbol,
            name: entry.name,
            color: entry.color,
            pct: pt.pct,
            isBenchmark: entry.isBenchmark,
          });
        }
      }
      if (values.length === 0) {
        setHovered(null);
        return;
      }
      // Put sector lines first, benchmark last
      values.sort((a, b) => Number(Boolean(a.isBenchmark)) - Number(Boolean(b.isBenchmark)));
      setHovered({ timeLabel: label, values });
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
    };
  }, [plottedItems, benchmarkInfo, hasAnyPoints, showVolume, mode, theme]);

  const activeSnap = hovered ?? latestSnapshot;
  const primaryVal = activeSnap?.values.find((v) => !v.isBenchmark && v.symbol === activePrimary) ?? activeSnap?.values.find((v) => !v.isBenchmark);
  const benchVal = activeSnap?.values.find((v) => v.isBenchmark);
  const excessPct =
    primaryVal && benchVal ? primaryVal.pct - benchVal.pct : null;

  return (
    <div className="panel sector-chart-panel">
      {/* Header Row: Title + Legend Pills */}
      <div className="sector-chart-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 className="panel-title" style={{ fontSize: 14 }}>
            领涨板块日内分时对比
          </h2>

          <div className="segmented" role="tablist" aria-label="板块分时周期">
            <button
              id="btn-sector-tf-1d"
              type="button"
              className={`seg-btn ${mode === 'intraday' ? 'active' : ''}`}
              onClick={() => onModeChange('intraday')}
            >
              分时
            </button>
            <button
              id="btn-sector-tf-5d"
              type="button"
              className={`seg-btn ${mode === 'intraday5d' ? 'active' : ''}`}
              onClick={() => onModeChange('intraday5d')}
            >
              5日
            </button>
          </div>

          <div className="segmented" role="tablist" aria-label="叠加基准指数">
            {SECTOR_BENCHMARKS.map((bm) => (
              <button
                key={bm.id}
                id={`btn-sector-bm-${bm.id}`}
                type="button"
                className={`seg-btn ${benchmarkId === bm.id ? 'active' : ''}`}
                onClick={() => onBenchmarkChange(benchmarkId === bm.id ? 'none' : bm.id)}
                title={benchmarkId === bm.id ? '再次点击隐藏基准线' : `叠加${bm.name}基准线`}
              >
                {bm.name === '上证指数' ? '上证' : bm.name === '沪深300' ? '沪深300' : '中证红利'}
              </button>
            ))}
          </div>

          <button
            id="toggle-sector-vol"
            type="button"
            className={`toggle-chip ${showVolume ? 'active' : ''}`}
            onClick={() => setShowVolume((v) => !v)}
            title="在图底部叠加主选板块的分时量柱"
          >
            单板块量柱
          </button>
        </div>

        {/* Interactive Overlay Legend Chips */}
        <div className="sector-overlay-chips">
          {plottedItems.map((item) => (
            <div
              key={item.symbol}
              className={`sector-legend-pill ${item.isPrimary ? 'primary' : ''}`}
              onClick={() => onFocusPrimary(item.symbol)}
              title="点击设为主看板块（底部显示其分时量柱）"
            >
              <span className="sector-legend-dot" style={{ background: item.color }} />
              <span className="sector-legend-name">{item.name}</span>
              <span
                className={`mono sector-legend-pct ${
                  item.latestPct !== null
                    ? item.latestPct > 0
                      ? 'up'
                      : item.latestPct < 0
                        ? 'down'
                        : 'flat'
                    : ''
                }`}
              >
                {item.latestPct !== null ? fmtSignedPct(item.latestPct) : '--'}
              </span>
              {selectedSymbols.length > 1 && (
                <button
                  type="button"
                  className="sector-legend-remove"
                  aria-label={`移除 ${item.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveOverlay(item.symbol);
                  }}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          ))}

          {benchmarkInfo && (
            <div className="sector-legend-pill benchmark">
              <span className="sector-legend-dash" />
              <span className="sector-legend-name">{benchmarkInfo.name}</span>
              <span className="mono sector-legend-pct">
                {benchmarkInfo.latestPct !== null ? fmtSignedPct(benchmarkInfo.latestPct) : '--'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Fixed-height Single-Row Hover Readout (Zero Layout Shift) */}
      <div id="sector-hover-legend" className="legend-bar mono sector-hover-strip">
        {activeSnap ? (
          <>
            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
              {activeSnap.timeLabel}
            </span>
            {activeSnap.values.map((v) => (
              <span key={v.symbol} className="legend-item">
                <span
                  className={v.isBenchmark ? 'sector-legend-dash' : 'legend-dot'}
                  style={v.isBenchmark ? undefined : { background: v.color }}
                />
                <span style={{ color: 'var(--text-secondary)' }}>{v.name}</span>
                <span
                  style={{ fontWeight: 600 }}
                  className={v.pct > 0 ? 'up' : v.pct < 0 ? 'down' : 'flat'}
                >
                  {fmtSignedPct(v.pct)}
                </span>
              </span>
            ))}
            {excessPct !== null && primaryVal && benchVal && (
              <span className="sector-excess-pill">
                超额({primaryVal.name}−{benchVal.name}):{' '}
                <strong className={excessPct > 0 ? 'up' : excessPct < 0 ? 'down' : 'flat'}>
                  {fmtSignedPct(excessPct)}
                </strong>
              </span>
            )}
          </>
        ) : (
          <span>正在加载板块分时走势，勾选左侧任意板块最多可叠加 5 条曲线同屏对比</span>
        )}
      </div>

      {/* Multi-Line Intraday Comparison Canvas */}
      <div className="sector-chart-canvas-wrap">
        {loading && !hasAnyPoints ? (
          <div className="empty-state" style={{ height: '100%', justifyContent: 'center' }}>
            <RefreshCw size={20} className="spin" />
            <span>正在拉取领涨板块日内分时数据...</span>
          </div>
        ) : !hasAnyPoints ? (
          <div className="empty-state" style={{ height: '100%', justifyContent: 'center' }}>
            <span>请在左侧涨幅榜勾选至少 1 个板块查看日内分时</span>
          </div>
        ) : (
          <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        )}
      </div>
    </div>
  );
}
