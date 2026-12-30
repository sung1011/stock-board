import type {
  AlertSeverity,
  BondYieldPoint,
  CustomBuyLevels,
  DailyBar,
  DividendNotice,
  DividendRecord,
  EnrichedBar,
  LiveOrderPlan,
  LiveQuote,
  NextBuyOrder,
  NextSellOrder,
  PortfolioReserveDetail,
  PortfolioReserveSummary,
  R3Zone,
  R4ActionGuidance,
  R4Zone,
  RawKlineBar,
  SignalMarker,
  SimulationStats,
  StockAnalysis,
  StockMarketBundle,
  StockPosition,
  StrategyParams,
  ValuationPoint,
  WeeklyEnrichedBar,
} from '../types/stock';

const DAY_MS = 86400000;

function parseDateMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function calcSma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
    }
    if (i >= period - 1) {
      out[i] = sum / period;
    }
  }
  return out;
}

export function calcMacd(
  closes: number[],
  fast = 12,
  slow = 26,
  signal = 9,
): { dif: Array<number | null>; dea: Array<number | null>; hist: Array<number | null> } {
  const n = closes.length;
  const dif: Array<number | null> = new Array(n).fill(null);
  const dea: Array<number | null> = new Array(n).fill(null);
  const hist: Array<number | null> = new Array(n).fill(null);
  if (n === 0) return { dif, dea, hist };

  const kFast = 2 / (fast + 1);
  const kSlow = 2 / (slow + 1);
  const kSig = 2 / (signal + 1);

  let emaFast = closes[0];
  let emaSlow = closes[0];
  let emaDea = 0;

  for (let i = 0; i < n; i++) {
    if (i === 0) {
      emaFast = closes[0];
      emaSlow = closes[0];
      emaDea = 0;
    } else {
      emaFast = closes[i] * kFast + emaFast * (1 - kFast);
      emaSlow = closes[i] * kSlow + emaSlow * (1 - kSlow);
      const curDif = emaFast - emaSlow;
      emaDea = curDif * kSig + emaDea * (1 - kSig);
    }
    if (i >= slow - 1) {
      const curDif = emaFast - emaSlow;
      dif[i] = curDif;
      dea[i] = emaDea;
      hist[i] = 2 * (curDif - emaDea);
    }
  }
  return { dif, dea, hist };
}

function findLatestByDate<T extends { date: string }>(sorted: T[], targetDate: string): T | null {
  if (sorted.length === 0) return null;
  let lo = 0;
  let hi = sorted.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].date <= targetDate) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? sorted[ans] : null;
}

export function calcQuantile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function calcRollingPercentileRank(
  values: Array<number | null>,
  windowSize: number,
  minPeriods = 30,
): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  for (let i = 0; i < values.length; i++) {
    const cur = values[i];
    if (cur === null || !Number.isFinite(cur)) continue;
    const start = Math.max(0, i - windowSize + 1);
    let count = 0;
    let le = 0;
    for (let j = start; j <= i; j++) {
      const v = values[j];
      if (v !== null && Number.isFinite(v)) {
        count++;
        if (v <= cur) le++;
      }
    }
    if (count >= minPeriods) {
      out[i] = le / count;
    }
  }
  return out;
}

export interface CleanDividendOptions {
  code?: string;
  divsPerYear?: number | null;
}

interface GroupedDividendEvent {
  exDate: string;
  ms: number;
  cashPerShare: number;
}

function normalizeDividendEvents(dividends: DividendRecord[]): GroupedDividendEvent[] {
  const byDate = new Map<string, number>();
  for (const d of dividends) {
    if (!d.exDate || !Number.isFinite(d.cashPerShare) || d.cashPerShare <= 0) continue;
    byDate.set(d.exDate, (byDate.get(d.exDate) ?? 0) + d.cashPerShare);
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([exDate, cashPerShare]) => ({
      exDate,
      ms: parseDateMs(exDate),
      cashPerShare,
    }));
}

function calcCleanAnnualDividendFromEvents(
  dateStr: string,
  events: GroupedDividendEvent[],
  options?: CleanDividendOptions,
): number {
  if (events.length === 0) return 0;
  const targetMs = parseDateMs(dateStr);
  const past = events.filter((e) => e.ms <= targetMs);
  if (past.length === 0) return 0;

  const code = options?.code?.trim();
  const explicitN =
    options?.divsPerYear !== undefined && options?.divsPerYear !== null && options.divsPerYear >= 1
      ? Math.floor(options.divsPerYear)
      : null;

  // CMB (600036) exact Colab Cell 9 transition rule: switched from 1x/year to 2x/year in 2026-01
  if (code === '600036' && (explicitN === null || explicitN === 2)) {
    if (dateStr >= '2026-01-16' && dateStr < '2026-07-10') {
      return 2.016;
    }
    if (dateStr >= '2026-07-10') {
      return past.slice(-2).reduce((sum, e) => sum + e.cashPerShare, 0);
    }
    return past[past.length - 1].cashPerShare;
  }

  // Ping An (601318) or any stock with explicit divsPerYear (e.g. 1, 2, 4)
  const n = explicitN ?? (code === '601318' ? 2 : null);
  if (n !== null) {
    return past.slice(-n).reduce((sum, e) => sum + e.cashPerShare, 0);
  }

  // Generic auto fallback: 365D rolling window
  const windowStart = targetMs - 365 * DAY_MS;
  let total = 0;
  for (const e of past) {
    if (e.ms > windowStart) total += e.cashPerShare;
  }
  return total;
}

/**
 * Clean annual cash dividend per share (matching Colab Cell 9 & Cell 10):
 * Sums the latest N payouts per year (`divsPerYear`) instead of a naive 365D sum
 * to prevent ex-date calendar drift or CMB's 2026 1x->2x transition from inflating DY.
 */
export function calcCleanAnnualDividend(
  dateStr: string,
  dividends: DividendRecord[],
  options?: CleanDividendOptions,
): number {
  return calcCleanAnnualDividendFromEvents(dateStr, normalizeDividendEvents(dividends), options);
}

export function calcRollingTtmDividend(dateStr: string, dividends: DividendRecord[]): number {
  const targetMs = parseDateMs(dateStr);
  const windowStart = targetMs - 365 * DAY_MS;
  let total = 0;
  for (const d of dividends) {
    const ms = parseDateMs(d.exDate);
    if (ms > windowStart && ms <= targetMs) {
      total += d.cashPerShare;
    }
  }
  return total;
}

export function enrichDailyBars(
  bars: DailyBar[],
  dividends: DividendRecord[],
  quote?: LiveQuote,
  valuations: ValuationPoint[] = [],
  bondYields: BondYieldPoint[] = [],
  divOptions?: CleanDividendOptions,
): EnrichedBar[] {
  const qfqCloses = bars.map((b) => b.close);
  const volumes = bars.map((b) => b.volume);
  const ma20s = calcSma(qfqCloses, 20);
  const ma60s = calcSma(qfqCloses, 60);
  const ma120s = calcSma(qfqCloses, 120);
  const volMa5s = calcSma(volumes, 5);
  const volMa20s = calcSma(volumes, 20);
  const macd = calcMacd(qfqCloses);
  const divEvents = normalizeDividendEvents(dividends);
  const resolvedDivOpts: CleanDividendOptions = {
    code: divOptions?.code ?? quote?.code,
    divsPerYear: divOptions?.divsPerYear,
  };

  const pbSeries: Array<number | null> = [];
  const peSeries: Array<number | null> = [];
  const dySeries: Array<number | null> = [];
  const bondSeries: Array<number | null> = [];
  const divTtmSeries: number[] = [];

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    let divTtm = calcCleanAnnualDividendFromEvents(b.time, divEvents, resolvedDivOpts);
    let dy = b.rawClose > 0 ? divTtm / b.rawClose : 0;

    if (dividends.length === 0 && quote?.dyTtm !== null && quote?.dyTtm !== undefined && quote.dyTtm > 0) {
      const approxDiv = quote.price * (quote.dyTtm / 100);
      divTtm = approxDiv;
      dy = b.rawClose > 0 ? approxDiv / b.rawClose : 0;
    }
    divTtmSeries.push(divTtm);
    dySeries.push(dy > 0 ? dy : null);

    // Valuation lookup (scale latest intraday bar if quote price moved beyond last valuation record)
    const valPt = findLatestByDate(valuations, b.time);
    let pb: number | null = valPt?.pb ?? null;
    let peTtm: number | null = valPt?.peTtm ?? null;

    if (i === bars.length - 1 && quote) {
      if (quote.pb > 0) {
        pb = quote.pb;
      } else if (valPt?.pb && valPt.closePrice && valPt.closePrice > 0 && b.rawClose > 0) {
        pb = valPt.pb * (b.rawClose / valPt.closePrice);
      }
      if (quote.peTtm > 0 && quote.peTtm < 500) {
        peTtm = quote.peTtm;
      } else if (valPt?.peTtm && valPt.closePrice && valPt.closePrice > 0 && b.rawClose > 0) {
        peTtm = valPt.peTtm * (b.rawClose / valPt.closePrice);
      }
    } else if (valPt && valPt.date < b.time && valPt.closePrice && valPt.closePrice > 0 && b.rawClose > 0) {
      // Scale forward if date gap exists
      const ratio = b.rawClose / valPt.closePrice;
      if (pb !== null) pb = pb * ratio;
      if (peTtm !== null) peTtm = peTtm * ratio;
    }

    pbSeries.push(pb);
    peSeries.push(peTtm);

    const bondPt = findLatestByDate(bondYields, b.time);
    bondSeries.push(bondPt ? bondPt.yield10y : null);
  }

  // Rolling historical percentiles (up to 750 trading days / ~3y; fall back smoothly once >= 40 bars)
  // Prepend older valuation history before bar[0] so early daily bars ALSO have rich 3y PB context
  const firstBarTime = bars[0]?.time ?? '';
  const priorPbs = valuations
    .filter((v) => v.date < firstBarTime && v.pb !== null)
    .slice(-500)
    .map((v) => v.pb);
  const fullPbPct = calcRollingPercentileRank([...priorPbs, ...pbSeries], 750, 40).slice(priorPbs.length);
  const dyPcts = calcRollingPercentileRank(dySeries, 750, 40);

  return bars.map((b, i) => {
    const ma60 = ma60s[i];
    const prevMa60 = i > 0 ? ma60s[i - 1] : null;
    const ma60Slope = ma60 !== null && prevMa60 !== null ? ma60 - prevMa60 : null;
    const isBearMa60 = ma60 !== null && ma60Slope !== null && b.close < ma60 && ma60Slope < 0;

    const dy = dySeries[i] ?? 0;
    const pb = pbSeries[i];
    const peTtm = peSeries[i];
    const bondYield10y = bondSeries[i];
    const dividendSpread = dy > 0 && bondYield10y !== null ? dy * 100 - bondYield10y : null;

    const pbPct = fullPbPct[i];
    const dyPct = dyPcts[i];
    let valTemp: number | null = null;
    if (pbPct !== null && dyPct !== null) {
      valTemp = (0.5 * pbPct + 0.5 * (1 - dyPct)) * 100;
    } else if (dyPct !== null) {
      valTemp = (1 - dyPct) * 100;
    } else if (pbPct !== null) {
      valTemp = pbPct * 100;
    }

    return {
      ...b,
      ma20: ma20s[i],
      ma60,
      ma120: ma120s[i],
      ma60Slope,
      isBearMa60,
      divTtm: divTtmSeries[i],
      dy,
      volMa5: volMa5s[i],
      volMa20: volMa20s[i],
      pb,
      peTtm,
      bondYield10y,
      dividendSpread,
      pbPct,
      dyPct,
      valTemp,
      macdDif: macd.dif[i],
      macdDea: macd.dea[i],
      macdHist: macd.hist[i],
    };
  });
}

export function buildLadderLevels(
  anchorHigh: number,
  steps: [number, number, number, number],
  mult: number,
): [number, number, number, number] {
  const l1 = anchorHigh * (1 - steps[0] * mult);
  const l2 = l1 * (1 - steps[1] * mult);
  const l3 = l2 * (1 - steps[2] * mult);
  const l4 = l3 * (1 - steps[3] * mult);
  return [l1, l2, l3, l4];
}

export interface TierInferenceResult {
  tier: 0 | 1 | 2 | 3 | 4;
  grids: number;
  expectedGrids: number;
  expectedTShares: number;
  exact: boolean;
}

/**
 * Infers which S7棘轮 funnel tier (0..4) has been filled based on current T-position shares
 * against the 1-1-2-3 cumulative grid ladder (0 / 1 / 2 / 4 / 7 grids).
 */
export function inferTierFromTShares(
  tShares: number,
  unitShares: number,
  mults: [number, number, number, number] = [1, 1, 2, 3],
): TierInferenceResult {
  const safeUnit = Math.max(100, unitShares || 100);
  const safeT = Math.max(0, tShares || 0);
  if (safeT <= 0) {
    return { tier: 0, grids: 0, expectedGrids: 0, expectedTShares: 0, exact: true };
  }

  const grids = safeT / safeUnit;
  const cumGrids: [number, number, number, number, number] = [
    0,
    mults[0],
    mults[0] + mults[1],
    mults[0] + mults[1] + mults[2],
    mults[0] + mults[1] + mults[2] + mults[3],
  ];

  // Any positive T shares is at least L1; choose nearest milestone among L1..L4
  let bestTier: 1 | 2 | 3 | 4 = 1;
  let bestDist = Math.abs(grids - cumGrids[1]);
  for (const t of [2, 3, 4] as const) {
    const dist = Math.abs(grids - cumGrids[t]);
    if (dist < bestDist) {
      bestDist = dist;
      bestTier = t;
    }
  }

  const expectedGrids = cumGrids[bestTier];
  const expectedTShares = Math.round(expectedGrids * safeUnit);
  return {
    tier: bestTier,
    grids,
    expectedGrids,
    expectedTShares,
    exact: Math.abs(safeT - expectedTShares) < 1,
  };
}

/**
 * Splits broker total shares into baseShares + T-shares and infers the corresponding S7棘轮 tier.
 * If broker totalShares < baseShares, baseShares scales down to totalShares with 0 T-shares.
 */
export function splitTotalSharesToTier(
  totalShares: number,
  baseShares: number,
  unitShares: number,
  mults: [number, number, number, number] = [1, 1, 2, 3],
): { baseShares: number; tShares: number; inference: TierInferenceResult } {
  const safeTotal = Math.max(0, Math.round(totalShares || 0));
  const safeBase = Math.max(0, Math.round(baseShares || 0));
  const nextBase = safeTotal < safeBase ? safeTotal : safeBase;
  const nextT = Math.max(0, safeTotal - nextBase);
  return {
    baseShares: nextBase,
    tShares: nextT,
    inference: inferTierFromTShares(nextT, unitShares, mults),
  };
}

/**
 * Estimates weighted-average T-position cost assuming fills at theoretical L1..L(tier) ladder prices.
 */
export function estimateTheoreticalTAvgCost(
  tier: 0 | 1 | 2 | 3 | 4,
  levels: [number, number, number, number],
  mults: [number, number, number, number] = [1, 1, 2, 3],
): number {
  if (tier <= 0) return 0;
  let weightedSum = 0;
  let totalMult = 0;
  for (let i = 0; i < tier; i++) {
    weightedSum += levels[i] * mults[i];
    totalMult += mults[i];
  }
  return totalMult > 0 ? round2(weightedSum / totalMult) : 0;
}

/**
 * Normalizes optional per-tier custom buy prices for L1..L4.
 * Returns undefined when all 4 tiers are empty so persisted configs stay compact.
 */
export function sanitizeCustomBuyLevels(raw: unknown): CustomBuyLevels | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: CustomBuyLevels = [null, null, null, null];
  let hasAny = false;
  for (let i = 0; i < 4; i++) {
    const v = raw[i];
    if (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0) {
      out[i] = round2(Number(v));
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

/**
 * Merges strategy-calculated L1..L4 ladder prices with optional per-tier user overrides.
 */
export function resolveEffectiveLadderLevels(
  autoLevels: [number, number, number, number],
  customBuyLevels?: CustomBuyLevels,
): {
  levels: [number, number, number, number];
  customFlags: [boolean, boolean, boolean, boolean];
} {
  const levels: [number, number, number, number] = [
    round2(autoLevels[0]),
    round2(autoLevels[1]),
    round2(autoLevels[2]),
    round2(autoLevels[3]),
  ];
  const customFlags: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  if (Array.isArray(customBuyLevels)) {
    for (let i = 0; i < 4; i++) {
      const raw = customBuyLevels[i];
      if (raw !== null && raw !== undefined && Number.isFinite(raw) && raw > 0) {
        levels[i] = round2(raw);
        customFlags[i] = true;
      }
    }
  }
  return { levels, customFlags };
}

/**
 * Updates one tier (0..3) in `customBuyLevels` and, when that tier is already filled
 * (`tierIdx < position.tier`), immediately recalculates `tAvgCost` across L1..L(tier)
 * using 1-1-2-3 weights so the live take-profit sell order S follows the actual buy prices.
 */
export function buildCustomBuyLevelPatch(
  position: Pick<StockPosition, 'tier' | 'unitShares' | 'tShares' | 'tAvgCost' | 'customBuyLevels'>,
  tierIdx: 0 | 1 | 2 | 3,
  priceOrNull: number | null,
  autoLevels: [number, number, number, number],
  mults: [number, number, number, number] = [1, 1, 2, 3],
): Partial<Pick<StockPosition, 'customBuyLevels' | 'tAvgCost' | 'tShares'>> {
  const base: [number | null, number | null, number | null, number | null] =
    position.customBuyLevels ? [...position.customBuyLevels] : [null, null, null, null];

  if (priceOrNull !== null && Number.isFinite(priceOrNull) && priceOrNull > 0) {
    const rounded = round2(priceOrNull);
    const autoLv = round2(autoLevels[tierIdx]);
    base[tierIdx] = Math.abs(rounded - autoLv) < 0.001 ? null : rounded;
  } else {
    base[tierIdx] = null;
  }

  const nextCustom = sanitizeCustomBuyLevels(base);
  const patch: Partial<Pick<StockPosition, 'customBuyLevels' | 'tAvgCost' | 'tShares'>> = {
    customBuyLevels: nextCustom,
  };

  if (position.tier > 0 && tierIdx < position.tier) {
    const { levels } = resolveEffectiveLadderLevels(autoLevels, nextCustom);
    patch.tAvgCost = estimateTheoreticalTAvgCost(position.tier, levels, mults);
    if (position.tShares <= 0) {
      const safeUnit = Math.max(100, Math.round((position.unitShares || 500) / 100) * 100);
      const cumMult = mults.slice(0, position.tier).reduce((sum, m) => sum + m, 0);
      patch.tShares = Math.max(100, safeUnit * cumMult);
    }
  }

  return patch;
}

/**
 * Clears all custom L1..L4 buy price overrides and recalculates `tAvgCost` if any filled
 * tier was customized, keeping the live take-profit sell price S synchronized.
 */
export function buildResetCustomLevelsPatch(
  position: Pick<StockPosition, 'tier' | 'tAvgCost' | 'customBuyLevels'>,
  autoLevels: [number, number, number, number],
  mults: [number, number, number, number] = [1, 1, 2, 3],
): Partial<Pick<StockPosition, 'customBuyLevels' | 'tAvgCost'>> {
  const hadFilledCustom =
    position.tier > 0 &&
    Array.isArray(position.customBuyLevels) &&
    position.customBuyLevels
      .slice(0, position.tier)
      .some((v) => v !== null && v !== undefined && v > 0);

  return {
    customBuyLevels: undefined,
    ...(hadFilledCustom
      ? { tAvgCost: estimateTheoreticalTAvgCost(position.tier, autoLevels, mults) }
      : {}),
  };
}

/**
 * Builds a consistent StockPosition patch when directly switching the active S7棘轮 tier
 * (0 = flat reset, 1..4 = L1..L4 filled) without manually entering share counts or cash.
 * - Stepping to 0 cleanly resets T-shares, T-avg-cost, unlocks `lockedHigh`, and clears
 *   filled-cycle custom buy prices when leaving a held position.
 * - Stepping upward from an existing filled tier preserves the user's current T-avg-cost
 *   and blends newly added tiers incrementally at ladder prices.
 * - Always keeps `tShares > 0`, `tAvgCost > 0`, and `lockedHigh` set when `targetTier > 0`
 *   so the live take-profit sell point S always renders immediately.
 */
export function buildTierPresetPatch(
  position: Pick<StockPosition, 'tier' | 'unitShares' | 'tShares' | 'tAvgCost' | 'lockedHigh'>,
  targetTier: 0 | 1 | 2 | 3 | 4,
  levels: [number, number, number, number],
  anchorHigh: number,
  mults: [number, number, number, number] = [1, 1, 2, 3],
): Partial<Pick<StockPosition, 'tier' | 'tShares' | 'tAvgCost' | 'lockedHigh' | 'customBuyLevels'>> &
  Pick<StockPosition, 'tier' | 'tShares' | 'tAvgCost' | 'lockedHigh'> {
  if (targetTier === 0) {
    return {
      tier: 0,
      tShares: 0,
      tAvgCost: 0,
      lockedHigh: null,
      ...(position.tier > 0 ? { customBuyLevels: undefined } : {}),
    };
  }

  const safeUnit = Math.max(100, Math.round((position.unitShares || 500) / 100) * 100);
  const cumMult = mults.slice(0, targetTier).reduce((sum, m) => sum + m, 0);
  const expectedTShares = Math.max(100, safeUnit * cumMult);
  const nextLockedHigh =
    position.lockedHigh !== null && position.lockedHigh > 0
      ? position.lockedHigh
      : anchorHigh > 0
        ? round2(anchorHigh)
        : null;
  const theoreticalAvg = estimateTheoreticalTAvgCost(targetTier, levels, mults);

  if (targetTier === position.tier) {
    return {
      tier: targetTier,
      tShares: position.tShares > 0 ? position.tShares : expectedTShares,
      tAvgCost: position.tAvgCost > 0 ? position.tAvgCost : theoreticalAvg,
      lockedHigh: nextLockedHigh,
    };
  }

  if (
    targetTier > position.tier &&
    position.tier > 0 &&
    position.tShares > 0 &&
    position.tAvgCost > 0
  ) {
    let addedShares = 0;
    let addedCost = 0;
    for (let k: number = position.tier; k < targetTier; k++) {
      const stepShares = safeUnit * (mults[k] ?? 1);
      addedShares += stepShares;
      addedCost += stepShares * (levels[k] ?? 0);
    }
    const nextTShares = position.tShares + addedShares;
    const nextTAvgCost =
      nextTShares > 0
        ? round2((position.tShares * position.tAvgCost + addedCost) / nextTShares)
        : theoreticalAvg;
    return {
      tier: targetTier,
      tShares: nextTShares,
      tAvgCost: nextTAvgCost,
      lockedHigh: nextLockedHigh,
    };
  }

  return {
    tier: targetTier,
    tShares: expectedTShares,
    tAvgCost: theoreticalAvg,
    lockedHigh: nextLockedHigh,
  };
}

/**
 * Runs the S7棘轮 single-stock historical simulation to generate B/S chart markers.
 */
export function simulateS7Ratchet(
  bars: EnrichedBar[],
  position: StockPosition,
  params: StrategyParams,
  sharedCash: number,
  cashFloor: number,
  stockCount: number,
): { markers: SignalMarker[]; stats: SimulationStats } {
  const markers: SignalMarker[] = [];
  if (bars.length < 62) {
    return {
      markers,
      stats: { shallowTCount: 0, deepTCount: 0, r4RebalanceCount: 0, totalSignals: 0, lastSignal: null },
    };
  }

  // Start once MA60 & MA60 slope are available
  let startIdx = bars.findIndex((b) => b.ma60 !== null && b.ma60Slope !== null);
  if (startIdx < 1) startIdx = 60;
  if (startIdx >= bars.length - 1) {
    return {
      markers,
      stats: { shallowTCount: 0, deepTCount: 0, r4RebalanceCount: 0, totalSignals: 0, lastSignal: null },
    };
  }

  const p0 = bars[startIdx].rawClose;
  const initBaseCash = Math.max(position.baseShares * p0, 153700);
  const unitCash = Math.max(position.unitShares * p0, 25000);
  const initCash = Math.max(203650, unitCash * 8);
  const floorRatio = sharedCash > 0 ? Math.min(0.85, Math.max(0, cashFloor / sharedCash)) : 0.5;
  const localCashFloor = initCash * floorRatio;
  const comm = 0.00015;
  const stamp = 0.0005;
  const dailyMmf = 0.02 / 252;
  void stockCount;

  let baseShares = initBaseCash / p0;
  let tShares = 0;
  let tCost = 0;
  let tier = 0;
  let waveHigh = bars[startIdx].rawHigh;
  let bearApplied = false;
  let locked = buildLadderLevels(waveHigh, params.steps, 1.0);
  let cash = initCash;

  let shallowTCount = 0;
  let deepTCount = 0;
  let r4RebalanceCount = 0;

  for (let i = startIdx + 1; i < bars.length; i++) {
    const row = bars[i];
    const prev = bars[i - 1];
    const o = row.rawOpen;
    const h = row.rawHigh;
    const l = row.rawLow;
    const div = row.div;
    const qfqOffset = row.rawClose - row.close;
    const toQfq = (rawPx: number) => Math.max(0.01, rawPx - qfqOffset);

    cash *= 1 + dailyMmf;

    // 1. Ex-dividend shift & cash credit
    if (div > 0) {
      cash += (baseShares + tShares) * div;
      waveHigh = Math.max(0.01, waveHigh - div);
      locked = [
        Math.max(0.01, locked[0] - div),
        Math.max(0.01, locked[1] - div),
        Math.max(0.01, locked[2] - div),
        Math.max(0.01, locked[3] - div),
      ];
      if (tShares > 0) {
        tCost = Math.max(0, tCost - tShares * div);
      }
    }

    // 2. R4-Reserve Dividend Yield Cycle Base-Position Rebalance (deducting in-flight martingale rescue bullets!)
    const curTotPrev = cash + (baseShares + tShares) * prev.rawClose;
    if (prev.dy >= params.dyR4Buy) {
      const targetVal = curTotPrev * 0.4;
      if (baseShares * o < targetVal * 0.85) {
        let reserved = 0;
        if (tier > 0 && tier < 4) {
          let remMult = 0;
          for (let k = tier; k < 4; k++) remMult += params.mults[k];
          reserved = remMult * unitCash;
        }
        const availCash = Math.max(0, cash - reserved);
        const need = Math.min(targetVal - baseShares * o, availCash / (1 + comm));
        if (need > 10000) {
          const fee = Math.max(5, need * comm);
          baseShares += need / o;
          cash -= need + fee;
          r4RebalanceCount++;
          markers.push({
            time: row.time,
            kind: 'B_R4',
            shortLabel: 'B·R4',
            title: 'R4-Reserve 深熊黄金坑加底仓',
            rawPrice: round2(o),
            qfqPrice: round2(toQfq(o)),
            detail: `前日股息率 ${(prev.dy * 100).toFixed(2)}% ≥ ${(params.dyR4Buy * 100).toFixed(1)}%，扣除在途马丁救命子弹预留后按开盘价 ${o.toFixed(2)} 推高底仓至 40%`,
          });
        }
      }
    } else if (prev.dy > 0 && prev.dy < params.dyR4Sell) {
      const targetVal = curTotPrev * 0.15;
      if (baseShares * o > targetVal * 1.15) {
        const sellSh = (baseShares * o - targetVal) / o;
        const proc = sellSh * o;
        cash += proc - Math.max(5, proc * comm) - proc * stamp;
        baseShares -= sellSh;
        r4RebalanceCount++;
        markers.push({
          time: row.time,
          kind: 'S_R4',
          shortLabel: 'S·R4',
          title: 'R4 估值过热减底仓',
          rawPrice: round2(o),
          qfqPrice: round2(toQfq(o)),
          detail: `前日股息率 ${(prev.dy * 100).toFixed(2)}% < ${(params.dyR4Sell * 100).toFixed(1)}%，按开盘价 ${o.toFixed(2)} 主动减底仓至 15%`,
        });
      }
    }

    // 3. MA60 Bear Circuit Breaker (checked on yesterday's completed bar)
    const isBearMa60 = prev.isBearMa60;
    if (isBearMa60 && !bearApplied) {
      bearApplied = true;
      if (tier === 0) {
        locked = buildLadderLevels(waveHigh, params.steps, params.bearMult);
      } else {
        let anc = locked[tier - 1];
        const nextLocked: [number, number, number, number] = [...locked];
        for (let k = tier; k < 4; k++) {
          anc = anc * (1 - params.steps[k] * params.bearMult);
          nextLocked[k] = anc;
        }
        locked = nextLocked;
      }
    }

    // 4. T+1 Sell Take-Profit
    const sellable = tShares;
    let soldToday = false;
    if (sellable > 0) {
      const avgCost = tCost / tShares;
      const tp = tier <= 2 ? params.tpShallow : params.tpDeep;
      const targetSell = avgCost * (1 + tp);
      if (h >= targetSell) {
        const fill = Math.max(o, targetSell);
        const doKeep = tier >= 3 && cash >= localCashFloor;
        if (!doKeep) {
          const proc = sellable * fill;
          cash += proc - Math.max(5, proc * comm) - proc * stamp;
          shallowTCount++;
          markers.push({
            time: row.time,
            kind: 'S_S7',
            shortLabel: tier >= 3 ? 'S·全卖' : 'S',
            title: tier >= 3 ? 'S7棘轮 现金红线全卖回血' : `S7棘轮 L${tier} 浅T止盈`,
            tier,
            rawPrice: round2(fill),
            qfqPrice: round2(toQfq(fill)),
            detail: `触发 +${(tp * 100).toFixed(1)}% 止盈，成交价 ${fill.toFixed(2)}（T均价 ${avgCost.toFixed(2)}），100% 全卖复位`,
          });
        } else {
          const sellQty = sellable * 0.75;
          const keepQty = sellable * 0.25;
          const proc = sellQty * fill;
          cash += proc - Math.max(5, proc * comm) - proc * stamp;
          baseShares += keepQty;
          deepTCount++;
          markers.push({
            time: row.time,
            kind: 'S_S7',
            shortLabel: 'S·留1',
            title: `S7棘轮 L${tier} 深T卖三留一`,
            tier,
            rawPrice: round2(fill),
            qfqPrice: round2(toQfq(fill)),
            detail: `触发 +${(tp * 100).toFixed(1)}% 深T止盈，成交价 ${fill.toFixed(2)}（T均价 ${avgCost.toFixed(2)}），卖75%留25%转底仓`,
          });
        }

        tShares = 0;
        tCost = 0;
        tier = 0;
        bearApplied = isBearMa60;
        waveHigh = h;
        const m = isBearMa60 ? params.bearMult : 1.0;
        locked = buildLadderLevels(h, params.steps, m);
        soldToday = true;
      }
    }

    // 5. Buy Ladder Execution (max 1 tier per day, DY >= 4% gate for L3/L4)
    if (!soldToday) {
      const maxTier = prev.dy >= params.dyGateDeep ? 4 : 2;
      if (tier < maxTier && l <= locked[tier]) {
        const fill = Math.min(o, locked[tier]);
        const orderCash = unitCash * params.mults[tier];
        if (cash >= orderCash * (1 + comm)) {
          const fee = Math.max(5, orderCash * comm);
          cash -= orderCash + fee;
          tShares += orderCash / fill;
          tCost += orderCash + fee;
          tier += 1;

          markers.push({
            time: row.time,
            kind: 'B_S7',
            shortLabel: `B${tier}`,
            title: `S7棘轮 L${tier} 限价买入`,
            tier,
            rawPrice: round2(fill),
            qfqPrice: round2(toQfq(fill)),
            detail: `触及 L${tier} 档位 ${locked[tier - 1].toFixed(2)}，成交 ${fill.toFixed(2)}（${params.mults[tier - 1]}格 · ${isBearMa60 ? '熊市1.5×步长' : '常规步长'}）`,
          });

          if (tier === 1) {
            const m = isBearMa60 ? params.bearMult : 1.0;
            const l2 = fill * (1 - params.steps[1] * m);
            const l3 = l2 * (1 - params.steps[2] * m);
            const l4 = l3 * (1 - params.steps[3] * m);
            locked = [fill, l2, l3, l4];
          }
        }
      }
    }

    // 6. End-of-day Unidirectional Ratchet (only when flat & new wave high)
    if (tier === 0 && h > waveHigh) {
      waveHigh = h;
      const m = isBearMa60 ? params.bearMult : 1.0;
      const cand = buildLadderLevels(h, params.steps, m);
      locked = [
        Math.max(locked[0], cand[0]),
        Math.max(locked[1], cand[1]),
        Math.max(locked[2], cand[2]),
        Math.max(locked[3], cand[3]),
      ];
    }
  }

  return {
    markers,
    stats: {
      shallowTCount,
      deepTCount,
      r4RebalanceCount,
      totalSignals: markers.length,
      lastSignal: markers.length > 0 ? markers[markers.length - 1] : null,
    },
  };
}

export function evaluateDividendNotice(
  code: string,
  refDateStr: string,
  dividends: DividendRecord[],
): DividendNotice | null {
  if (!refDateStr || dividends.length === 0) return null;
  const refMs = parseDateMs(refDateStr);
  const isPingAn = code === '601318';

  for (const d of dividends) {
    if (!d.exDate || d.cashPerShare <= 0) continue;
    const exMs = parseDateMs(d.exDate);
    const diffDays = Math.round((exMs - refMs) / DAY_MS);

    // Within 1~5 calendar days (~3 trading days) before ex-dividend date
    if (diffDays > 0 && diffDays <= 5) {
      return {
        type: 'pre_record',
        exDate: d.exDate,
        cashPerShare: d.cashPerShare,
        message: `临近除息日 ${d.exDate}（每股派 ${d.cashPerShare.toFixed(3)} 元）：按铁律停买新 L1，规避 20% 短线红利税`,
      };
    }
    // Exact ex-dividend day
    if (diffDays === 0) {
      return {
        type: 'ex_day',
        exDate: d.exDate,
        cashPerShare: d.cashPerShare,
        message: `今日除息（每股派 ${d.cashPerShare.toFixed(3)} 元）：所有未成交挂单等额减去 ${d.cashPerShare.toFixed(2)} 元${isPingAn ? '；平安除息后贴权概率较高，可多耐心观察 5~10 日' : '；招行可正常恢复挂单'}`,
      };
    }
    // Within 1~12 calendar days (~8-10 trading days) after ex-dividend date (especially relevant for Ping An)
    if (diffDays < 0 && diffDays >= -12 && isPingAn) {
      return {
        type: 'post_ex',
        exDate: d.exDate,
        cashPerShare: d.cashPerShare,
        message: `除息后观察窗（${d.exDate} 派 ${d.cashPerShare.toFixed(3)} 元已过 ${Math.abs(diffDays)} 天）：平安除息后贴权概率较高，建议耐心多等 5~10 日`,
      };
    }
  }
  return null;
}

/**
 * Pass 1 across all portfolio holdings (matching Colab Cell 10):
 * Computes total rescue bullets that MUST be reserved for every in-flight martingale (0 < tier < 4)
 * so R4 golden-pit base additions only deploy genuinely surplus cash and never starve L4 rescue cash.
 */
export function computePortfolioReserve(
  stocks: StockPosition[],
  bundles: Record<string, StockMarketBundle>,
  params: StrategyParams,
  sharedCash: number,
  session?: { isBeforeTailConfirm?: boolean; todayCst?: string },
): PortfolioReserveSummary {
  let totalReservedCash = 0;
  const details: PortfolioReserveDetail[] = [];

  for (const pos of stocks) {
    if (pos.tier <= 0 || pos.tier >= 4) continue;
    const bundle = bundles[pos.code];
    if (!bundle || bundle.dailyBars.length === 0) continue;

    const bars = bundle.dailyBars;
    const qfqCloses = bars.map((b) => b.close);
    const ma60s = calcSma(qfqCloses, 60);
    const lastIdx = bars.length - 1;
    const usePrevBar =
      Boolean(session?.isBeforeTailConfirm) &&
      Boolean(session?.todayCst) &&
      bars[lastIdx].time === session?.todayCst &&
      bars.length >= 2;
    const refIdx = usePrevBar ? lastIdx - 1 : lastIdx;
    const ma60 = ma60s[refIdx];
    const prevMa60 = refIdx > 0 ? ma60s[refIdx - 1] : null;
    const isBearMa60 =
      ma60 !== null && prevMa60 !== null && bars[refIdx].close < ma60 && ma60 - prevMa60 < 0;
    const stepMult = isBearMa60 ? params.bearMult : 1.0;

    const recent60 = bars.slice(-60);
    const high60d = recent60.reduce((mx, b) => Math.max(mx, b.rawHigh), 0);
    const anchorHigh = pos.lockedHigh !== null && pos.lockedHigh > 0 ? pos.lockedHigh : high60d;
    const autoLevels = buildLadderLevels(anchorHigh, params.steps, stepMult);
    const { levels } = resolveEffectiveLadderLevels(autoLevels, pos.customBuyLevels);

    let remCash = 0;
    const remLabels: string[] = [];
    for (let k: number = pos.tier; k < 4; k++) {
      remCash += levels[k] * pos.unitShares * params.mults[k];
      remLabels.push(`L${k + 1}`);
    }
    totalReservedCash += remCash;
    details.push({
      code: pos.code,
      name: bundle.name || pos.name,
      tier: pos.tier,
      labels: remLabels.join('+'),
      amount: remCash,
    });
  }

  return {
    totalReservedCash,
    availableR4Cash: Math.max(0, sharedCash - totalReservedCash),
    details,
  };
}

/**
 * Exact port of Cell 10 (`generate_morning_report`) + S7棘轮 specification rules.
 */
export function computeLiveOrderPlan(
  bars: EnrichedBar[],
  quote: LiveQuote,
  position: StockPosition,
  params: StrategyParams,
  sharedCash: number,
  cashFloor: number,
  totalPortfolioEquity: number,
  dividends: DividendRecord[] = [],
  options?: { isBeforeTailConfirm?: boolean; todayCst?: string },
  portfolioReserve?: PortfolioReserveSummary,
): LiveOrderPlan {
  const last = bars[bars.length - 1];
  const lastPrice = quote.price > 0 ? quote.price : last.rawClose;
  const lastDate = quote.tradeDate || last.time;

  // Rule #2 & #3: Before 14:55 tail confirmation on a live trading day, MA60 bear breaker MUST use yesterday's completed bar
  const usePrevBarForMa =
    Boolean(options?.isBeforeTailConfirm) &&
    Boolean(options?.todayCst) &&
    last.time === options?.todayCst &&
    bars.length >= 2;
  const maRefBar = usePrevBarForMa ? bars[bars.length - 2] : last;
  const isBearMa60 = maRefBar.isBearMa60;
  const stepMult = isBearMa60 ? params.bearMult : 1.0;

  // Rule VI.1 (Value-trap safeguard): allow manual expected annual dividend override
  const usingExpectedDiv =
    position.expectedAnnualDiv !== null &&
    position.expectedAnnualDiv !== undefined &&
    position.expectedAnnualDiv > 0;
  const divsPerYearUsed =
    position.divsPerYear !== undefined
      ? position.divsPerYear
      : position.code === '601318' || position.code === '600036'
        ? 2
        : null;
  const divTtm = usingExpectedDiv ? (position.expectedAnnualDiv as number) : last.divTtm;
  const dy = divTtm > 0 && lastPrice > 0 ? divTtm / lastPrice : (quote.dyTtm ?? 0) / 100;

  const recent60 = bars.slice(-60);
  const high60d = recent60.reduce((mx, b) => Math.max(mx, b.rawHigh), 0);
  const anchorHigh = position.lockedHigh !== null && position.lockedHigh > 0 ? position.lockedHigh : high60d;

  const autoLevelsRaw = buildLadderLevels(anchorHigh, params.steps, stepMult);
  const autoLevels: [number, number, number, number] = [
    round2(autoLevelsRaw[0]),
    round2(autoLevelsRaw[1]),
    round2(autoLevelsRaw[2]),
    round2(autoLevelsRaw[3]),
  ];
  const { levels, customFlags: customLevelFlags } = resolveEffectiveLadderLevels(
    autoLevels,
    position.customBuyLevels,
  );
  const maxTier: 2 | 4 = dy >= params.dyGateDeep ? 4 : 2;
  const keepAllowed = sharedCash >= cashFloor;

  // In-flight rescue bullet reservation for this stock (0 < tier < 4)
  let reservedRescueCash = 0;
  let reservedRescueLabels = '';
  if (position.tier > 0 && position.tier < 4) {
    const lbls: string[] = [];
    for (let k: number = position.tier; k < 4; k++) {
      reservedRescueCash += levels[k] * position.unitShares * params.mults[k];
      lbls.push(`L${k + 1}`);
    }
    reservedRescueLabels = lbls.join('+');
  }
  const portfolioReservedCash = portfolioReserve?.totalReservedCash ?? reservedRescueCash;
  const availableR4Cash =
    portfolioReserve?.availableR4Cash ?? Math.max(0, sharedCash - portfolioReservedCash);

  const baseMarketValue = position.baseShares * lastPrice;
  const tMarketValue = position.tShares * lastPrice;
  const baseWeightPct = totalPortfolioEquity > 0 ? baseMarketValue / totalPortfolioEquity : 0;

  // Next Buy Order
  let nextBuy: NextBuyOrder | null = null;
  if (position.tier < maxTier) {
    const tierIdx = position.tier as 0 | 1 | 2 | 3;
    const nextLv = tierIdx + 1;
    const price = round2(levels[tierIdx]);
    const shares = position.unitShares * params.mults[tierIdx];
    const cashTierLabel =
      nextLv === 1
        ? '第1梯队（场内现金）'
        : nextLv === 2
          ? '第1/2梯队'
          : nextLv === 3
            ? '第2梯队（货基/国债ETF）'
            : '第3梯队（场外活期）';
    const distancePct = lastPrice > 0 ? (lastPrice - price) / lastPrice : 0;
    nextBuy = {
      tier: nextLv,
      price,
      shares,
      amount: price * shares,
      cashTierLabel,
      distancePct,
      triggered: lastPrice <= price,
    };
  }

  // Next Sell Order
  let nextSell: NextSellOrder | null = null;
  if (position.tShares > 0 && position.tAvgCost > 0) {
    const tpRate = position.tier <= 2 ? params.tpShallow : params.tpDeep;
    const price = round2(position.tAvgCost * (1 + tpRate));
    let sellShares = position.tShares;
    let keepShares = 0;
    let modeLabel = '100%全卖复位';

    if (position.tier >= 3 && keepAllowed) {
      const candidateSell = Math.floor((position.tShares * 0.75) / 100) * 100;
      if (candidateSell >= 100 && candidateSell < position.tShares) {
        sellShares = candidateSell;
        keepShares = position.tShares - sellShares;
        modeLabel = '卖三留一';
      }
    }

    const distancePct = lastPrice > 0 ? (price - lastPrice) / lastPrice : 0;
    nextSell = {
      tpRate,
      price,
      sellShares,
      keepShares,
      modeLabel,
      distancePct,
      triggered: lastPrice >= price,
    };
  }

  // Preview take-profit price when T-position is flat (if L1 fills next)
  const previewSellTpRate = params.tpShallow;
  const previewSellPrice =
    nextSell === null && position.tShares === 0 && nextBuy !== null
      ? round2(nextBuy.price * (1 + previewSellTpRate))
      : null;

  // Macro R4 price thresholds converted from clean annual dividend
  const r4SellPrice =
    divTtm > 0 && params.dyR4Sell > 0 ? round2(divTtm / params.dyR4Sell) : null;
  const r4BuyPrice =
    divTtm > 0 && params.dyR4Buy > 0 ? round2(divTtm / params.dyR4Buy) : null;

  // R4-Reserve Dividend Yield Cycle Diagnosis (with ±15% buffer, >10k RMB threshold & rescue reserve!)
  let r4Zone: R4Zone = 'neutral';
  let r4Summary = `合理震荡区 (DY ${(dy * 100).toFixed(2)}%) · 维持底仓 ${(baseWeightPct * 100).toFixed(1)}% 吃息，正常跑 S7棘轮 做 T`;
  let r4TargetWeight: number | null = null;
  let r4BlockedByReserve = false;
  let r4Action: R4ActionGuidance = {
    action: 'hold',
    targetWeight: null,
    targetValue: null,
    diffValue: 0,
    suggestedShares: 0,
    withinBuffer: true,
  };

  if (dy >= params.dyR4Buy) {
    r4Zone = 'golden_pit';
    r4TargetWeight = 0.4;
    const targetVal = totalPortfolioEquity * 0.4;
    const gap = Math.max(0, targetVal - baseMarketValue);
    const belowBuffer = baseMarketValue < targetVal * 0.85;
    const safeAdd = Math.min(gap, availableR4Cash);
    const shouldAct = belowBuffer && safeAdd >= 10000;
    r4BlockedByReserve = belowBuffer && gap >= 10000 && safeAdd < 10000 && portfolioReservedCash > 0;
    const suggestedShares =
      shouldAct && lastPrice > 0 ? Math.floor(safeAdd / lastPrice / 100) * 100 : 0;
    r4Action = {
      action: shouldAct && suggestedShares >= 100 ? 'buy_base' : 'hold',
      targetWeight: 0.4,
      targetValue: targetVal,
      diffValue: safeAdd,
      suggestedShares,
      withinBuffer: !belowBuffer,
    };
    const targetWan = (targetVal / 10000).toFixed(1);
    if (r4Action.action === 'buy_base') {
      r4Summary = `深熊黄金坑 (DY ${(dy * 100).toFixed(2)}% ≥ ${(params.dyR4Buy * 100).toFixed(1)}%) · 目标底仓 40%（${targetWan} 万，当前 ${(baseWeightPct * 100).toFixed(1)}%），扣除救命子弹预留后可安全加底仓约 ${(safeAdd / 10000).toFixed(2)} 万（约 ${suggestedShares} 股）`;
    } else if (r4BlockedByReserve) {
      r4Summary = `深熊黄金坑 (DY ${(dy * 100).toFixed(2)}% ≥ ${(params.dyR4Buy * 100).toFixed(1)}%) · ⏸️ 富余现金不足 1 万（优先保留 ${(portfolioReservedCash / 10000).toFixed(2)} 万在途马丁救命子弹），暂不加底仓`;
    } else if (belowBuffer) {
      r4Summary = `深熊黄金坑 (DY ${(dy * 100).toFixed(2)}% ≥ ${(params.dyR4Buy * 100).toFixed(1)}%) · ⏸️ 富余现金不足 1 万，暂不加底仓`;
    } else {
      r4Summary = `深熊黄金坑 (DY ${(dy * 100).toFixed(2)}% ≥ ${(params.dyR4Buy * 100).toFixed(1)}%) · 当前底仓 ${(baseWeightPct * 100).toFixed(1)}% 已达标（接近 40%），稳拿高息`;
    }
  } else if (dy > 0 && dy < params.dyR4Sell) {
    r4Zone = 'overheated';
    r4TargetWeight = 0.15;
    const targetVal = totalPortfolioEquity * 0.15;
    const excess = Math.max(0, baseMarketValue - targetVal);
    const shouldAct = baseMarketValue > targetVal * 1.15 && excess >= 10000;
    const suggestedShares =
      shouldAct && lastPrice > 0
        ? Math.min(position.baseShares, Math.floor(excess / lastPrice / 100) * 100)
        : 0;
    r4Action = {
      action: shouldAct && suggestedShares >= 100 ? 'sell_base' : 'hold',
      targetWeight: 0.15,
      targetValue: targetVal,
      diffValue: excess,
      suggestedShares,
      withinBuffer: !shouldAct,
    };
    const targetWan = (targetVal / 10000).toFixed(1);
    r4Summary =
      r4Action.action === 'sell_base'
        ? `过热泡沫区 (DY ${(dy * 100).toFixed(2)}% < ${(params.dyR4Sell * 100).toFixed(1)}%) · 偏离超 15%，建议主动减底仓约 ${suggestedShares} 股（${(excess / 10000).toFixed(2)} 万）回落至 15%（${targetWan} 万）`
        : `过热泡沫区 (DY ${(dy * 100).toFixed(2)}% < ${(params.dyR4Sell * 100).toFixed(1)}%) · 当前底仓 ${(baseWeightPct * 100).toFixed(1)}% 已处于防守水位，暂无需减仓`;
  }

  // R3 Dual-Filter Reference (MA120 ±3% + DY)
  let r3Zone: R3Zone = 'neutral';
  let r3Summary = '均线震荡带 (MA120 ±3% 内) · 维持原状态不频繁切换';
  const ma120 = maRefBar.ma120;
  if (ma120 !== null && ma120 > 0) {
    if (maRefBar.close > ma120 * 1.03) {
      r3Zone = 'bull';
      r3Summary = '趋势偏多 (站稳 MA120+3%) · 可顺势偏重底仓，牛市防卖飞';
    } else if (maRefBar.close < ma120 * 0.97 && dy < params.dyR3Cut) {
      r3Zone = 'bear_expensive';
      r3Summary = '破位且偏贵 (破 MA120-3% 且 DY<4.2%) · 建议防守减仓至 18%';
    } else if (maRefBar.close < ma120 * 0.97) {
      r3Zone = 'bear_cheap';
      r3Summary = '破位但便宜 (破 MA120-3% 且 DY≥4.2%) · 绝不割底仓，留现金按宽漏斗抄底';
    }
  }

  // Rule #4: Ex-dividend special discipline alert
  const dividendNotice = evaluateDividendNotice(position.code, options?.todayCst || lastDate, dividends);

  // Prioritized Live Signal Alert
  let alertSeverity: AlertSeverity = 'normal';
  let alertLabel = nextBuy
    ? `距 B-L${nextBuy.tier} ${(nextBuy.distancePct * 100).toFixed(1)}%`
    : `已达 L${position.tier} 上限`;

  if (nextSell?.triggered) {
    alertSeverity = 'trigger_sell';
    alertLabel = `触发 S 止盈 (${nextSell.price.toFixed(2)})`;
  } else if (nextBuy?.triggered) {
    alertSeverity = 'trigger_buy';
    alertLabel =
      dividendNotice?.type === 'pre_record' && nextBuy.tier === 1
        ? `临近除息·停买 L1`
        : `触发 B-L${nextBuy.tier} (${nextBuy.price.toFixed(2)})`;
  } else if (nextSell && nextSell.distancePct <= 0.015) {
    alertSeverity = 'near_sell';
    alertLabel = `临近 S 止盈 (+${(nextSell.distancePct * 100).toFixed(1)}%)`;
  } else if (nextBuy && nextBuy.distancePct <= 0.015) {
    alertSeverity = 'near_buy';
    alertLabel = `临近 B-L${nextBuy.tier} (-${(nextBuy.distancePct * 100).toFixed(1)}%)`;
  } else if (r4Action.action === 'buy_base') {
    alertSeverity = 'r4_buy';
    alertLabel = `R4 黄金坑加仓 · DY ${(dy * 100).toFixed(2)}%`;
  } else if (r4Action.action === 'sell_base') {
    alertSeverity = 'r4_sell';
    alertLabel = `R4 过热减仓 · DY ${(dy * 100).toFixed(2)}%`;
  } else if (r4Zone === 'golden_pit') {
    alertSeverity = 'r4_buy';
    alertLabel = r4BlockedByReserve
      ? `R4 黄金坑·保子弹`
      : `R4 黄金坑 · DY ${(dy * 100).toFixed(2)}%`;
  } else if (r4Zone === 'overheated') {
    alertSeverity = 'r4_sell';
    alertLabel = `R4 过热区 · DY ${(dy * 100).toFixed(2)}%`;
  } else if (isBearMa60) {
    alertSeverity = 'bear_breaker';
    alertLabel = `熊市熔断 ×${params.bearMult}`;
  }

  return {
    lastDate,
    lastPrice,
    divTtm,
    usingExpectedDiv,
    divsPerYearUsed,
    dy,
    ma20Display: last.ma20,
    ma60Display: last.ma60,
    ma120Display: last.ma120,
    isBearMa60,
    stepMult,
    maxTier,
    anchorHigh: round2(anchorHigh),
    high60d: round2(high60d),
    levels: [round2(levels[0]), round2(levels[1]), round2(levels[2]), round2(levels[3])],
    autoLevels,
    customLevelFlags,
    nextBuy,
    nextSell,
    previewSellPrice,
    previewSellTpRate,
    r4SellPrice,
    r4BuyPrice,
    baseMarketValue,
    tMarketValue,
    baseWeightPct,
    reservedRescueCash,
    reservedRescueLabels,
    portfolioReservedCash,
    availableR4Cash,
    r4BlockedByReserve,
    r4Zone,
    r4Summary,
    r4TargetWeight,
    r4Action,
    r3Zone,
    r3Summary,
    dividendNotice,
    keepAllowed,
    alertSeverity,
    alertLabel,
  };
}

export function enrichWeeklyBars(
  weeklyBars: RawKlineBar[],
  dividends: DividendRecord[],
  quote?: LiveQuote,
  valuations: ValuationPoint[] = [],
  bondYields: BondYieldPoint[] = [],
  percentileWindow = 150,
  percentileMinSamples = 20,
  divOptions?: CleanDividendOptions,
): WeeklyEnrichedBar[] {
  const closes = weeklyBars.map((b) => b.close);
  const volumes = weeklyBars.map((b) => b.volume);
  const ma5s = calcSma(closes, 5);
  const ma20s = calcSma(closes, 20);
  const ma60s = calcSma(closes, 60);
  const volMa5s = calcSma(volumes, 5);
  const macd = calcMacd(closes);
  const divEvents = normalizeDividendEvents(dividends);
  const resolvedDivOpts: CleanDividendOptions = {
    code: divOptions?.code ?? quote?.code,
    divsPerYear: divOptions?.divsPerYear,
  };

  const pbSeries: Array<number | null> = [];
  const peSeries: Array<number | null> = [];
  const dySeries: Array<number | null> = [];
  const bondSeries: Array<number | null> = [];

  for (let i = 0; i < weeklyBars.length; i++) {
    const b = weeklyBars[i];
    const barMs = parseDateMs(b.time);
    let futureDivs = 0;
    for (const d of dividends) {
      if (parseDateMs(d.exDate) > barMs) {
        futureDivs += d.cashPerShare;
      }
    }
    const approxRawClose = b.close + futureDivs;
    const divTtm = calcCleanAnnualDividendFromEvents(b.time, divEvents, resolvedDivOpts);
    let dy: number | null = null;
    if (divTtm > 0 && approxRawClose > 0) {
      dy = divTtm / approxRawClose;
    } else if (dividends.length === 0 && quote?.dyTtm && approxRawClose > 0) {
      dy = (quote.price * (quote.dyTtm / 100)) / approxRawClose;
    }
    dySeries.push(dy);

    const valPt = findLatestByDate(valuations, b.time);
    let pb: number | null = valPt?.pb ?? null;
    let peTtm: number | null = valPt?.peTtm ?? null;
    if (i === weeklyBars.length - 1 && quote) {
      if (quote.pb > 0) pb = quote.pb;
      if (quote.peTtm > 0 && quote.peTtm < 500) peTtm = quote.peTtm;
    }
    pbSeries.push(pb);
    peSeries.push(peTtm);

    const bondPt = findLatestByDate(bondYields, b.time);
    bondSeries.push(bondPt ? bondPt.yield10y : null);
  }

  // Rolling ~3y percentile ranks (150 weeks for weekly; 36 months for monthly)
  const pbPcts = calcRollingPercentileRank(pbSeries, percentileWindow, percentileMinSamples);
  const dyPcts = calcRollingPercentileRank(dySeries, percentileWindow, percentileMinSamples);

  return weeklyBars.map((b, i) => {
    const dy = dySeries[i];
    const pb = pbSeries[i];
    const peTtm = peSeries[i];
    const bondYield10y = bondSeries[i];
    const dividendSpread = dy !== null && dy > 0 && bondYield10y !== null ? dy * 100 - bondYield10y : null;

    const pbPct = pbPcts[i];
    const dyPct = dyPcts[i];
    let valTemp: number | null = null;
    if (pbPct !== null && dyPct !== null) {
      valTemp = (0.5 * pbPct + 0.5 * (1 - dyPct)) * 100;
    } else if (dyPct !== null) {
      valTemp = (1 - dyPct) * 100;
    } else if (pbPct !== null) {
      valTemp = pbPct * 100;
    }

    return {
      ...b,
      ma5: ma5s[i],
      ma20: ma20s[i],
      ma60: ma60s[i],
      dy,
      volMa5: volMa5s[i],
      pb,
      peTtm,
      bondYield10y,
      dividendSpread,
      pbPct,
      dyPct,
      valTemp,
      macdDif: macd.dif[i],
      macdDea: macd.dea[i],
      macdHist: macd.hist[i],
    };
  });
}

export function enrichMonthlyBars(
  monthlyBars: RawKlineBar[],
  dividends: DividendRecord[],
  quote?: LiveQuote,
  valuations: ValuationPoint[] = [],
  bondYields: BondYieldPoint[] = [],
  divOptions?: CleanDividendOptions,
): WeeklyEnrichedBar[] {
  return enrichWeeklyBars(monthlyBars, dividends, quote, valuations, bondYields, 36, 12, divOptions);
}

export function mapDailyMarkersToWeekly(
  dailyMarkers: SignalMarker[],
  weeklyBars: RawKlineBar[],
): SignalMarker[] {
  if (weeklyBars.length === 0 || dailyMarkers.length === 0) return [];
  const grouped = new Map<string, SignalMarker>();

  for (const m of dailyMarkers) {
    let targetBar: RawKlineBar | null = null;
    for (let i = 0; i < weeklyBars.length; i++) {
      if (weeklyBars[i].time >= m.time) {
        targetBar = weeklyBars[i];
        break;
      }
    }
    if (!targetBar) {
      targetBar = weeklyBars[weeklyBars.length - 1];
    }
    const side = m.kind.startsWith('B') ? 'B' : 'S';
    const key = `${targetBar.time}:${side}`;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        ...m,
        time: targetBar.time,
        detail: `[${m.time}] ${m.detail}`,
      });
    } else {
      const mergedLabel = existing.shortLabel.includes(m.shortLabel)
        ? existing.shortLabel
        : `${existing.shortLabel}/${m.shortLabel}`;
      grouped.set(key, {
        ...existing,
        shortLabel: mergedLabel,
        detail: `${existing.detail}；[${m.time}] ${m.detail}`,
      });
    }
  }
  return Array.from(grouped.values()).sort((a, b) => a.time.localeCompare(b.time));
}

export function mapDailyMarkersToMonthly(
  dailyMarkers: SignalMarker[],
  monthlyBars: RawKlineBar[],
): SignalMarker[] {
  if (monthlyBars.length === 0 || dailyMarkers.length === 0) return [];
  const barByYm = new Map<string, RawKlineBar>();
  for (const mb of monthlyBars) {
    barByYm.set(mb.time.slice(0, 7), mb);
  }
  const grouped = new Map<string, SignalMarker>();

  for (const m of dailyMarkers) {
    let targetBar = barByYm.get(m.time.slice(0, 7)) ?? null;
    if (!targetBar) {
      for (let i = 0; i < monthlyBars.length; i++) {
        if (monthlyBars[i].time >= m.time) {
          targetBar = monthlyBars[i];
          break;
        }
      }
    }
    if (!targetBar) {
      targetBar = monthlyBars[monthlyBars.length - 1];
    }
    const side = m.kind.startsWith('B') ? 'B' : 'S';
    const key = `${targetBar.time}:${side}`;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        ...m,
        time: targetBar.time,
        detail: `[${m.time}] ${m.detail}`,
      });
    } else {
      const mergedLabel = existing.shortLabel.includes(m.shortLabel)
        ? existing.shortLabel
        : `${existing.shortLabel}/${m.shortLabel}`;
      grouped.set(key, {
        ...existing,
        shortLabel: mergedLabel,
        detail: `${existing.detail}；[${m.time}] ${m.detail}`,
      });
    }
  }
  return Array.from(grouped.values()).sort((a, b) => a.time.localeCompare(b.time));
}

export function analyzeStock(
  bundle: StockMarketBundle,
  position: StockPosition,
  params: StrategyParams,
  sharedCash: number,
  cashFloor: number,
  totalPortfolioEquity: number,
  stockCount: number,
  session?: { isBeforeTailConfirm?: boolean; todayCst?: string },
  portfolioReserve?: PortfolioReserveSummary,
): StockAnalysis {
  const divOptions: CleanDividendOptions = {
    code: position.code,
    divsPerYear: position.divsPerYear,
  };
  const dailyBars = enrichDailyBars(
    bundle.dailyBars,
    bundle.dividends,
    bundle.quote,
    bundle.valuations,
    bundle.bondYields,
    divOptions,
  );
  const weeklyBars = enrichWeeklyBars(
    bundle.weeklyBars,
    bundle.dividends,
    bundle.quote,
    bundle.valuations,
    bundle.bondYields,
    150,
    20,
    divOptions,
  );
  const monthlyBars = enrichMonthlyBars(
    bundle.monthlyBars ?? [],
    bundle.dividends,
    bundle.quote,
    bundle.valuations,
    bundle.bondYields,
    divOptions,
  );
  const { markers: dailyMarkers, stats } = simulateS7Ratchet(
    dailyBars,
    position,
    params,
    sharedCash,
    cashFloor,
    stockCount,
  );
  const weeklyMarkers = mapDailyMarkersToWeekly(dailyMarkers, weeklyBars);
  const monthlyMarkers = mapDailyMarkersToMonthly(dailyMarkers, monthlyBars);
  const orderPlan = computeLiveOrderPlan(
    dailyBars,
    bundle.quote,
    position,
    params,
    sharedCash,
    cashFloor,
    totalPortfolioEquity,
    bundle.dividends,
    session,
    portfolioReserve,
  );

  return {
    position: { ...position, name: bundle.name || position.name },
    quote: bundle.quote,
    dailyBars,
    weeklyBars,
    monthlyBars,
    dailyMarkers,
    weeklyMarkers,
    monthlyMarkers,
    orderPlan,
    stats,
    dividends: bundle.dividends,
    fetchedAt: bundle.fetchedAt,
  };
}

export function buildMorningTextReport(
  analyses: StockAnalysis[],
  sharedCash: number,
  cashFloor: number,
  portfolioReserve?: PortfolioReserveSummary,
): string {
  if (analyses.length === 0) return '';
  const stockEq = analyses.reduce(
    (sum, a) => sum + (a.position.baseShares + a.position.tShares) * a.orderPlan.lastPrice,
    0,
  );
  const totalEq = sharedCash + stockEq;
  const keepAllowed = sharedCash >= cashFloor;
  const latestDate = analyses[0].orderPlan.lastDate;

  const totalReserved =
    portfolioReserve?.totalReservedCash ??
    analyses.reduce((sum, a) => sum + a.orderPlan.reservedRescueCash, 0);
  const availR4Cash = portfolioReserve?.availableR4Cash ?? Math.max(0, sharedCash - totalReserved);
  const reserveDetails =
    portfolioReserve?.details.map((d) => `${d.name}(${d.labels}需${(d.amount / 10000).toFixed(2)}万)`) ??
    analyses
      .filter((a) => a.orderPlan.reservedRescueCash > 0)
      .map(
        (a) =>
          `${a.position.name}(${a.orderPlan.reservedRescueLabels}需${(a.orderPlan.reservedRescueCash / 10000).toFixed(2)}万)`,
      );
  const resStr =
    reserveDetails.length > 0 ? reserveDetails.join('，') : '无在途套牢T仓（0.00万）';

  const lines: string[] = [
    `📊 【S7棘轮 每日 08:40 早盘策略报告】  最新行情日: ${latestDate}`,
    `💰 账户总资产: ${(totalEq / 10000).toFixed(2)}万 | 共享现金池: ${(sharedCash / 10000).toFixed(2)}万 (${keepAllowed ? '✅ 正常·允许卖三留一' : '⚠️ 低于红线·暂停留一，100%全卖回血'})`,
    `🛡️ 在途救命子弹预留: ${(totalReserved / 10000).toFixed(2)}万 [${resStr}] -> R4 可动用富余现金: ${(availR4Cash / 10000).toFixed(2)}万`,
    '------------------------------------------------------------',
  ];

  for (const a of analyses) {
    const p = a.orderPlan;
    const pos = a.position;
    const divLabel = p.usingExpectedDiv ? '人工预期派息' : '年度干净派息';
    const dyLabel = p.usingExpectedDiv ? '预期股息率' : '真实股息率';
    lines.push(
      `\n▶ 【${pos.name} (${pos.code})】 最新: ${p.lastPrice.toFixed(2)} | ${divLabel}: ${p.divTtm.toFixed(3)} | ${dyLabel}: ${(p.dy * 100).toFixed(2)}%`,
    );
    lines.push(
      `   • 均线参考（14:55尾盘确认，早盘严禁挂止损）: MA20=${p.ma20Display?.toFixed(2) ?? '--'} | MA60=${p.ma60Display?.toFixed(2) ?? '--'} | MA120=${p.ma120Display?.toFixed(2) ?? '--'}`,
    );
    lines.push(
      `   • 熊市熔断: ${p.isBearMa60 ? `🔴 开启 (步长×${p.stepMult})` : '🟢 关闭 (步长×1.0)'} | 估值门控: ${p.maxTier === 4 ? '允许 L1~L4' : '⚠️ 高估仅限 L1~L2'}`,
    );
    lines.push(`   • [R4-Reserve]: ${p.r4Summary}`);
    lines.push(`   • [R3双滤网]:   ${p.r3Summary}`);
    if (p.dividendNotice) {
      lines.push(`   ⚠️ [除息专项纪律]: ${p.dividendNotice.message}`);
    }
    lines.push(`   📌 今日 09:15–09:25 普通限价挂单指令（基准高点锚定: ${p.anchorHigh.toFixed(2)}）：`);

    if (p.nextBuy) {
      lines.push(
        `      [买单] 挂 L${p.nextBuy.tier} 限价买入: ${p.nextBuy.price.toFixed(2)} 元 × ${p.nextBuy.shares} 股 (需资金 ${(p.nextBuy.amount / 10000).toFixed(2)}万 | 来源: ${p.nextBuy.cashTierLabel})`,
      );
      const rem = p.levels
        .slice(pos.tier, p.maxTier)
        .map((lv, idx) => `L${pos.tier + idx + 1}=${lv.toFixed(2)}`)
        .join(' | ');
      lines.push(`      [全档位预览] ${rem}`);
    } else {
      lines.push(`      [买单] ⏸️ 已达当前允许最大层数 (L${pos.tier}/上限L${p.maxTier})，今日不挂买单`);
    }

    if (p.nextSell) {
      const keepTxt =
        p.nextSell.keepShares > 0 ? ` (余 ${p.nextSell.keepShares} 股永久转底仓)` : '';
      lines.push(
        `      [卖单] 挂限价卖出(${p.nextSell.modeLabel} +${(p.nextSell.tpRate * 100).toFixed(1)}%): ${p.nextSell.price.toFixed(2)} 元 × ${p.nextSell.sellShares} 股${keepTxt}`,
      );
    } else {
      lines.push('      [卖单] 当前 T 仓空仓，无需挂止盈卖单');
    }
  }
  return lines.join('\n');
}
