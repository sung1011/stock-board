import type { EnrichedBar, StrategyParams } from '../types/stock';
import {
  findEndBarIndex,
  runBacktestFromDate,
  type BacktestOptions,
  type BacktestResult,
} from './backtest';

export type RollingWindowYears = 1 | 2 | 3 | 5;

export interface RollingAuditConfig {
  windowYears: RollingWindowYears;
  /** Number of trading days between consecutive simulated openings (e.g. 20 ≈ 1 month) */
  stepTradingDays: number;
}

export interface RollingWindowSample {
  entryDate: string;
  endDate: string;
  entryRawPrice: number;
  endRawPrice: number;
  entryDyPct: number;
  tradingDays: number;
  calendarDays: number;
  totalReturnPct: number;
  cagrPct: number;
  maxDrawdownPct: number;
  sharpe: number | null;
  bhTotalReturnPct: number;
  bhCagrPct: number;
  bhMaxDrawdownPct: number;
  bhSharpe: number | null;
  alphaReturnPct: number;
  alphaCagrPct: number;
  drawdownSavedPct: number;
  buyCount: number;
  tierBuyCounts: [number, number, number, number];
  maxTierReached: number;
  totalSellCount: number;
  deepKeepCount: number;
  r4RebalanceCount: number;
  minCash: number;
  maxCashUsed: number;
  cashFloorHit: boolean;
  totalDividends: number;
  realizedTPnl: number;
}

export interface RollingAuditSummary {
  windowYears: RollingWindowYears;
  stepTradingDays: number;
  windowCount: number;
  dataStartDate: string;
  dataEndDate: string;
  totalTradingDays: number;

  // Win rates
  positiveRatePct: number;
  beatBhRatePct: number;
  beatBhSharpeRatePct: number;

  // Return & Risk distribution
  medianCagrPct: number;
  meanCagrPct: number;
  p10CagrPct: number;
  p25CagrPct: number;
  p75CagrPct: number;
  p90CagrPct: number;
  bhMedianCagrPct: number;
  bhMeanCagrPct: number;
  medianTotalReturnPct: number;
  bhMedianTotalReturnPct: number;

  meanMaxDdPct: number;
  medianMaxDdPct: number;
  bhMeanMaxDdPct: number;
  avgDdSavedPct: number;

  medianSharpe: number | null;
  bhMedianSharpe: number | null;

  // Funnel & cash-pool pressure metrics
  tierHitWindows: [number, number, number, number];
  tierHitRatePct: [number, number, number, number];
  tierAvgBuysPerWindow: [number, number, number, number];
  peakCashUsedMax: number;
  peakCashUsedP90: number;
  minCashWorst: number;
  cashFloorHitCount: number;
  cashFloorHitRatePct: number;

  // Extreme benchmark openings for 1-click drill-down
  worstOpening: RollingWindowSample;
  bestOpening: RollingWindowSample;
  deepestDdOpening: RollingWindowSample;
  bestAlphaOpening: RollingWindowSample;

  samples: RollingWindowSample[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function shiftDateYears(ymd: string, deltaYears: number): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const y = Number(m[1]) + deltaYears;
  const mon = Number(m[2]);
  const day = Number(m[3]);
  const maxDay = new Date(Date.UTC(y, mon, 0)).getUTCDate();
  const safeDay = Math.min(day, maxDay);
  return `${String(y).padStart(4, '0')}-${String(mon).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = Math.max(0, Math.min(sorted.length - 1, p * (sorted.length - 1)));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const w = idx - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function toSample(res: BacktestResult): RollingWindowSample {
  const cagrPct = res.annualizedReturnPct ?? res.totalReturnPct;
  const bhCagrPct = res.bhAnnualizedReturnPct ?? res.bhReturnPct;
  return {
    entryDate: res.entryDate,
    endDate: res.endDate,
    entryRawPrice: res.entryRawPrice,
    endRawPrice: res.endRawPrice,
    entryDyPct: round2(res.entryDy * 100),
    tradingDays: res.tradingDays,
    calendarDays: res.calendarDays,
    totalReturnPct: res.totalReturnPct,
    cagrPct: round2(cagrPct),
    maxDrawdownPct: res.maxDrawdownPct,
    sharpe: res.sharpe,
    bhTotalReturnPct: res.bhReturnPct,
    bhCagrPct: round2(bhCagrPct),
    bhMaxDrawdownPct: res.bhMaxDrawdownPct,
    bhSharpe: res.bhSharpe,
    alphaReturnPct: res.alphaReturnPct,
    alphaCagrPct: round2(cagrPct - bhCagrPct),
    drawdownSavedPct: res.drawdownSavedPct,
    buyCount: res.buyCount,
    tierBuyCounts: res.tierBuyCounts,
    maxTierReached: res.maxTierReached,
    totalSellCount: res.shallowSellCount + res.deepKeepCount + res.floorSellCount,
    deepKeepCount: res.deepKeepCount,
    r4RebalanceCount: res.r4BuyCount + res.r4SellCount,
    minCash: res.minCash,
    maxCashUsed: res.maxCashUsed,
    cashFloorHit: res.cashFloorHit,
    totalDividends: res.totalDividends,
    realizedTPnl: res.realizedTPnl,
  };
}

/**
 * Runs a full-history rolling-window S5-Pro × R4-Reserve stress audit across every historical opening
 * spaced by `stepTradingDays`, eliminating starting-point luck and quantifying real worst-case & cash-pool pressure.
 */
export function runRollingWindowAudit(
  bars: EnrichedBar[],
  baseOptions: Omit<BacktestOptions, 'entryDate' | 'endDate'>,
  params: StrategyParams,
  auditConfig: RollingAuditConfig,
): RollingAuditSummary | null {
  if (bars.length < 120) return null;

  const step = Math.max(5, Math.round(auditConfig.stepTradingDays));
  const lastDate = bars[bars.length - 1].time;
  // Require at least ~60 bars of MA60 warmup if history has enough depth
  const warmupStart = bars.length > 320 ? 60 : 0;
  const minTradingDaysForWindow = Math.max(120, Math.round(auditConfig.windowYears * 200));

  const samples: RollingWindowSample[] = [];

  for (let startIdx = warmupStart; startIdx < bars.length - 60; startIdx += step) {
    const startBar = bars[startIdx];
    const targetEndDate = shiftDateYears(startBar.time, auditConfig.windowYears);
    if (targetEndDate > lastDate) break;

    const endIdx = findEndBarIndex(bars, targetEndDate);
    if (endIdx <= startIdx || endIdx - startIdx < minTradingDaysForWindow) continue;

    const res = runBacktestFromDate(
      bars,
      {
        ...baseOptions,
        entryDate: startBar.time,
        endDate: bars[endIdx].time,
      },
      params,
    );
    if (!res) continue;
    samples.push(toSample(res));
  }

  if (samples.length === 0) return null;

  const n = samples.length;
  const cagrs = samples.map((s) => s.cagrPct).sort((a, b) => a - b);
  const bhCagrs = samples.map((s) => s.bhCagrPct).sort((a, b) => a - b);
  const totRets = samples.map((s) => s.totalReturnPct).sort((a, b) => a - b);
  const bhTotRets = samples.map((s) => s.bhTotalReturnPct).sort((a, b) => a - b);
  const maxDds = samples.map((s) => s.maxDrawdownPct).sort((a, b) => a - b);
  const bhMaxDds = samples.map((s) => s.bhMaxDrawdownPct);
  const ddSavedList = samples.map((s) => s.drawdownSavedPct);
  const sharpes = samples
    .map((s) => s.sharpe)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const bhSharpes = samples
    .map((s) => s.bhSharpe)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);

  const positiveCount = samples.filter((s) => s.totalReturnPct > 0).length;
  const beatBhCount = samples.filter((s) => s.totalReturnPct >= s.bhTotalReturnPct).length;
  const sharpeComparable = samples.filter((s) => s.sharpe !== null && s.bhSharpe !== null);
  const beatBhSharpeCount = sharpeComparable.filter(
    (s) => (s.sharpe as number) >= (s.bhSharpe as number),
  ).length;

  const tierHitWindows: [number, number, number, number] = [0, 0, 0, 0];
  const tierTotalBuys: [number, number, number, number] = [0, 0, 0, 0];
  for (const s of samples) {
    for (let k = 0; k < 4; k++) {
      if (s.tierBuyCounts[k] > 0) tierHitWindows[k]++;
      tierTotalBuys[k] += s.tierBuyCounts[k];
    }
  }

  const cashUsages = samples.map((s) => s.maxCashUsed).sort((a, b) => a - b);
  const minCashWorst = Math.min(...samples.map((s) => s.minCash));
  const cashFloorHitCount = samples.filter((s) => s.cashFloorHit).length;

  let worstOpening = samples[0];
  let bestOpening = samples[0];
  let deepestDdOpening = samples[0];
  let bestAlphaOpening = samples[0];

  for (const s of samples) {
    if (s.cagrPct < worstOpening.cagrPct) worstOpening = s;
    if (s.cagrPct > bestOpening.cagrPct) bestOpening = s;
    if (s.maxDrawdownPct < deepestDdOpening.maxDrawdownPct) deepestDdOpening = s;
    if (s.alphaReturnPct > bestAlphaOpening.alphaReturnPct) bestAlphaOpening = s;
  }

  return {
    windowYears: auditConfig.windowYears,
    stepTradingDays: step,
    windowCount: n,
    dataStartDate: bars[0].time,
    dataEndDate: lastDate,
    totalTradingDays: bars.length,

    positiveRatePct: round2((positiveCount / n) * 100),
    beatBhRatePct: round2((beatBhCount / n) * 100),
    beatBhSharpeRatePct:
      sharpeComparable.length > 0 ? round2((beatBhSharpeCount / sharpeComparable.length) * 100) : 0,

    medianCagrPct: round2(percentile(cagrs, 0.5)),
    meanCagrPct: round2(mean(cagrs)),
    p10CagrPct: round2(percentile(cagrs, 0.1)),
    p25CagrPct: round2(percentile(cagrs, 0.25)),
    p75CagrPct: round2(percentile(cagrs, 0.75)),
    p90CagrPct: round2(percentile(cagrs, 0.9)),
    bhMedianCagrPct: round2(percentile(bhCagrs, 0.5)),
    bhMeanCagrPct: round2(mean(bhCagrs)),
    medianTotalReturnPct: round2(percentile(totRets, 0.5)),
    bhMedianTotalReturnPct: round2(percentile(bhTotRets, 0.5)),

    meanMaxDdPct: round2(mean(maxDds)),
    medianMaxDdPct: round2(percentile(maxDds, 0.5)),
    bhMeanMaxDdPct: round2(mean(bhMaxDds)),
    avgDdSavedPct: round2(mean(ddSavedList)),

    medianSharpe: sharpes.length > 0 ? round2(percentile(sharpes, 0.5)) : null,
    bhMedianSharpe: bhSharpes.length > 0 ? round2(percentile(bhSharpes, 0.5)) : null,

    tierHitWindows,
    tierHitRatePct: [
      round2((tierHitWindows[0] / n) * 100),
      round2((tierHitWindows[1] / n) * 100),
      round2((tierHitWindows[2] / n) * 100),
      round2((tierHitWindows[3] / n) * 100),
    ],
    tierAvgBuysPerWindow: [
      round2(tierTotalBuys[0] / n),
      round2(tierTotalBuys[1] / n),
      round2(tierTotalBuys[2] / n),
      round2(tierTotalBuys[3] / n),
    ],
    peakCashUsedMax: round2(cashUsages[cashUsages.length - 1] ?? 0),
    peakCashUsedP90: round2(percentile(cashUsages, 0.9)),
    minCashWorst: round2(minCashWorst),
    cashFloorHitCount,
    cashFloorHitRatePct: round2((cashFloorHitCount / n) * 100),

    worstOpening,
    bestOpening,
    deepestDdOpening,
    bestAlphaOpening,

    samples,
  };
}
