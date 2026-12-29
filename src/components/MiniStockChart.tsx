import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import type { StockAnalysis, Timeframe } from '../types/stock';

interface MiniStockChartProps {
  analysis: StockAnalysis;
  timeframe: Timeframe;
  theme: 'light' | 'dark';
  onSelect: () => void;
}

export function MiniStockChart({ analysis, timeframe, theme, onSelect }: MiniStockChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isDark = theme === 'dark';
    const upColor = isDark ? '#f25c54' : '#d63638';
    const downColor = isDark ? '#34b37a' : '#15803d';
    const buyColor = isDark ? '#f87171' : '#c81e1e';
    const sellColor = isDark ? '#60a5fa' : '#1d4ed8';

    const isWeekly = timeframe === 'weekly';
    const isMonthly = timeframe === 'monthly';
    const bars = isMonthly
      ? analysis.monthlyBars.slice(-48)
      : isWeekly
        ? analysis.weeklyBars.slice(-60)
        : analysis.dailyBars.slice(-90);
    if (bars.length === 0) return;

    const firstTime = bars[0].time;
    const markers = (
      isMonthly ? analysis.monthlyMarkers : isWeekly ? analysis.weeklyMarkers : analysis.dailyMarkers
    )
      .filter((m) => m.time >= firstTime)
      .sort((a, b) => a.time.localeCompare(b.time));

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#161b22' : '#ffffff' },
        textColor: isDark ? '#8492a6' : '#64748b',
        fontSize: 10,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: isDark ? '#1f2631' : '#f1f5f9' },
      },
      handleScroll: false,
      handleScale: false,
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, rightOffset: 4 },
    });

    const candle = chart.addSeries(
      CandlestickSeries,
      {
        upColor,
        downColor,
        borderUpColor: upColor,
        borderDownColor: downColor,
        wickUpColor: upColor,
        wickDownColor: downColor,
      },
      0,
    );
    candle.setData(
      bars.map((b) => ({
        time: b.time as Time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      })),
    );

    if (markers.length > 0) {
      const lcMarkers: SeriesMarker<Time>[] = markers.map((m) => ({
        time: m.time as Time,
        position: m.kind.startsWith('B') ? 'belowBar' : 'aboveBar',
        shape: m.kind.startsWith('B') ? 'arrowUp' : 'arrowDown',
        color: m.kind === 'B_S6' ? buyColor : m.kind === 'S_S6' ? sellColor : '#0f766e',
        text: m.shortLabel,
        size: 0.9,
      }));
      createSeriesMarkers(candle, lcMarkers);
    }

    if (analysis.orderPlan.nextBuy) {
      candle.createPriceLine({
        price: analysis.orderPlan.nextBuy.price,
        color: buyColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `B-L${analysis.orderPlan.nextBuy.tier}`,
      });
    }
    if (analysis.orderPlan.nextSell) {
      candle.createPriceLine({
        price: analysis.orderPlan.nextSell.price,
        color: sellColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'S止盈',
      });
    } else if (analysis.orderPlan.previewSellPrice !== null) {
      candle.createPriceLine({
        price: analysis.orderPlan.previewSellPrice,
        color: isDark ? 'rgba(96, 165, 250, 0.55)' : 'rgba(29, 78, 216, 0.45)',
        axisLabelColor: isDark ? '#1e3a5f' : '#dbeafe',
        axisLabelTextColor: isDark ? '#93c5fd' : '#1d4ed8',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: '预S',
      });
    }

    const vol = chart.addSeries(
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
    vol.setData(
      bars.map((b) => ({
        time: b.time as Time,
        value: b.volume,
        color: b.close >= b.open ? 'rgba(214, 54, 56, 0.45)' : 'rgba(21, 128, 61, 0.45)',
      })),
    );

    const panes = chart.panes();
    if (panes[0]) panes[0].setStretchFactor(0.76);
    if (panes[1]) panes[1].setStretchFactor(0.24);
    chart.timeScale().fitContent();

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) chart.applyOptions({ width, height });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [analysis, timeframe, theme]);

  const { quote, orderPlan, position } = analysis;
  const chgClass = quote.changePct > 0 ? 'up' : quote.changePct < 0 ? 'down' : 'flat';

  return (
    <div className="mini-chart-card" onClick={onSelect} role="button" tabIndex={0}>
      <div className="panel-header">
        <div>
          <span className="holding-name">{position.name}</span>
          <span className="holding-code mono">{position.code}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className={`mono ${chgClass}`} style={{ fontWeight: 700, fontSize: 14 }}>
            {quote.price.toFixed(2)} ({quote.changePct >= 0 ? '+' : ''}
            {quote.changePct.toFixed(2)}%)
          </span>
          <span
            className={`badge ${
              orderPlan.alertSeverity === 'trigger_buy'
                ? 'badge-buy-solid'
                : orderPlan.alertSeverity === 'trigger_sell'
                  ? 'badge-sell-solid'
                  : orderPlan.alertSeverity === 'near_buy'
                    ? 'badge-buy-soft'
                    : orderPlan.alertSeverity === 'near_sell'
                      ? 'badge-sell-soft'
                      : 'badge-neutral'
            }`}
          >
            {orderPlan.alertLabel}
          </span>
        </div>
      </div>
      <div ref={containerRef} className="mini-chart-canvas" />
      <div
        style={{
          padding: '8px 12px',
          borderTop: '1px solid var(--border-hairline)',
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 11.5,
          color: 'var(--text-secondary)',
        }}
        className="mono"
      >
        <span>TTM股息 {(orderPlan.dy * 100).toFixed(2)}%</span>
        <span>
          {orderPlan.nextBuy
            ? `买点 L${orderPlan.nextBuy.tier}: ${orderPlan.nextBuy.price.toFixed(2)}`
            : `已达 L${position.tier} 上限`}
        </span>
        <span>{orderPlan.isBearMa60 ? '熊市×1.5' : '常规×1.0'}</span>
      </div>
    </div>
  );
}
