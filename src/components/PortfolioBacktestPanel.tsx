import { useMemo, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck, Layers } from 'lucide-react';
import type {
  PortfolioBacktestResult,
  PortfolioEquityPoint,
  PortfolioTradeKind,
} from '../engine/portfolioBacktest';
import type { StockPosition } from '../types/stock';

interface PortfolioBacktestPanelProps {
  result: PortfolioBacktestResult | null;
  positions: StockPosition[];
  cashWan: number;
  floorWan: number;
  entryPriceMode: 'close' | 'open';
  enableR4: boolean;
  isBackfilling: boolean;
  latestDate: string;
  onCashWanChange: (v: number) => void;
  onFloorWanChange: (v: number) => void;
  onEntryPriceModeChange: (m: 'close' | 'open') => void;
  onEnableR4Change: (v: boolean) => void;
  onQuickRangeSelect: (years: 1 | 3 | 5 | 'all') => void;
}

type JointTradeFilter = 'all' | 'buy' | 'sell' | 'r4' | 'other';

function fmtWan(rmb: number, signed = false): string {
  const wan = rmb / 10000;
  const prefix = signed && wan > 0 ? '+' : '';
  return `${prefix}${wan.toFixed(2)}万`;
}

function fmtSignedPct(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtMoney(v: number, signed = false): string {
  const prefix = signed && v > 0 ? '+' : '';
  if (Math.abs(v) >= 10000) return `${prefix}${(v / 10000).toFixed(2)}万`;
  return `${prefix}${Math.round(v).toLocaleString('zh-CN')}`;
}

function getJointBadgeClass(kind: PortfolioTradeKind): string {
  switch (kind) {
    case 'INIT_BASE':
      return 'badge-neutral';
    case 'B_S7':
    case 'SHORTFALL':
      return 'badge-buy-soft';
    case 'S_SHALLOW':
    case 'S_KEEP1':
    case 'S_FLOOR':
      return 'badge-sell-soft';
    case 'B_R4':
    case 'DIVIDEND':
      return 'badge-r4-buy';
    case 'S_R4':
      return 'badge-r4-sell';
  }
}

function getCorrCellClass(corr: number | null, isDiag: boolean): string {
  if (isDiag) return 'corr-cell diag';
  if (corr === null) return 'corr-cell empty';
  if (corr >= 0.65) return 'corr-cell high';
  if (corr >= 0.45) return 'corr-cell med-high';
  if (corr >= 0.2) return 'corr-cell neutral';
  return 'corr-cell low';
}

interface PortfolioDualChartProps {
  curve: PortfolioEquityPoint[];
  initCash: number;
  cashFloor: number;
}

function PortfolioDualChart({ curve, initCash, cashFloor }: PortfolioDualChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const topH = 180;
  const cashH = 108;
  const padL = 50;
  const padR = 16;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const topPlotH = topH - padT - padB;
  const cashPlotH = cashH - 12 - 20;

  const n = curve.length;
  const maxIdx = Math.max(1, n - 1);

  const topMetrics = useMemo(() => {
    if (n < 2) {
      return { minV: -5, maxV: 5, stratPath: '', bhPath: '', zeroY: padT + topPlotH / 2, yTicks: [0] };
    }
    let lo = 0;
    let hi = 0;
    for (const pt of curve) {
      lo = Math.min(lo, pt.strategyReturnPct, pt.bhReturnPct);
      hi = Math.max(hi, pt.strategyReturnPct, pt.bhReturnPct);
    }
    const span = Math.max(2, hi - lo);
    const minV = lo - span * 0.1;
    const maxV = hi + span * 0.1;
    const range = Math.max(0.01, maxV - minV);

    const toX = (i: number) => padL + (i / maxIdx) * plotW;
    const toY = (v: number) => padT + ((maxV - v) / range) * topPlotH;

    const step = n > 340 ? Math.ceil(n / 300) : 1;
    const sPts: string[] = [];
    const bPts: string[] = [];
    for (let i = 0; i < n; i += step) {
      const cmd = i === 0 ? 'M' : 'L';
      const x = toX(i).toFixed(1);
      sPts.push(`${cmd}${x},${toY(curve[i].strategyReturnPct).toFixed(1)}`);
      bPts.push(`${cmd}${x},${toY(curve[i].bhReturnPct).toFixed(1)}`);
    }
    if ((n - 1) % step !== 0) {
      const x = toX(n - 1).toFixed(1);
      sPts.push(`L${x},${toY(curve[n - 1].strategyReturnPct).toFixed(1)}`);
      bPts.push(`L${x},${toY(curve[n - 1].bhReturnPct).toFixed(1)}`);
    }

    return {
      minV,
      maxV,
      stratPath: sPts.join(' '),
      bhPath: bPts.join(' '),
      zeroY: toY(0),
      yTicks: [maxV, (maxV + minV) / 2, minV],
    };
  }, [curve, n, maxIdx, plotW, topPlotH]);

  const cashMetrics = useMemo(() => {
    let hi = Math.max(initCash, cashFloor * 1.15, 10000);
    for (const pt of curve) {
      if (pt.cash > hi) hi = pt.cash;
    }
    hi = hi * 1.08;
    const range = Math.max(1000, hi);
    const toX = (i: number) => padL + (i / maxIdx) * plotW;
    const toY = (v: number) => 12 + ((hi - v) / range) * cashPlotH;

    const step = n > 340 ? Math.ceil(n / 300) : 1;
    const pts: string[] = [];
    for (let i = 0; i < n; i += step) {
      const x = toX(i).toFixed(1);
      pts.push(`${i === 0 ? 'M' : 'L'}${x},${toY(curve[i].cash).toFixed(1)}`);
    }
    if ((n - 1) % step !== 0) {
      pts.push(`L${toX(n - 1).toFixed(1)},${toY(curve[n - 1].cash).toFixed(1)}`);
    }
    const baseY = toY(0).toFixed(1);
    const areaPath =
      pts.length > 1
        ? `${pts.join(' ')} L${toX(n - 1).toFixed(1)},${baseY} L${padL.toFixed(1)},${baseY} Z`
        : '';

    return {
      hi,
      linePath: pts.join(' '),
      areaPath,
      floorY: toY(cashFloor),
      yTicks: [hi, cashFloor, 0],
    };
  }, [curve, n, maxIdx, initCash, cashFloor, plotW, cashPlotH]);

  if (n < 2) return null;

  const activeIdx = hoverIdx !== null ? Math.min(n - 1, Math.max(0, hoverIdx)) : n - 1;
  const activePt = curve[activeIdx];
  const activeX = padL + (activeIdx / maxIdx) * plotW;
  const topRange = Math.max(0.01, topMetrics.maxV - topMetrics.minV);
  const topYOf = (v: number) => padT + ((topMetrics.maxV - v) / topRange) * topPlotH;
  const cashYOf = (v: number) => 12 + ((cashMetrics.hi - v) / Math.max(1000, cashMetrics.hi)) * cashPlotH;
  const spread = activePt.strategyReturnPct - activePt.bhReturnPct;
  const midPt = curve[Math.floor((n - 1) / 2)];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const ratio = Math.min(1, Math.max(0, (relX - padL) / plotW));
    setHoverIdx(Math.round(ratio * maxIdx));
  };

  return (
    <div className="bt-equity-wrap">
      <div className="bt-equity-legend mono">
        <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{activePt.time}</span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: 'var(--up-color)', height: 3 }} />
          组合策略:{' '}
          <strong className={activePt.strategyReturnPct >= 0 ? 'up' : 'down'}>
            {fmtSignedPct(activePt.strategyReturnPct)}
          </strong>
        </span>
        <span className="legend-item">
          <span className="sector-legend-dash" />
          全持仓死拿:{' '}
          <strong className={activePt.bhReturnPct >= 0 ? 'up' : 'down'}>
            {fmtSignedPct(activePt.bhReturnPct)}
          </strong>
        </span>
        <span>
          超额: <strong className={spread >= 0 ? 'up' : 'down'}>{fmtSignedPct(spread)}</strong>
        </span>
        <span style={{ marginLeft: 'auto' }}>
          共享现金池:{' '}
          <strong style={{ color: activePt.cash < cashFloor ? 'var(--r4-sell-color)' : 'var(--r4-buy-color)' }}>
            {fmtWan(activePt.cash)}
          </strong>
        </span>
      </div>

      {/* Upper SVG: Combined Portfolio Return Curve */}
      <svg
        id="portfolio-bt-equity-svg"
        className="bt-equity-svg"
        style={{ height: topH }}
        viewBox={`0 0 ${width} ${topH}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {topMetrics.yTicks.map((t, i) => {
          const y = topYOf(t);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y.toFixed(1)}
                x2={width - padR}
                y2={y.toFixed(1)}
                stroke="var(--border-hairline)"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--text-muted)"
                className="mono"
              >
                {t >= 0 ? '+' : ''}
                {t.toFixed(1)}%
              </text>
            </g>
          );
        })}

        <line
          x1={padL}
          y1={topMetrics.zeroY.toFixed(1)}
          x2={width - padR}
          y2={topMetrics.zeroY.toFixed(1)}
          stroke="var(--border-strong)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        <path
          d={topMetrics.bhPath}
          fill="none"
          stroke="var(--text-muted)"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <path
          d={topMetrics.stratPath}
          fill="none"
          stroke="var(--up-color)"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />

        {hoverIdx !== null && (
          <line
            x1={activeX.toFixed(1)}
            y1={padT}
            x2={activeX.toFixed(1)}
            y2={topH - padB}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}
        <circle
          cx={activeX.toFixed(1)}
          cy={topYOf(activePt.bhReturnPct).toFixed(1)}
          r="3"
          fill="var(--text-muted)"
        />
        <circle
          cx={activeX.toFixed(1)}
          cy={topYOf(activePt.strategyReturnPct).toFixed(1)}
          r="3.8"
          fill="var(--up-color)"
        />
      </svg>

      {/* Lower SVG: Shared Cash Pool Historical Balance */}
      <div className="sandbox-cash-subhead mono">
        <span>共享现金池历史余额轨迹（多股实时共用）</span>
        <span style={{ color: 'var(--r4-sell-color)' }}>
          虚线 = {(cashFloor / 10000).toFixed(0)}万红线保护
        </span>
      </div>
      <svg
        id="portfolio-bt-cash-svg"
        className="bt-equity-svg"
        style={{ height: cashH }}
        viewBox={`0 0 ${width} ${cashH}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {cashMetrics.yTicks.map((tick, i) => {
          const y = cashYOf(tick);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y.toFixed(1)}
                x2={width - padR}
                y2={y.toFixed(1)}
                stroke="var(--border-hairline)"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--text-muted)"
                className="mono"
              >
                {(tick / 10000).toFixed(0)}万
              </text>
            </g>
          );
        })}

        {cashMetrics.areaPath && (
          <path d={cashMetrics.areaPath} fill="var(--r4-buy-bg)" opacity="0.8" />
        )}
        <line
          x1={padL}
          y1={cashMetrics.floorY.toFixed(1)}
          x2={width - padR}
          y2={cashMetrics.floorY.toFixed(1)}
          stroke="var(--r4-sell-color)"
          strokeWidth="1.4"
          strokeDasharray="5 3"
        />
        <path
          d={cashMetrics.linePath}
          fill="none"
          stroke="var(--r4-buy-color)"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />

        {hoverIdx !== null && (
          <line
            x1={activeX.toFixed(1)}
            y1={10}
            x2={activeX.toFixed(1)}
            y2={cashH - 20}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}
        <circle
          cx={activeX.toFixed(1)}
          cy={cashYOf(activePt.cash).toFixed(1)}
          r="3.5"
          fill={activePt.cash < cashFloor ? 'var(--r4-sell-color)' : 'var(--r4-buy-color)'}
        />

        <text x={padL} y={cashH - 5} fontSize="10" fill="var(--text-muted)" className="mono">
          {curve[0].time}
        </text>
        <text
          x={padL + plotW / 2}
          y={cashH - 5}
          textAnchor="middle"
          fontSize="10"
          fill="var(--text-muted)"
          className="mono"
        >
          {midPt.time}
        </text>
        <text
          x={width - padR}
          y={cashH - 5}
          textAnchor="end"
          fontSize="10"
          fill="var(--text-muted)"
          className="mono"
        >
          {curve[n - 1].time}
        </text>
      </svg>
    </div>
  );
}

export function PortfolioBacktestPanel({
  result,
  positions,
  cashWan,
  floorWan,
  entryPriceMode,
  enableR4,
  isBackfilling,
  latestDate,
  onCashWanChange,
  onFloorWanChange,
  onEntryPriceModeChange,
  onEnableR4Change,
  onQuickRangeSelect,
}: PortfolioBacktestPanelProps) {
  const [tradeFilter, setTradeFilter] = useState<JointTradeFilter>('all');

  const filteredTrades = useMemo(() => {
    if (!result) return [];
    switch (tradeFilter) {
      case 'all':
        return result.trades;
      case 'buy':
        return result.trades.filter((t) => t.kind === 'INIT_BASE' || t.kind === 'B_S7');
      case 'sell':
        return result.trades.filter(
          (t) => t.kind === 'S_SHALLOW' || t.kind === 'S_KEEP1' || t.kind === 'S_FLOOR',
        );
      case 'r4':
        return result.trades.filter((t) => t.kind === 'B_R4' || t.kind === 'S_R4');
      case 'other':
        return result.trades.filter((t) => t.kind === 'DIVIDEND' || t.kind === 'SHORTFALL');
    }
  }, [result, tradeFilter]);

  return (
    <div id="portfolio-backtest-panel" className="rolling-audit-stack">
      {/* Portfolio Joint Parameters & Quick Horizon Strip */}
      <div className="bt-params-bar">
        <label className="bt-param-field">
          <span>组合现金池(万)</span>
          <input
            id="inp-pbt-cash"
            type="number"
            className="input mono"
            step={5}
            min={0}
            value={cashWan}
            onChange={(e) => onCashWanChange(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>

        <label className="bt-param-field">
          <span>红线保护(万)</span>
          <input
            id="inp-pbt-floor"
            type="number"
            className="input mono"
            step={5}
            min={0}
            value={floorWan}
            onChange={(e) => onFloorWanChange(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>

        <div className="bt-param-field">
          <span>快捷周期（至 {latestDate || '最新'}）</span>
          <div className="segmented">
            <button
              id="btn-pbt-1y"
              type="button"
              className="seg-btn"
              onClick={() => onQuickRangeSelect(1)}
            >
              近1年
            </button>
            <button
              id="btn-pbt-3y"
              type="button"
              className="seg-btn"
              onClick={() => onQuickRangeSelect(3)}
            >
              近3年
            </button>
            <button
              id="btn-pbt-5y"
              type="button"
              className="seg-btn"
              onClick={() => onQuickRangeSelect(5)}
            >
              近5年
            </button>
            <button
              id="btn-pbt-all"
              type="button"
              className="seg-btn"
              onClick={() => onQuickRangeSelect('all')}
            >
              全历史
            </button>
          </div>
        </div>

        <div className="bt-param-field">
          <span>建仓价格</span>
          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${entryPriceMode === 'close' ? 'active' : ''}`}
              onClick={() => onEntryPriceModeChange('close')}
            >
              收盘价
            </button>
            <button
              type="button"
              className={`seg-btn ${entryPriceMode === 'open' ? 'active' : ''}`}
              onClick={() => onEntryPriceModeChange('open')}
            >
              开盘价
            </button>
          </div>
        </div>

        <label className="bt-r4-toggle">
          <input
            id="chk-pbt-r4"
            type="checkbox"
            checked={enableR4}
            onChange={(e) => onEnableR4Change(e.target.checked)}
          />
          <span>R4-Reserve 全局子弹预留</span>
        </label>
      </div>

      {/* Active Holdings Roster Strip */}
      <div className="pbt-roster-strip mono">
        <Layers size={13} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
        <span>联合参演标的（按当前真实底仓与单格）：</span>
        {positions.map((p) => (
          <span key={p.code} className="badge badge-neutral">
            {p.name} {p.baseShares}底/{p.unitShares}格
          </span>
        ))}
        {isBackfilling && (
          <span className="badge badge-sell-soft" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <RefreshCw size={11} className="spin" />
            正在同步补拉全组合历史日线...
          </span>
        )}
      </div>

      {!result ? (
        <div className="diag-box" style={{ textAlign: 'center', padding: 24, fontSize: 12.5, color: 'var(--text-muted)' }}>
          暂无足够的重叠交易日数据运行联合回测，请调整回测起止日期或等待历史日线补拉完成。
        </div>
      ) : (
        <>
          {/* 6-Card Portfolio Performance & Cash Contention Scorecard */}
          <div id="portfolio-bt-kpi-grid" className="bt-kpi-grid">
            <div className="bt-kpi-card">
              <span className="bt-kpi-label">组合累计收益（{result.stockCount} 股共享现金池）</span>
              <span
                id="pbt-total-return"
                className={`bt-kpi-val mono ${result.totalReturnPct >= 0 ? 'up' : 'down'}`}
              >
                {fmtSignedPct(result.totalReturnPct)}
              </span>
              <span className="bt-kpi-sub mono">
                净盈亏 {fmtWan(result.netProfit, true)} · 年化 {fmtSignedPct(result.annualizedReturnPct)}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">对比全持仓死拿超额</span>
              <span
                className={`bt-kpi-val mono ${result.alphaReturnPct >= 0 ? 'up' : 'down'}`}
              >
                {fmtSignedPct(result.alphaReturnPct)}
              </span>
              <span className="bt-kpi-sub mono">
                死拿 {fmtSignedPct(result.bhReturnPct)} ·{' '}
                {result.drawdownSavedPct >= 0
                  ? `少回撤 ${result.drawdownSavedPct.toFixed(2)}%`
                  : `多回撤 ${Math.abs(result.drawdownSavedPct).toFixed(2)}%`}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">组合最大回撤 & 夏普 (Rf=2%)</span>
              <span id="pbt-sharpe" className="bt-kpi-val mono down">
                {result.maxDrawdownPct.toFixed(2)}%
              </span>
              <span className="bt-kpi-sub mono">
                组合夏普 {result.sharpe !== null ? result.sharpe.toFixed(2) : '--'} vs 死拿{' '}
                {result.bhSharpe !== null ? result.bhSharpe.toFixed(2) : '--'}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">共享现金池承压极限</span>
              <span
                id="pbt-min-cash"
                className="bt-kpi-val mono"
                style={{
                  color:
                    result.shortfallCount > 0
                      ? 'var(--up-color)'
                      : result.cashFloorHit
                        ? 'var(--r4-sell-color)'
                        : 'var(--r4-buy-color)',
                }}
              >
                余 {fmtWan(result.minCash)}
              </span>
              <span className="bt-kpi-sub mono">
                峰值动用 {fmtWan(result.maxCashUsed)} ({result.peakCashUtilPct.toFixed(0)}%)
                {result.shortfallCount > 0
                  ? ` · 缺弹 ${result.shortfallCount} 次(最大${fmtWan(result.maxShortfall)})`
                  : ` · 触红线 ${result.cashFloorDays} 日`}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">多股同日抢子弹 & 预留保护</span>
              <span id="pbt-cobuy" className="bt-kpi-val mono">
                同日买 {result.coBuyDays} 天
              </span>
              <span className="bt-kpi-sub mono">
                R4 让位保子弹 {result.r4BlockedByReserveCount} 次 · 卖三留一 +{result.extraBaseSharesTotal} 股
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">收益构成（分红 + 做T + 货基）</span>
              <span className="bt-kpi-val mono" style={{ color: 'var(--r4-buy-color)' }}>
                息 +{fmtMoney(result.totalDividends)}
              </span>
              <span className="bt-kpi-sub mono">
                做T {fmtMoney(result.realizedTPnl, true)} · 货基 +{fmtMoney(result.totalMmfInterest)}
              </span>
            </div>
          </div>

          {/* Dual-Pane Portfolio Equity & Shared Cash Pool Chart */}
          <PortfolioDualChart
            curve={result.equityCurve}
            initCash={result.initCash}
            cashFloor={result.cashFloor}
          />

          {/* Correlation Matrix Heatmap + Diversification Diagnosis */}
          <div id="portfolio-corr-card" className="rolling-funnel-card">
            <div className="rolling-section-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>持仓相关性矩阵 & 同跌共振率（前复权日收益）</strong>
                <span className="badge badge-neutral mono">
                  重叠样本 {result.correlation.overlapDays} 日
                </span>
              </div>
              <div className="pbt-corr-kpis mono">
                <span id="pbt-avg-corr">
                  平均相关性:{' '}
                  <strong>
                    {result.correlation.avgPairwiseCorr !== null
                      ? result.correlation.avgPairwiseCorr.toFixed(2)
                      : '--'}
                  </strong>
                </span>
                <span id="pbt-eff-n">
                  有效独立标的:{' '}
                  <strong>
                    {result.correlation.effectiveN.toFixed(2)} / {result.stockCount}
                  </strong>
                </span>
              </div>
            </div>

            <div className="pbt-corr-layout">
              <div className="corr-table-wrap">
                <table id="portfolio-corr-table" className="corr-table mono">
                  <thead>
                    <tr>
                      <th className="corr-corner">相关 r / 同跌%</th>
                      {result.correlation.names.map((name, idx) => (
                        <th key={result.correlation.codes[idx]}>
                          <div>{name}</div>
                          <small>{result.correlation.codes[idx]}</small>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.correlation.names.map((rowName, i) => (
                      <tr key={result.correlation.codes[i]}>
                        <th>
                          <div>{rowName}</div>
                          <small>{result.correlation.codes[i]}</small>
                        </th>
                        {result.correlation.codes.map((colCode, j) => {
                          const r = result.correlation.matrix[i][j];
                          const co = result.correlation.coDropMatrix[i][j];
                          const isDiag = i === j;
                          return (
                            <td
                              key={`${result.correlation.codes[i]}-${colCode}`}
                              className={getCorrCellClass(r, isDiag)}
                              title={
                                isDiag
                                  ? `${rowName} 自身`
                                  : `${rowName} vs ${result.correlation.names[j]}：日收益相关系数 ${r !== null ? r.toFixed(2) : '--'}；当 ${rowName} 单日跌超 -1.5% 时，${result.correlation.names[j]} 同日跌超 -1.0% 的概率为 ${co !== null ? co.toFixed(0) : '--'}%`
                              }
                            >
                              <div className="corr-val">
                                {r !== null ? r.toFixed(2) : '--'}
                              </div>
                              {!isDiag && co !== null && (
                                <div className="corr-sub">同跌 {co.toFixed(0)}%</div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div
                className={`pbt-corr-diagnosis verdict-${result.correlation.verdict}`}
              >
                <div className="pbt-diag-title">
                  {result.correlation.verdict === 'diversified' ? (
                    <ShieldCheck size={15} />
                  ) : (
                    <ShieldAlert size={15} />
                  )}
                  <strong>
                    {result.correlation.verdict === 'concentrated'
                      ? '分散度诊断：同源高相关（现金池易同步承压）'
                      : result.correlation.verdict === 'diversified'
                        ? '分散度诊断：跨资产低相关（现金池高效错峰）'
                        : result.correlation.verdict === 'single'
                          ? '分散度诊断：单标的模式'
                          : '分散度诊断：中等相关性'}
                  </strong>
                </div>
                <p>{result.correlation.summaryText}</p>
                {result.correlation.maxPair && (
                  <div className="pbt-pair-chips mono">
                    <span className="badge badge-r4-sell">
                      最高相关：{result.correlation.maxPair.nameA} × {result.correlation.maxPair.nameB}{' '}
                      r={result.correlation.maxPair.corr.toFixed(2)}（同跌{' '}
                      {result.correlation.maxPair.coDropPct.toFixed(0)}%）
                    </span>
                    {result.correlation.minPair &&
                      result.correlation.minPair.codeA !== result.correlation.maxPair.codeA ||
                    (result.correlation.minPair &&
                      result.correlation.minPair.codeB !== result.correlation.maxPair.codeB) ? (
                      <span className="badge badge-r4-buy">
                        最佳互补：{result.correlation.minPair!.nameA} ×{' '}
                        {result.correlation.minPair!.nameB} r=
                        {result.correlation.minPair!.corr.toFixed(2)}
                      </span>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Per-Stock Contribution Breakdown */}
          <div>
            <div className="bt-log-header">
              <strong style={{ fontSize: 12.5 }}>各持仓收益贡献与仓位演变</strong>
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                期末总资产 {fmtWan(result.finalEquity)}（含现金 {fmtWan(result.finalCash)}）
              </span>
            </div>
            <div className="bt-table-wrap">
              <table id="portfolio-contrib-table" className="bt-table">
                <thead>
                  <tr>
                    <th>标的</th>
                    <th>区间涨跌</th>
                    <th>底仓演变 / T仓</th>
                    <th>最高档</th>
                    <th>做T 买/卖</th>
                    <th>R4 加/减</th>
                    <th>做T盈亏</th>
                    <th>累计分红</th>
                    <th>期末权重</th>
                  </tr>
                </thead>
                <tbody className="mono">
                  {result.stockResults.map((s) => (
                    <tr key={s.code}>
                      <td>
                        <strong>{s.name}</strong>{' '}
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{s.code}</span>
                      </td>
                      <td className={s.stockReturnPct >= 0 ? 'up' : 'down'}>
                        {fmtSignedPct(s.stockReturnPct)}
                      </td>
                      <td>
                        {s.initBaseShares}→{s.finalBaseShares}
                        {s.finalTShares > 0 ? ` (+T ${s.finalTShares})` : ''}
                      </td>
                      <td>{s.maxTierReached > 0 ? `L${s.maxTierReached}` : '--'}</td>
                      <td>
                        {s.buyCount} / {s.sellCount}
                        {s.shortfallCount > 0 ? (
                          <span className="up" style={{ marginLeft: 4 }}>
                            (缺{s.shortfallCount})
                          </span>
                        ) : null}
                      </td>
                      <td>
                        +{s.r4BuyCount} / -{s.r4SellCount}
                      </td>
                      <td className={s.realizedTPnl >= 0 ? 'up' : 'down'}>
                        {fmtMoney(s.realizedTPnl, true)}
                      </td>
                      <td style={{ color: 'var(--r4-buy-color)' }}>+{fmtMoney(s.dividends)}</td>
                      <td>{s.endWeightPct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Chronological Joint Trade Log */}
          <div>
            <div className="bt-log-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 12.5 }}>全组合共享现金池交易流水</strong>
                <span className="badge badge-neutral mono">共 {result.trades.length} 笔</span>
              </div>
              <div className="bt-filter-pills">
                {(
                  [
                    ['all', '全部'],
                    ['buy', 'S7棘轮 买入'],
                    ['sell', 'S7棘轮 止盈'],
                    ['r4', 'R4 调仓'],
                    ['other', '分红/缺弹'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`sector-mini-action ${tradeFilter === key ? 'active' : ''}`}
                    onClick={() => setTradeFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bt-table-wrap">
              {filteredTrades.length === 0 ? (
                <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                  当前筛选下无联合交易记录
                </div>
              ) : (
                <table className="bt-table">
                  <thead>
                    <tr>
                      <th style={{ width: 92 }}>日期</th>
                      <th style={{ width: 78 }}>标的</th>
                      <th style={{ width: 74 }}>动作</th>
                      <th style={{ width: 70 }}>成交价</th>
                      <th style={{ width: 68 }}>股数</th>
                      <th style={{ width: 82 }}>剩余现金</th>
                      <th>执行与现金池明细</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTrades.map((t) => (
                      <tr key={t.id}>
                        <td className="mono">{t.date}</td>
                        <td style={{ fontWeight: 600 }}>{t.name}</td>
                        <td>
                          <span className={`badge ${getJointBadgeClass(t.kind)} mono`}>
                            {t.badge}
                          </span>
                        </td>
                        <td className="mono">{t.price.toFixed(2)}</td>
                        <td className="mono">{t.shares}</td>
                        <td
                          className="mono"
                          style={{
                            fontWeight: 600,
                            color:
                              t.cashAfter < result.cashFloor
                                ? 'var(--r4-sell-color)'
                                : 'var(--text-primary)',
                          }}
                        >
                          {fmtWan(t.cashAfter)}
                        </td>
                        <td style={{ color: 'var(--text-secondary)' }}>{t.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
