import type { StockAnalysis, TradeJournalEntry } from '../types/stock';

export type CostZeroMilestone =
  | 'zero_achieved'
  | 'iron_wall'
  | 'half_price'
  | 'cushion_built'
  | 'building';

export interface CostZeroProjectionOptions {
  /** Expected annual S5-Pro swing-T return boost (% of current stock market value, e.g. 2.5) */
  annualTBoostPct?: number;
  /** Expected annual dividend per share growth rate (%, e.g. 0 conservative or 3 moderate) */
  divGrowthPct?: number;
  /** Reference calendar year (defaults to current year) */
  baseYear?: number;
  /** Projection horizon in years (default 25) */
  maxYears?: number;
}

export interface CostZeroYearPoint {
  yearOffset: number; // 0..maxYears
  calendarYear: number;
  pureDivNetCostRmb: number;
  withTNetCostRmb: number;
  pureDivPerShare: number;
  withTPerShare: number;
}

export interface StockCostToZero {
  code: string;
  name: string;
  livePrice: number;
  divTtm: number;
  dyPct: number;

  baseShares: number;
  tShares: number;
  totalShares: number;
  hasCustomBaseCost: boolean;
  baseCostPriceUsed: number;
  grossInitialCostRmb: number;
  marketValueRmb: number;

  // Cashflow recovery breakdown (Prior manual + Auto tradeJournal)
  priorDivReceivedRmb: number;
  journalDivReceivedRmb: number;
  totalDivReceivedRmb: number;
  priorTPnlRmb: number;
  journalTPnlRmb: number;
  totalTPnlRmb: number;
  journalKeptShares: number;
  totalRecoveredRmb: number;

  // Current diluted net cost & psychological safety anchor
  remainingNetCostRmb: number;
  effectiveCostPerShare: number;
  divReductionPerShare: number;
  tReductionPerShare: number;
  /** Clamped 0..100 for progress bar */
  progressPct: number;
  /** Unclamped recovery % (can exceed 100% once net cost turns negative) */
  rawRecoveryPct: number;
  /** How much the stock can drop from livePrice before touching net cost (100 if already zero-cost) */
  safetyCushionPct: number;
  milestone: CostZeroMilestone;
  milestoneLabel: string;

  // Forward projection to zero cost
  annualDivIncomeRmb: number;
  annualTBoostRmb: number;
  yearsPureDiv: number | null; // null if divTtm <= 0 or > 40 years
  targetYearPureDiv: number | null;
  yearsWithT: number | null;
  targetYearWithT: number | null;
  yearsSavedByT: number | null;
  curve: CostZeroYearPoint[];
}

export interface PortfolioCostToZeroReport {
  baseYear: number;
  annualTBoostPct: number;
  divGrowthPct: number;
  items: StockCostToZero[];

  grossInitialCostRmb: number;
  totalMarketValueRmb: number;
  totalDivReceivedRmb: number;
  totalTPnlRmb: number;
  totalRecoveredRmb: number;
  remainingNetCostRmb: number;
  progressPct: number;
  rawRecoveryPct: number;
  safetyCushionPct: number;
  milestone: CostZeroMilestone;
  milestoneLabel: string;

  totalAnnualDivRmb: number;
  totalAnnualTBoostRmb: number;
  yearsPureDiv: number | null;
  targetYearPureDiv: number | null;
  yearsWithT: number | null;
  targetYearWithT: number | null;
  yearsSavedByT: number | null;
  curve: CostZeroYearPoint[];
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function classifyMilestone(rawRecoveryPct: number): {
  milestone: CostZeroMilestone;
  label: string;
} {
  if (rawRecoveryPct >= 100) {
    return { milestone: 'zero_achieved', label: '零成本永动机' };
  }
  if (rawRecoveryPct >= 75) {
    return { milestone: 'iron_wall', label: '铁血防线 75%+' };
  }
  if (rawRecoveryPct >= 50) {
    return { milestone: 'half_price', label: '半价持仓 50%+' };
  }
  if (rawRecoveryPct >= 25) {
    return { milestone: 'cushion_built', label: '安全垫已筑 25%+' };
  }
  return { milestone: 'building', label: '复利蓄力期' };
}

function projectYearsToZero(
  remainingCost: number,
  annualDiv0: number,
  annualT0: number,
  divGrowthRate: number,
  maxScanYears = 40,
): number | null {
  if (remainingCost <= 0) return 0;
  if (annualDiv0 + annualT0 <= 1) return null;

  let rem = remainingCost;
  for (let y = 1; y <= maxScanYears; y++) {
    const divY = Math.max(0, annualDiv0 * Math.pow(1 + divGrowthRate, y - 1));
    const inflow = divY + Math.max(0, annualT0);
    if (inflow <= 0) return null;
    if (rem <= inflow) {
      return round1(y - 1 + rem / inflow);
    }
    rem -= inflow;
  }
  return null;
}

function buildProjectionCurve(
  remainingCost: number,
  totalShares: number,
  annualDiv0: number,
  annualT0: number,
  divGrowthRate: number,
  baseYear: number,
  maxYears: number,
): CostZeroYearPoint[] {
  const denomShares = Math.max(1, totalShares);
  const points: CostZeroYearPoint[] = [
    {
      yearOffset: 0,
      calendarYear: baseYear,
      pureDivNetCostRmb: round2(remainingCost),
      withTNetCostRmb: round2(remainingCost),
      pureDivPerShare: round2(remainingCost / denomShares),
      withTPerShare: round2(remainingCost / denomShares),
    },
  ];

  let remPure = remainingCost;
  let remWithT = remainingCost;

  for (let y = 1; y <= maxYears; y++) {
    const divY = Math.max(0, annualDiv0 * Math.pow(1 + divGrowthRate, y - 1));
    remPure -= divY;
    remWithT -= divY + Math.max(0, annualT0);
    points.push({
      yearOffset: y,
      calendarYear: baseYear + y,
      pureDivNetCostRmb: round2(remPure),
      withTNetCostRmb: round2(remWithT),
      pureDivPerShare: round2(remPure / denomShares),
      withTPerShare: round2(remWithT / denomShares),
    });
  }
  return points;
}

/**
 * Computes a single stock's Dividend + Swing-T Cost-to-Zero progress, psychological safety cushion,
 * and year-by-year projection to zero effective cost.
 */
export function computeStockCostToZero(
  analysis: StockAnalysis,
  journal: TradeJournalEntry[],
  options: CostZeroProjectionOptions = {},
): StockCostToZero {
  const { position, orderPlan } = analysis;
  const annualTBoostPct = Math.max(0, Math.min(12, options.annualTBoostPct ?? 2.5));
  const divGrowthPct = Math.max(-10, Math.min(15, options.divGrowthPct ?? 0));
  const divGrowthRate = divGrowthPct / 100;
  const maxYears = Math.max(5, Math.min(30, options.maxYears ?? 20));
  const baseYear =
    options.baseYear ??
    (Number(orderPlan.lastDate.slice(0, 4)) || new Date().getFullYear());

  const livePrice = Math.max(0.01, orderPlan.lastPrice);
  const divTtm = Math.max(0, orderPlan.divTtm);
  const dyPct = round2((divTtm / livePrice) * 100);

  let journalDivReceivedRmb = 0;
  let journalTPnlRmb = 0;
  let journalKeptShares = 0;

  for (const entry of journal) {
    if (entry.code !== position.code) continue;
    if (entry.kind === 'EX_DIV_ADJUST' && entry.realizedPnl !== null) {
      journalDivReceivedRmb += entry.realizedPnl;
    } else if (entry.kind === 'SELL_S5') {
      if (entry.realizedPnl !== null) journalTPnlRmb += entry.realizedPnl;
      if (entry.keepShares > 0) journalKeptShares += entry.keepShares;
    }
  }

  const hasCustomBaseCost =
    position.baseCostPrice !== null &&
    position.baseCostPrice !== undefined &&
    position.baseCostPrice > 0;
  const baseCostPriceUsed = hasCustomBaseCost ? (position.baseCostPrice as number) : livePrice;

  const baseShares = Math.max(0, position.baseShares);
  const tShares = Math.max(0, position.tShares);
  const totalShares = baseShares + tShares;
  const effectiveShares = totalShares > 0 ? totalShares : Math.max(100, position.unitShares);

  const tCostRmb =
    tShares > 0 && position.tAvgCost > 0 ? tShares * position.tAvgCost : tShares * livePrice;
  const grossInitialCostRmb =
    totalShares > 0
      ? baseShares * baseCostPriceUsed + tCostRmb
      : effectiveShares * baseCostPriceUsed;
  const marketValueRmb = totalShares * livePrice;

  const priorDivReceivedRmb = Math.max(0, position.priorDivReceived ?? 0);
  const priorTPnlRmb = position.priorTPnl ?? 0;
  const totalDivReceivedRmb = priorDivReceivedRmb + journalDivReceivedRmb;
  const totalTPnlRmb = priorTPnlRmb + journalTPnlRmb;
  const totalRecoveredRmb = totalDivReceivedRmb + totalTPnlRmb;

  const remainingNetCostRmb = grossInitialCostRmb - totalRecoveredRmb;
  const effectiveCostPerShare = remainingNetCostRmb / effectiveShares;
  const divReductionPerShare = totalDivReceivedRmb / effectiveShares;
  const tReductionPerShare = totalTPnlRmb / effectiveShares;

  const rawRecoveryPct =
    grossInitialCostRmb > 0 ? (totalRecoveredRmb / grossInitialCostRmb) * 100 : 0;
  const progressPct = Math.max(0, Math.min(100, rawRecoveryPct));
  const safetyCushionPct =
    effectiveCostPerShare <= 0
      ? 100
      : ((livePrice - effectiveCostPerShare) / livePrice) * 100;

  const { milestone, label: milestoneLabel } = classifyMilestone(rawRecoveryPct);

  const annualDivIncomeRmb = effectiveShares * divTtm;
  const annualTBoostRmb = effectiveShares * livePrice * (annualTBoostPct / 100);

  const yearsPureDiv = projectYearsToZero(
    remainingNetCostRmb,
    annualDivIncomeRmb,
    0,
    divGrowthRate,
  );
  const yearsWithT = projectYearsToZero(
    remainingNetCostRmb,
    annualDivIncomeRmb,
    annualTBoostRmb,
    divGrowthRate,
  );
  const targetYearPureDiv =
    yearsPureDiv !== null ? Math.ceil(baseYear + yearsPureDiv) : null;
  const targetYearWithT =
    yearsWithT !== null ? Math.ceil(baseYear + yearsWithT) : null;
  const yearsSavedByT =
    yearsPureDiv !== null && yearsWithT !== null
      ? round1(Math.max(0, yearsPureDiv - yearsWithT))
      : null;

  const curve = buildProjectionCurve(
    remainingNetCostRmb,
    effectiveShares,
    annualDivIncomeRmb,
    annualTBoostRmb,
    divGrowthRate,
    baseYear,
    maxYears,
  );

  return {
    code: position.code,
    name: position.name,
    livePrice: round2(livePrice),
    divTtm,
    dyPct,
    baseShares,
    tShares,
    totalShares,
    hasCustomBaseCost,
    baseCostPriceUsed: round2(baseCostPriceUsed),
    grossInitialCostRmb: round2(grossInitialCostRmb),
    marketValueRmb: round2(marketValueRmb),
    priorDivReceivedRmb: round2(priorDivReceivedRmb),
    journalDivReceivedRmb: round2(journalDivReceivedRmb),
    totalDivReceivedRmb: round2(totalDivReceivedRmb),
    priorTPnlRmb: round2(priorTPnlRmb),
    journalTPnlRmb: round2(journalTPnlRmb),
    totalTPnlRmb: round2(totalTPnlRmb),
    journalKeptShares,
    totalRecoveredRmb: round2(totalRecoveredRmb),
    remainingNetCostRmb: round2(remainingNetCostRmb),
    effectiveCostPerShare: round2(effectiveCostPerShare),
    divReductionPerShare: round2(divReductionPerShare),
    tReductionPerShare: round2(tReductionPerShare),
    progressPct: round1(progressPct),
    rawRecoveryPct: round1(rawRecoveryPct),
    safetyCushionPct: round1(safetyCushionPct),
    milestone,
    milestoneLabel,
    annualDivIncomeRmb: round2(annualDivIncomeRmb),
    annualTBoostRmb: round2(annualTBoostRmb),
    yearsPureDiv,
    targetYearPureDiv,
    yearsWithT,
    targetYearWithT,
    yearsSavedByT,
    curve,
  };
}

/**
 * Aggregates all portfolio holdings into a unified Cost-to-Zero report and combined trajectory.
 */
export function buildPortfolioCostToZeroReport(
  analyses: StockAnalysis[],
  journal: TradeJournalEntry[],
  options: CostZeroProjectionOptions = {},
): PortfolioCostToZeroReport {
  const annualTBoostPct = Math.max(0, Math.min(12, options.annualTBoostPct ?? 2.5));
  const divGrowthPct = Math.max(-10, Math.min(15, options.divGrowthPct ?? 0));
  const divGrowthRate = divGrowthPct / 100;
  const maxYears = Math.max(5, Math.min(30, options.maxYears ?? 20));
  const baseYear =
    options.baseYear ??
    (analyses[0]?.orderPlan.lastDate
      ? Number(analyses[0].orderPlan.lastDate.slice(0, 4))
      : new Date().getFullYear());

  const items = analyses.map((a) =>
    computeStockCostToZero(a, journal, {
      annualTBoostPct,
      divGrowthPct,
      baseYear,
      maxYears,
    }),
  );

  const grossInitialCostRmb = items.reduce((sum, s) => sum + s.grossInitialCostRmb, 0);
  const totalMarketValueRmb = items.reduce((sum, s) => sum + s.marketValueRmb, 0);
  const totalDivReceivedRmb = items.reduce((sum, s) => sum + s.totalDivReceivedRmb, 0);
  const totalTPnlRmb = items.reduce((sum, s) => sum + s.totalTPnlRmb, 0);
  const totalRecoveredRmb = totalDivReceivedRmb + totalTPnlRmb;
  const remainingNetCostRmb = grossInitialCostRmb - totalRecoveredRmb;

  const rawRecoveryPct =
    grossInitialCostRmb > 0 ? (totalRecoveredRmb / grossInitialCostRmb) * 100 : 0;
  const progressPct = Math.max(0, Math.min(100, rawRecoveryPct));
  const safetyCushionPct =
    remainingNetCostRmb <= 0
      ? 100
      : totalMarketValueRmb > 0
        ? ((totalMarketValueRmb - remainingNetCostRmb) / totalMarketValueRmb) * 100
        : 0;

  const { milestone, label: milestoneLabel } = classifyMilestone(rawRecoveryPct);

  const totalAnnualDivRmb = items.reduce((sum, s) => sum + s.annualDivIncomeRmb, 0);
  const totalAnnualTBoostRmb = items.reduce((sum, s) => sum + s.annualTBoostRmb, 0);

  const yearsPureDiv = projectYearsToZero(
    remainingNetCostRmb,
    totalAnnualDivRmb,
    0,
    divGrowthRate,
  );
  const yearsWithT = projectYearsToZero(
    remainingNetCostRmb,
    totalAnnualDivRmb,
    totalAnnualTBoostRmb,
    divGrowthRate,
  );
  const targetYearPureDiv =
    yearsPureDiv !== null ? Math.ceil(baseYear + yearsPureDiv) : null;
  const targetYearWithT =
    yearsWithT !== null ? Math.ceil(baseYear + yearsWithT) : null;
  const yearsSavedByT =
    yearsPureDiv !== null && yearsWithT !== null
      ? round1(Math.max(0, yearsPureDiv - yearsWithT))
      : null;

  const curve = buildProjectionCurve(
    remainingNetCostRmb,
    1, // portfolio curve tracked in RMB
    totalAnnualDivRmb,
    totalAnnualTBoostRmb,
    divGrowthRate,
    baseYear,
    maxYears,
  );

  return {
    baseYear,
    annualTBoostPct,
    divGrowthPct,
    items,
    grossInitialCostRmb: round2(grossInitialCostRmb),
    totalMarketValueRmb: round2(totalMarketValueRmb),
    totalDivReceivedRmb: round2(totalDivReceivedRmb),
    totalTPnlRmb: round2(totalTPnlRmb),
    totalRecoveredRmb: round2(totalRecoveredRmb),
    remainingNetCostRmb: round2(remainingNetCostRmb),
    progressPct: round1(progressPct),
    rawRecoveryPct: round1(rawRecoveryPct),
    safetyCushionPct: round1(safetyCushionPct),
    milestone,
    milestoneLabel,
    totalAnnualDivRmb: round2(totalAnnualDivRmb),
    totalAnnualTBoostRmb: round2(totalAnnualTBoostRmb),
    yearsPureDiv,
    targetYearPureDiv,
    yearsWithT,
    targetYearWithT,
    yearsSavedByT,
    curve,
  };
}
