import { useEffect, useMemo, useState } from 'react';
import { History, RefreshCw, TrendingDown, TrendingUp, X } from 'lucide-react';
import {
  buildDefaultBacktestOptions,
  runBacktestFromDate,
  type BacktestEquityPoint,
  type BacktestOptions,
  type BacktestTradeKind,
} from '../engine/backtest';
import { analyzeExDividendHistory } from '../engine/exDivAnalysis';
import {
  runPortfolioBacktest,
  type PortfolioBacktestStockInput,
} from '../engine/portfolioBacktest';
import { runRollingWindowAudit, type RollingWindowYears } from '../engine/rollingAudit';
import { enrichDailyBars } from '../engine/s5ProR4';
import { fetchExtendedDailyBars } from '../services/marketData';
import type {
  EnrichedBar,
  StockAnalysis,
  StockMarketBundle,
  StrategyParams,
} from '../types/stock';
import { ExDivFillPanel } from './ExDivFillPanel';
import { PortfolioBacktestPanel } from './PortfolioBacktestPanel';
import { RollingAuditPanel } from './RollingAuditPanel';

export type BacktestModalTab = 'single' | 'rolling' | 'portfolio' | 'exdiv';

interface BacktestModalProps {
  analysis: StockAnalysis;
  bundle: StockMarketBundle;
  allAnalyses?: StockAnalysis[];
  allBundles?: Record<string, StockMarketBundle>;
  params: StrategyParams;
  sharedCash: number;
  cashFloor: number;
  stockCount: number;
  initialStartDate: string;
  initialEndDate: string | null;
  initialTab?: BacktestModalTab;
  onRangeChange: (startDate: string, endDate: string | null) => void;
  onClose: () => void;
}

type TradeFilter = 'all' | 'buy' | 'sell' | 'r4' | 'div';

function fmtWan(rmb: number, signed = false): string {
  const wan = rmb / 10000;
  const prefix = signed && wan > 0 ? '+' : '';
  return `${prefix}${wan.toFixed(2)} 万`;
}

function fmtSignedPct(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtMoney(v: number, signed = false): string {
  const prefix = signed && v > 0 ? '+' : '';
  if (Math.abs(v) >= 10000) {
    return `${prefix}${(v / 10000).toFixed(2)}万`;
  }
  return `${prefix}${Math.round(v).toLocaleString('zh-CN')}`;
}

function getTradeBadgeClass(kind: BacktestTradeKind): string {
  switch (kind) {
    case 'INIT_BASE':
      return 'badge-neutral';
    case 'B_S5':
      return 'badge-buy-soft';
    case 'S_SHALLOW':
    case 'S_KEEP1':
    case 'S_FLOOR':
      return 'badge-sell-soft';
    case 'B_R4':
      return 'badge-r4-buy';
    case 'S_R4':
      return 'badge-r4-sell';
    case 'DIVIDEND':
      return 'badge-r4-buy';
  }
}

interface EquityChartProps {
  curve: BacktestEquityPoint[];
}

function BacktestEquitySvg({ curve }: EquityChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 196;
  const padL = 46;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { minV, maxV, stratPath, bhPath, zeroY, yTicks } = useMemo(() => {
    if (curve.length < 2) {
      return { minV: -5, maxV: 5, stratPath: '', bhPath: '', zeroY: padT + plotH / 2, yTicks: [0] };
    }
    let lo = 0;
    let hi = 0;
    for (const pt of curve) {
      lo = Math.min(lo, pt.strategyReturnPct, pt.bhReturnPct);
      hi = Math.max(hi, pt.strategyReturnPct, pt.bhReturnPct);
    }
    const span = Math.max(2, hi - lo);
    const minVal = lo - span * 0.1;
    const maxVal = hi + span * 0.1;
    const range = maxVal - minVal;

    const toX = (i: number) => padL + (i / (curve.length - 1)) * plotW;
    const toY = (v: number) => padT + ((maxVal - v) / range) * plotH;

    const step = curve.length > 320 ? Math.ceil(curve.length / 280) : 1;
    const stratSegs: string[] = [];
    const bhSegs: string[] = [];
    for (let i = 0; i < curve.length; i += step) {
      const cmd = i === 0 ? 'M' : 'L';
      const x = toX(i).toFixed(1);
      stratSegs.push(`${cmd}${x},${toY(curve[i].strategyReturnPct).toFixed(1)}`);
      bhSegs.push(`${cmd}${x},${toY(curve[i].bhReturnPct).toFixed(1)}`);
    }
    const lastIdx = curve.length - 1;
    if (lastIdx % step !== 0) {
      const x = toX(lastIdx).toFixed(1);
      stratSegs.push(`L${x},${toY(curve[lastIdx].strategyReturnPct).toFixed(1)}`);
      bhSegs.push(`L${x},${toY(curve[lastIdx].bhReturnPct).toFixed(1)}`);
    }

    const ticks = [maxVal, (maxVal + minVal) / 2, minVal];
    return {
      minV: minVal,
      maxV: maxVal,
      stratPath: stratSegs.join(' '),
      bhPath: bhSegs.join(' '),
      zeroY: toY(0),
      yTicks: ticks,
    };
  }, [curve, plotH, plotW]);

  if (curve.length < 2) {
    return (
      <div className="diag-box" style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
        回测区间交易日较少，暂无净值曲线可绘制
      </div>
    );
  }

  const activeIdx = hoverIdx !== null ? Math.min(curve.length - 1, Math.max(0, hoverIdx)) : curve.length - 1;
  const activePt = curve[activeIdx];
  const range = Math.max(0.01, maxV - minV);
  const activeX = padL + (activeIdx / (curve.length - 1)) * plotW;
  const activeStratY = padT + ((maxV - activePt.strategyReturnPct) / range) * plotH;
  const activeBhY = padT + ((maxV - activePt.bhReturnPct) / range) * plotH;
  const spread = activePt.strategyReturnPct - activePt.bhReturnPct;
  const midPt = curve[Math.floor((curve.length - 1) / 2)];

  return (
    <div className="bt-equity-wrap">
      <div className="bt-equity-legend mono">
        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{activePt.time}</span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: 'var(--up-color)', height: 3 }} />
          S5-Pro × R4:{' '}
          <strong className={activePt.strategyReturnPct >= 0 ? 'up' : 'down'}>
            {fmtSignedPct(activePt.strategyReturnPct)}
          </strong>
        </span>
        <span className="legend-item">
          <span className="sector-legend-dash" />
          同期死拿(含分红):{' '}
          <strong className={activePt.bhReturnPct >= 0 ? 'up' : 'down'}>
            {fmtSignedPct(activePt.bhReturnPct)}
          </strong>
        </span>
        <span className="legend-item" style={{ marginLeft: 'auto' }}>
          超额:{' '}
          <strong className={spread >= 0 ? 'up' : 'down'}>{fmtSignedPct(spread)}</strong>
        </span>
      </div>

      <svg
        className="bt-equity-svg"
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const ratio = Math.min(1, Math.max(0, (relX - padL) / plotW));
          setHoverIdx(Math.round(ratio * (curve.length - 1)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal gridlines */}
        {yTicks.map((t, i) => {
          const y = padT + ((maxV - t) / range) * plotH;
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

        {/* Zero baseline */}
        <line
          x1={padL}
          y1={zeroY.toFixed(1)}
          x2={width - padR}
          y2={zeroY.toFixed(1)}
          stroke="var(--border-strong)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Buy & Hold benchmark dashed curve */}
        <path
          d={bhPath}
          fill="none"
          stroke="var(--text-muted)"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />

        {/* Strategy solid curve */}
        <path
          d={stratPath}
          fill="none"
          stroke="var(--up-color)"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />

        {/* Hover crosshair */}
        {hoverIdx !== null && (
          <line
            x1={activeX.toFixed(1)}
            y1={padT}
            x2={activeX.toFixed(1)}
            y2={height - padB}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}
        <circle cx={activeX.toFixed(1)} cy={activeBhY.toFixed(1)} r="3" fill="var(--text-muted)" />
        <circle cx={activeX.toFixed(1)} cy={activeStratY.toFixed(1)} r="3.8" fill="var(--up-color)" />

        {/* X-axis dates */}
        <text x={padL} y={height - 7} fontSize="10" fill="var(--text-muted)" className="mono">
          {curve[0].time}
        </text>
        <text
          x={padL + plotW / 2}
          y={height - 7}
          textAnchor="middle"
          fontSize="10"
          fill="var(--text-muted)"
          className="mono"
        >
          {midPt.time}
        </text>
        <text
          x={width - padR}
          y={height - 7}
          textAnchor="end"
          fontSize="10"
          fill="var(--text-muted)"
          className="mono"
        >
          {curve[curve.length - 1].time}
        </text>
      </svg>
    </div>
  );
}

export function BacktestModal({
  analysis,
  bundle,
  allAnalyses,
  allBundles,
  params,
  sharedCash,
  cashFloor,
  stockCount,
  initialStartDate,
  initialEndDate,
  initialTab = 'single',
  onRangeChange,
  onClose,
}: BacktestModalProps) {
  const [activeTab, setActiveTab] = useState<BacktestModalTab>(initialTab);
  const [rollingWindowYears, setRollingWindowYears] = useState<RollingWindowYears>(3);
  const [rollingStepDays, setRollingStepDays] = useState<number>(20);
  const [startDate, setStartDate] = useState<string>(initialStartDate);
  const [endDate, setEndDate] = useState<string | null>(initialEndDate);
  const [extendedBars, setExtendedBars] = useState<EnrichedBar[] | null>(null);
  const [backfillAttemptedEarliest, setBackfillAttemptedEarliest] = useState<string | null>(null);
  const [portfolioExtendedMap, setPortfolioExtendedMap] = useState<Record<string, EnrichedBar[]>>({});
  const [portfolioBackfillAttempted, setPortfolioBackfillAttempted] = useState<string | null>(null);
  const [portfolioCashWan, setPortfolioCashWan] = useState<number>(() =>
    Number((sharedCash / 10000).toFixed(1)),
  );
  const [portfolioFloorWan, setPortfolioFloorWan] = useState<number>(() =>
    Number((cashFloor / 10000).toFixed(1)),
  );
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('all');

  const portfolioAnalyses = useMemo(
    () => (allAnalyses && allAnalyses.length > 0 ? allAnalyses : [analysis]),
    [allAnalyses, analysis],
  );
  const portfolioBundles = useMemo(
    () => (allBundles && Object.keys(allBundles).length > 0 ? allBundles : { [bundle.code]: bundle }),
    [allBundles, bundle],
  );

  const activeBars = extendedBars ?? portfolioExtendedMap[analysis.position.code] ?? analysis.dailyBars;
  const earliestBarDate = activeBars[0]?.time ?? '';
  const latestBarDate = activeBars[activeBars.length - 1]?.time ?? analysis.orderPlan.lastDate;

  // In Rolling Audit & Ex-Div Fill tabs, target ~10+ years of daily bars (2015-01-01 onward)
  const needsTenYearBars = activeTab === 'rolling' || activeTab === 'exdiv';
  const backfillTargetDate = needsTenYearBars ? '2015-01-01' : startDate;
  const backfillMaxRounds = needsTenYearBars || startDate < '2021-01-01' ? 5 : 2;

  const neededEarliest = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(backfillTargetDate)) return '';
    // Need ~110 calendar days before targetDate so MA60 is warmed up
    const [y, m, d] = backfillTargetDate.split('-').map(Number);
    return new Date(Date.UTC(y, (m || 1) - 1, (d || 1) - 110)).toISOString().slice(0, 10);
  }, [backfillTargetDate]);

  const needsBackfill = useMemo(() => {
    if (activeTab === 'portfolio') return false;
    const first = activeBars[0]?.time;
    if (!first || !neededEarliest) return false;
    return first > neededEarliest;
  }, [activeTab, activeBars, neededEarliest]);

  useEffect(() => {
    if (!needsBackfill || !neededEarliest || backfillAttemptedEarliest === neededEarliest) return;
    let cancelled = false;
    fetchExtendedDailyBars(
      bundle.symbol,
      bundle.dailyBars,
      backfillTargetDate,
      bundle.dividends,
      backfillMaxRounds,
    )
      .then((mergedDaily) => {
        if (cancelled) return;
        if (mergedDaily.length > bundle.dailyBars.length) {
          const enriched = enrichDailyBars(
            mergedDaily,
            bundle.dividends,
            bundle.quote,
            bundle.valuations,
            bundle.bondYields,
            { code: bundle.code, divsPerYear: analysis.position.divsPerYear },
          );
          setExtendedBars(enriched);
        }
        setBackfillAttemptedEarliest(neededEarliest);
      })
      .catch(() => {
        if (!cancelled) setBackfillAttemptedEarliest(neededEarliest);
      });
    return () => {
      cancelled = true;
    };
  }, [
    needsBackfill,
    neededEarliest,
    backfillAttemptedEarliest,
    bundle,
    backfillTargetDate,
    backfillMaxRounds,
    analysis.position.divsPerYear,
  ]);

  // Parallel multi-stock backfill when Portfolio Joint Backtest needs deeper history
  const portfolioNeedsBackfill = useMemo(() => {
    if (activeTab !== 'portfolio' || !neededEarliest) return false;
    return portfolioAnalyses.some((a) => {
      const curBars =
        portfolioExtendedMap[a.position.code] ??
        (a.position.code === analysis.position.code ? extendedBars : null) ??
        a.dailyBars;
      const first = curBars[0]?.time;
      return Boolean(first && first > neededEarliest);
    });
  }, [activeTab, neededEarliest, portfolioAnalyses, portfolioExtendedMap, extendedBars, analysis.position.code]);

  useEffect(() => {
    if (!portfolioNeedsBackfill || !neededEarliest || portfolioBackfillAttempted === neededEarliest) {
      return;
    }
    let cancelled = false;
    const tasks = portfolioAnalyses.map(async (a) => {
      const b = portfolioBundles[a.position.code];
      if (!b) return null;
      const curBars = portfolioExtendedMap[a.position.code] ?? a.dailyBars;
      if (curBars[0]?.time && curBars[0].time <= neededEarliest) return null;
      const mergedDaily = await fetchExtendedDailyBars(
        b.symbol,
        b.dailyBars,
        startDate,
        b.dividends,
        backfillMaxRounds,
      );
      if (mergedDaily.length > b.dailyBars.length) {
        const enriched = enrichDailyBars(
          mergedDaily,
          b.dividends,
          b.quote,
          b.valuations,
          b.bondYields,
          { code: b.code, divsPerYear: a.position.divsPerYear },
        );
        return { code: a.position.code, enriched };
      }
      return null;
    });

    void Promise.allSettled(tasks).then((settled) => {
      if (cancelled) return;
      const updates: Record<string, EnrichedBar[]> = {};
      for (const s of settled) {
        if (s.status === 'fulfilled' && s.value) {
          updates[s.value.code] = s.value.enriched;
        }
      }
      if (Object.keys(updates).length > 0) {
        setPortfolioExtendedMap((prev) => ({ ...prev, ...updates }));
      }
      setPortfolioBackfillAttempted(neededEarliest);
    });

    return () => {
      cancelled = true;
    };
  }, [
    portfolioNeedsBackfill,
    neededEarliest,
    portfolioBackfillAttempted,
    portfolioAnalyses,
    portfolioBundles,
    portfolioExtendedMap,
    startDate,
    backfillMaxRounds,
  ]);

  const isSingleBackfilling = needsBackfill && backfillAttemptedEarliest !== neededEarliest;
  const isPortfolioBackfilling =
    portfolioNeedsBackfill && portfolioBackfillAttempted !== neededEarliest;
  const isBackfilling = activeTab === 'portfolio' ? isPortfolioBackfilling : isSingleBackfilling;

  const defaultOpts = useMemo(
    () =>
      buildDefaultBacktestOptions(
        activeBars,
        startDate,
        analysis.position,
        sharedCash,
        cashFloor,
        stockCount,
        endDate,
      ),
    [activeBars, startDate, endDate, analysis.position, sharedCash, cashFloor, stockCount],
  );

  // User overrides on top of defaults (null = follow default)
  const [overrideBaseShares, setOverrideBaseShares] = useState<number | null>(null);
  const [overrideUnitShares, setOverrideUnitShares] = useState<number | null>(null);
  const [overrideCashWan, setOverrideCashWan] = useState<number | null>(null);
  const [entryPriceMode, setEntryPriceMode] = useState<'close' | 'open'>('close');
  const [enableR4, setEnableR4] = useState(true);

  const effectiveOptions = useMemo<BacktestOptions>(() => {
    const initCash =
      overrideCashWan !== null ? Math.max(0, Math.round(overrideCashWan * 10000)) : defaultOpts.initCash;
    const floorRatio = sharedCash > 0 ? Math.min(0.85, Math.max(0.25, cashFloor / sharedCash)) : 0.5;
    return {
      entryDate: startDate,
      endDate,
      entryPriceMode,
      initBaseShares: overrideBaseShares ?? defaultOpts.initBaseShares,
      unitShares: overrideUnitShares ?? defaultOpts.unitShares,
      initCash,
      cashFloor: Math.round((initCash * floorRatio) / 1000) * 1000,
      enableR4,
      enableMmfYield: true,
    };
  }, [
    startDate,
    endDate,
    defaultOpts,
    entryPriceMode,
    overrideBaseShares,
    overrideUnitShares,
    overrideCashWan,
    sharedCash,
    cashFloor,
    enableR4,
  ]);

  const result = useMemo(
    () => (activeTab === 'single' ? runBacktestFromDate(activeBars, effectiveOptions, params) : null),
    [activeTab, activeBars, effectiveOptions, params],
  );

  const rollingAudit = useMemo(() => {
    if (activeTab !== 'rolling') return null;
    const { entryDate: _e, endDate: _d, ...baseOpts } = effectiveOptions;
    void _e;
    void _d;
    return runRollingWindowAudit(activeBars, baseOpts, params, {
      windowYears: rollingWindowYears,
      stepTradingDays: rollingStepDays,
    });
  }, [activeTab, activeBars, effectiveOptions, params, rollingWindowYears, rollingStepDays]);

  const portfolioResult = useMemo(() => {
    if (activeTab !== 'portfolio') return null;
    const stockInputs: PortfolioBacktestStockInput[] = portfolioAnalyses.map((a) => ({
      position: a.position,
      bars:
        portfolioExtendedMap[a.position.code] ??
        (a.position.code === analysis.position.code && extendedBars ? extendedBars : a.dailyBars),
    }));
    return runPortfolioBacktest(
      stockInputs,
      {
        entryDate: startDate,
        endDate,
        entryPriceMode,
        initCash: Math.max(0, Math.round(portfolioCashWan * 10000)),
        cashFloor: Math.max(0, Math.round(portfolioFloorWan * 10000)),
        enableR4,
        enableMmfYield: true,
      },
      params,
    );
  }, [
    activeTab,
    portfolioAnalyses,
    portfolioExtendedMap,
    analysis.position.code,
    extendedBars,
    startDate,
    endDate,
    entryPriceMode,
    portfolioCashWan,
    portfolioFloorWan,
    enableR4,
    params,
  ]);

  const exDivSummary = useMemo(() => {
    if (activeTab !== 'exdiv') return null;
    return analyzeExDividendHistory(
      analysis.position.code,
      analysis.position.name,
      activeBars,
      bundle.dividends,
    );
  }, [activeTab, analysis.position.code, analysis.position.name, activeBars, bundle.dividends]);

  const filteredTrades = useMemo(() => {
    if (!result) return [];
    switch (tradeFilter) {
      case 'all':
        return result.trades;
      case 'buy':
        return result.trades.filter((t) => t.kind === 'INIT_BASE' || t.kind === 'B_S5');
      case 'sell':
        return result.trades.filter(
          (t) => t.kind === 'S_SHALLOW' || t.kind === 'S_KEEP1' || t.kind === 'S_FLOOR',
        );
      case 'r4':
        return result.trades.filter((t) => t.kind === 'B_R4' || t.kind === 'S_R4');
      case 'div':
        return result.trades.filter((t) => t.kind === 'DIVIDEND');
    }
  }, [result, tradeFilter]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const totalSellCount = result
    ? result.shallowSellCount + result.deepKeepCount + result.floorSellCount
    : 0;
  const totalR4Count = result ? result.r4BuyCount + result.r4SellCount : 0;

  const handleStartDateChange = (val: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
    setStartDate(val);
    const nextEnd = endDate && endDate <= val ? null : endDate;
    if (nextEnd !== endDate) setEndDate(nextEnd);
    onRangeChange(val, nextEnd);
  };

  const handleEndDateChange = (val: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
    setEndDate(val);
    onRangeChange(startDate, val);
  };

  const handleSelectEndLatest = () => {
    setEndDate(null);
    onRangeChange(startDate, null);
  };

  const handleDrillDownOpening = (entry: string, end: string) => {
    if (overrideBaseShares === null) setOverrideBaseShares(effectiveOptions.initBaseShares);
    if (overrideUnitShares === null) setOverrideUnitShares(effectiveOptions.unitShares);
    if (overrideCashWan === null) {
      setOverrideCashWan(Number((effectiveOptions.initCash / 10000).toFixed(2)));
    }
    setStartDate(entry);
    setEndDate(end);
    onRangeChange(entry, end);
    setActiveTab('single');
  };

  const handleDrillDownExDate = (exDate: string) => {
    setStartDate(exDate);
    setEndDate(null);
    onRangeChange(exDate, null);
    setActiveTab('single');
  };

  const handlePortfolioQuickRange = (years: 1 | 3 | 5 | 'all') => {
    let nextStart = '2016-01-01';
    if (years !== 'all' && /^\d{4}-\d{2}-\d{2}$/.test(latestBarDate)) {
      const [y, m, d] = latestBarDate.split('-').map(Number);
      const targetY = y - years;
      const maxDay = new Date(Date.UTC(targetY, m, 0)).getUTCDate();
      nextStart = `${String(targetY).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
    }
    setStartDate(nextStart);
    setEndDate(null);
    onRangeChange(nextStart, null);
  };

  const displayTradingDays =
    activeTab === 'portfolio' ? portfolioResult?.tradingDays : result?.tradingDays;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="backtest-modal"
        className="modal-card bt-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="回测买点、滚动体检、组合联合与除息填权统计"
      >
        {/* Header with Mode Switcher & Inline Editable Start / End Dates */}
        <div className="panel-header">
          <div className="bt-header-main">
            <h2 className="panel-title">
              <History size={15} />
              {activeTab === 'portfolio' ? (
                <>回测 · 组合联合 ({portfolioAnalyses.length}股)</>
              ) : (
                <>
                  回测 · {analysis.position.name}
                  <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>
                    {analysis.position.code}
                  </span>
                </>
              )}
            </h2>

            <div className="segmented" role="tablist" aria-label="回测模式切换">
              <button
                id="tab-bt-single"
                type="button"
                role="tab"
                aria-selected={activeTab === 'single'}
                className={`seg-btn ${activeTab === 'single' ? 'active' : ''}`}
                onClick={() => setActiveTab('single')}
              >
                单区间
              </button>
              <button
                id="tab-bt-rolling"
                type="button"
                role="tab"
                aria-selected={activeTab === 'rolling'}
                className={`seg-btn ${activeTab === 'rolling' ? 'active' : ''}`}
                onClick={() => setActiveTab('rolling')}
              >
                滚动体检
              </button>
              <button
                id="tab-bt-portfolio"
                type="button"
                role="tab"
                aria-selected={activeTab === 'portfolio'}
                className={`seg-btn ${activeTab === 'portfolio' ? 'active' : ''}`}
                onClick={() => setActiveTab('portfolio')}
              >
                组合联合
              </button>
              <button
                id="tab-bt-exdiv"
                type="button"
                role="tab"
                aria-selected={activeTab === 'exdiv'}
                className={`seg-btn ${activeTab === 'exdiv' ? 'active' : ''}`}
                onClick={() => setActiveTab('exdiv')}
              >
                除息填权
              </button>
            </div>

            {(activeTab === 'single' || activeTab === 'portfolio') && (
              <div className="bt-date-range-bar" aria-label="回测起止日期">
                <input
                  id="inp-bt-start"
                  type="date"
                  className="bt-date-input mono"
                  aria-label="回测起点日期"
                  value={startDate}
                  max={endDate ?? latestBarDate}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                />
                <span className="bt-date-arrow" aria-hidden="true">
                  →
                </span>
                <input
                  id="inp-bt-end"
                  type="date"
                  className={`bt-date-input mono ${endDate === null ? 'is-latest' : ''}`}
                  aria-label="回测终点日期"
                  value={endDate ?? latestBarDate}
                  min={startDate}
                  max={latestBarDate}
                  onChange={(e) => handleEndDateChange(e.target.value)}
                />
                <button
                  id="btn-bt-end-latest"
                  type="button"
                  className={`bt-latest-chip ${endDate === null ? 'active' : ''}`}
                  onClick={handleSelectEndLatest}
                  title="终点始终跟随最新交易日"
                >
                  至今
                </button>
                {displayTradingDays !== undefined && (
                  <span id="bt-trading-days" className="bt-days-text mono">
                    （{displayTradingDays} 交易日）
                  </span>
                )}
              </div>
            )}

            {isBackfilling && (
              <span className="badge badge-sell-soft" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <RefreshCw size={11} className="spin" />
                {needsTenYearBars
                  ? '正在补拉近10年历史日线...'
                  : activeTab === 'portfolio'
                    ? '正在补拉全组合历史日线...'
                    : '正在补拉更早历史日线...'}
              </span>
            )}
          </div>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body bt-modal-body">
          {/* Editable Simulation Parameters Bar (Shared by Single Range & Rolling Audit) */}
          {(activeTab === 'single' || activeTab === 'rolling') && (
            <div className="bt-params-bar">
              <label className="bt-param-field">
                <span>初始底仓(股)</span>
                <input
                  id="inp-bt-base"
                  type="number"
                  className="input"
                  step={100}
                  min={0}
                  value={effectiveOptions.initBaseShares}
                  onChange={(e) => setOverrideBaseShares(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>

              <label className="bt-param-field">
                <span>单格(股)</span>
                <input
                  id="inp-bt-unit"
                  type="number"
                  className="input"
                  step={100}
                  min={100}
                  value={effectiveOptions.unitShares}
                  onChange={(e) => setOverrideUnitShares(Math.max(100, Number(e.target.value) || 100))}
                />
              </label>

              <label className="bt-param-field">
                <span>初始现金池(万)</span>
                <input
                  id="inp-bt-cash"
                  type="number"
                  className="input"
                  step={1}
                  min={0}
                  value={Number((effectiveOptions.initCash / 10000).toFixed(1))}
                  onChange={(e) => setOverrideCashWan(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>

              <div className="bt-param-field">
                <span>建仓价格</span>
                <div className="segmented">
                  <button
                    type="button"
                    className={`seg-btn ${entryPriceMode === 'close' ? 'active' : ''}`}
                    onClick={() => setEntryPriceMode('close')}
                  >
                    收盘价
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${entryPriceMode === 'open' ? 'active' : ''}`}
                    onClick={() => setEntryPriceMode('open')}
                  >
                    开盘价
                  </button>
                </div>
              </div>

              <label className="bt-r4-toggle">
                <input
                  id="chk-bt-r4"
                  type="checkbox"
                  checked={enableR4}
                  onChange={(e) => setEnableR4(e.target.checked)}
                />
                <span>R4-Reserve 股息率调底仓</span>
              </label>
            </div>
          )}

          {activeTab === 'exdiv' ? (
            <ExDivFillPanel
              summary={exDivSummary}
              isBackfilling={isSingleBackfilling}
              earliestBarDate={earliestBarDate}
              latestBarDate={latestBarDate}
              onDrillDownExDate={handleDrillDownExDate}
            />
          ) : activeTab === 'portfolio' ? (
            <PortfolioBacktestPanel
              result={portfolioResult}
              positions={portfolioAnalyses.map((a) => a.position)}
              cashWan={portfolioCashWan}
              floorWan={portfolioFloorWan}
              entryPriceMode={entryPriceMode}
              enableR4={enableR4}
              isBackfilling={isPortfolioBackfilling}
              latestDate={latestBarDate}
              onCashWanChange={setPortfolioCashWan}
              onFloorWanChange={setPortfolioFloorWan}
              onEntryPriceModeChange={setEntryPriceMode}
              onEnableR4Change={setEnableR4}
              onQuickRangeSelect={handlePortfolioQuickRange}
            />
          ) : activeTab === 'rolling' ? (
            <RollingAuditPanel
              audit={rollingAudit}
              windowYears={rollingWindowYears}
              stepTradingDays={rollingStepDays}
              isBackfilling={isBackfilling}
              availableBarCount={activeBars.length}
              earliestBarDate={earliestBarDate}
              latestBarDate={latestBarDate}
              onWindowYearsChange={setRollingWindowYears}
              onStepChange={setRollingStepDays}
              onDrillDownOpening={handleDrillDownOpening}
            />
          ) : !result ? (
            <div className="diag-box" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
              {endDate !== null && endDate <= startDate
                ? '所选终点日期需晚于起点日期（至少包含 2 个交易日），请调整日期或点击「至今」。'
                : '当前区间数据不足（至少需 2 个交易日），无法生成回测结果。'}
            </div>
          ) : (
            <>
              {result.ma60WarmupPartial && (
                <div className="diag-box r4-sell" style={{ fontSize: 11.5 }}>
                  提示：所选买点靠近最早已拉取日线，前几十个交易日 MA60 尚在预热中，熊市 1.5× 熔断将在 MA60 就绪后生效。
                </div>
              )}

              {/* 6-Card Performance Scorecard */}
              <div id="bt-kpi-grid" className="bt-kpi-grid">
                <div className="bt-kpi-card">
                  <div className="bt-kpi-label">策略总收益</div>
                  <div
                    id="bt-total-return"
                    className={`bt-kpi-val mono ${
                      result.totalReturnPct > 0 ? 'up' : result.totalReturnPct < 0 ? 'down' : 'flat'
                    }`}
                  >
                    {fmtSignedPct(result.totalReturnPct)}
                  </div>
                  <div className="bt-kpi-sub mono">
                    盈亏 {fmtWan(result.netProfit, true)}（{fmtWan(result.initialCapital)} →{' '}
                    {fmtWan(result.finalEquity)}）
                  </div>
                </div>

                <div className="bt-kpi-card">
                  <div className="bt-kpi-label">年化收益率 (CAGR)</div>
                  <div
                    className={`bt-kpi-val mono ${
                      result.annualizedReturnPct === null
                        ? 'flat'
                        : result.annualizedReturnPct > 0
                          ? 'up'
                          : result.annualizedReturnPct < 0
                            ? 'down'
                            : 'flat'
                    }`}
                  >
                    {result.annualizedReturnPct !== null
                      ? fmtSignedPct(result.annualizedReturnPct)
                      : '区间较短'}
                  </div>
                  <div className="bt-kpi-sub mono">
                    建仓价 {result.entryRawPrice.toFixed(2)} → {endDate === null ? '现价' : '终点价'}{' '}
                    {result.endRawPrice.toFixed(2)}（{result.calendarDays} 天）
                  </div>
                </div>

                <div className="bt-kpi-card">
                  <div className="bt-kpi-label">策略最大回撤</div>
                  <div className="bt-kpi-val mono down">{result.maxDrawdownPct.toFixed(2)}%</div>
                  <div className="bt-kpi-sub mono">
                    {result.maxDrawdownPct < 0
                      ? `${result.maxDrawdownPeakDate.slice(2)} → ${result.maxDrawdownTroughDate.slice(2)}`
                      : '区间内无回撤'}
                  </div>
                </div>

                <div className="bt-kpi-card">
                  <div className="bt-kpi-label">对比同期满仓死拿</div>
                  <div
                    className={`bt-kpi-val mono ${
                      result.alphaReturnPct > 0 ? 'up' : result.alphaReturnPct < 0 ? 'down' : 'flat'
                    }`}
                    style={{ display: 'flex', alignItems: 'center', gap: 5 }}
                  >
                    {result.alphaReturnPct >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                    超额 {fmtSignedPct(result.alphaReturnPct)}
                  </div>
                  <div className="bt-kpi-sub mono">
                    死拿 {fmtSignedPct(result.bhReturnPct)} · 回撤
                    {result.drawdownSavedPct >= 0
                      ? `少跌 ${result.drawdownSavedPct.toFixed(2)}%`
                      : `多跌 ${Math.abs(result.drawdownSavedPct).toFixed(2)}%`}
                  </div>
                </div>

                <div className="bt-kpi-card">
                  <div className="bt-kpi-label">收益来源与频次</div>
                  <div className="bt-kpi-sub mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                    做T {fmtMoney(result.realizedTPnl, true)} · 分红 +{fmtMoney(result.totalDividends)}
                  </div>
                  <div className="bt-kpi-sub mono">
                    货基 +{fmtMoney(result.totalMmfInterest)} · 买{result.buyCount}/卖{totalSellCount}
                    （留1×{result.deepKeepCount}）/R4×{totalR4Count}
                  </div>
                </div>

                <div className="bt-kpi-card">
                  <div className="bt-kpi-label">期末持仓结构</div>
                  <div className="bt-kpi-sub mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                    底仓 {result.finalBaseShares}股
                    {result.extraBaseSharesFromKeep > 0 ? ` (+${result.extraBaseSharesFromKeep}留1)` : ''}
                    {result.finalTShares > 0 ? ` · T仓 ${result.finalTShares}股` : ' · T仓空'}
                  </div>
                  <div className="bt-kpi-sub mono">
                    现金池 {fmtWan(result.finalCash)} · 税费 {fmtMoney(result.totalFees)}
                  </div>
                </div>
              </div>

              {/* Dual-Line Equity Comparison Curve */}
              <BacktestEquitySvg curve={result.equityCurve} />

              {/* Filterable Trade & Dividend Log */}
              <div>
                <div className="bt-log-header">
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                    交易与分红流水（共 {result.trades.length} 笔）
                  </div>
                  <div className="bt-filter-pills">
                    {(
                      [
                        { id: 'all', label: `全部 (${result.trades.length})` },
                        { id: 'buy', label: `建仓/买入 (${1 + result.buyCount})` },
                        { id: 'sell', label: `止盈卖出 (${totalSellCount})` },
                        { id: 'r4', label: `R4调仓 (${totalR4Count})` },
                        { id: 'div', label: `分红 (${result.dividendCount})` },
                      ] as Array<{ id: TradeFilter; label: string }>
                    ).map((f) => (
                      <button
                        key={f.id}
                        id={`bt-filter-${f.id}`}
                        type="button"
                        className={`sector-mini-action ${tradeFilter === f.id ? 'active' : ''}`}
                        onClick={() => setTradeFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bt-table-wrap">
                  <table className="bt-table">
                    <thead>
                      <tr>
                        <th>日期</th>
                        <th>动作</th>
                        <th style={{ textAlign: 'right' }}>成交价</th>
                        <th style={{ textAlign: 'right' }}>股数</th>
                        <th style={{ textAlign: 'right' }}>金额</th>
                        <th style={{ textAlign: 'right' }}>单笔盈亏</th>
                        <th style={{ textAlign: 'right' }}>期末底仓/T仓/现金</th>
                        <th>明细说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTrades.length === 0 ? (
                        <tr>
                          <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 18 }}>
                            该筛选条件下暂无记录
                          </td>
                        </tr>
                      ) : (
                        filteredTrades.map((t) => (
                          <tr key={t.id}>
                            <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                              {t.date}
                            </td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <span className={`badge ${getTradeBadgeClass(t.kind)} mono`}>
                                {t.badge}
                              </span>
                            </td>
                            <td className="mono" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              {t.kind === 'DIVIDEND' ? `${t.price.toFixed(3)}/股` : t.price.toFixed(2)}
                            </td>
                            <td className="mono" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              {t.shares}
                            </td>
                            <td className="mono" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              {fmtMoney(t.amount)}
                            </td>
                            <td
                              className={`mono ${
                                t.realizedPnl === null
                                  ? 'flat'
                                  : t.realizedPnl > 0
                                    ? 'up'
                                    : t.realizedPnl < 0
                                      ? 'down'
                                      : 'flat'
                              }`}
                              style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600 }}
                            >
                              {t.realizedPnl !== null ? fmtMoney(t.realizedPnl, true) : '—'}
                            </td>
                            <td className="mono" style={{ textAlign: 'right', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                              {t.baseSharesAfter} / {t.tSharesAfter} / {(t.cashAfter / 10000).toFixed(1)}万
                            </td>
                            <td style={{ color: 'var(--text-secondary)', minWidth: 200 }}>{t.detail}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ marginRight: 'auto', fontSize: 11.5, color: 'var(--text-muted)' }}>
            口径：未复权真实成交价 · 佣金万1.5（最低5元）+ 卖出印花税万5 · 闲置现金按 2% 货基计息
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
