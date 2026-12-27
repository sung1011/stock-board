import type { DividendRecord, EnrichedBar } from '../types/stock';

export interface ExDivEventRecord {
  exDate: string;
  recordDate?: string;
  planText?: string;
  cashPerShare: number;
  /** Last cum-dividend trading day close (T-1) */
  preExClose: number;
  /** Exchange ex-dividend reference price (preExClose - cashPerShare) */
  exRefPrice: number;
  /** Single-payout dividend gap % = cashPerShare / preExClose * 100 */
  divGapPct: number;
  /** Pre-ex 5 trading-day run-up % (T-6 -> T-1) */
  preRun5Pct: number | null;
  /** Pre-ex 10 trading-day run-up % (T-11 -> T-1) */
  preRun10Pct: number | null;
  /** Pure post-ex return % relative to exRefPrice at D1 (ex-day close), D5, D10, D20, D60 */
  retD1Pct: number | null;
  retD5Pct: number | null;
  retD10Pct: number | null;
  retD20Pct: number | null;
  retD60Pct: number | null;
  /** Deepest discount % (low vs exRefPrice) within first 20 trading days after ex-date */
  maxDiscount20Pct: number | null;
  /** Trading day offset (1..20) when the deepest 20-day discount occurred */
  troughDay20: number | null;
  /** Number of trading days (1..120) until intraday high completely filled preExClose (null if unfilled) */
  daysToFullFill: number | null;
  filledWithin20: boolean;
  filledWithin60: boolean;
  filledWithin120: boolean;
  /** Outcome classification based on 20-day fill & 10-day post-ex performance */
  outcome: 'fast_fill' | 'slow_fill' | 'discount' | 'pending';
  /** Number of post-ex trading days available in dataset */
  postDaysAvailable: number;
  /** Relative trajectory points from offset -10..+30 (% vs preExClose for <0, % vs exRefPrice for >=1) */
  trajectory: Record<number, number>;
}

export interface ExDivTrajectoryPoint {
  offset: number; // -10..-1 (pre-ex), 0 (ref=0), 1..30 (post-ex trading days)
  meanPct: number;
  medianPct: number;
  p25Pct: number;
  p75Pct: number;
  positiveRatePct: number;
  sampleCount: number;
}

export type ExDivDisciplineTone = 'wait_discount' | 'normal_fill' | 'balanced';

export interface ExDivDisciplineAdvice {
  tone: ExDivDisciplineTone;
  title: string;
  recommendedWaitDays: number;
  summary: string;
}

export interface ExDivWindowStat {
  label: string;
  days: number;
  sampleCount: number;
  meanPct: number | null;
  medianPct: number | null;
  positiveRatePct: number | null;
}

export interface ExDivFillSummary {
  code: string;
  name: string;
  totalEvents: number;
  completed60Events: number;
  earliestExDate: string;
  latestExDate: string;

  avgDivGapPct: number;
  avgPreRun5Pct: number | null;
  avgPreRun10Pct: number | null;
  preRun5PositiveRatePct: number | null;

  fillRate20Pct: number;
  fillRate60Pct: number;
  fillRate120Pct: number;
  medianDaysToFill: number | null;
  fastestFillDays: number | null;

  /** Rate of events trading BELOW exRefPrice (贴权) at D5 / D10 / D20 */
  discountRateD5Pct: number | null;
  discountRateD10Pct: number | null;
  avgMaxDiscount20Pct: number | null;
  medianMaxDiscount20Pct: number | null;
  medianTroughDay20: number | null;

  windowStats: ExDivWindowStat[];
  trajectory: ExDivTrajectoryPoint[];
  discipline: ExDivDisciplineAdvice;
  events: ExDivEventRecord[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function parseDateMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function buildWindowStat(
  label: string,
  days: number,
  values: Array<number | null>,
): ExDivWindowStat {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const m = mean(valid);
  const med = quantile(valid, 0.5);
  const pos = valid.length > 0 ? (valid.filter((v) => v > 0).length / valid.length) * 100 : null;
  return {
    label,
    days,
    sampleCount: valid.length,
    meanPct: m !== null ? round2(m) : null,
    medianPct: med !== null ? round2(med) : null,
    positiveRatePct: pos !== null ? round1(pos) : null,
  };
}

/**
 * Analyzes every historical cash dividend ex-date within `bars` to quantify pre-ex run-up (抢权),
 * post-ex fill vs discount (填权 / 贴权) speed, deepest discount window, average trajectory,
 * and data-backed Rule #4 L1 resume guidance.
 */
export function analyzeExDividendHistory(
  code: string,
  name: string,
  bars: EnrichedBar[],
  dividends: DividendRecord[],
): ExDivFillSummary | null {
  if (bars.length < 10) return null;

  // Prefer official DividendRecords when available; only fall back to bar.div when official records are absent
  const mergedByDate = new Map<string, DividendRecord>();
  const validOfficial = dividends.filter(
    (d) => Boolean(d.exDate) && Number.isFinite(d.cashPerShare) && d.cashPerShare > 0,
  );

  if (validOfficial.length > 0) {
    for (const d of validOfficial) {
      const prev = mergedByDate.get(d.exDate);
      if (prev) {
        mergedByDate.set(d.exDate, {
          ...prev,
          cashPerShare: round2((prev.cashPerShare + d.cashPerShare) * 100) / 100,
        });
      } else {
        mergedByDate.set(d.exDate, { ...d });
      }
    }
  } else {
    for (const b of bars) {
      if (b.div > 0) {
        mergedByDate.set(b.time, {
          exDate: b.time,
          cashPerShare: b.div,
          planText: '历史除息',
        });
      }
    }
  }

  const firstBarDate = bars[0].time;
  const lastBarDate = bars[bars.length - 1].time;
  const candidateRecords = Array.from(mergedByDate.values())
    .filter((d) => d.exDate > firstBarDate && d.exDate <= lastBarDate)
    .sort((a, b) => a.exDate.localeCompare(b.exDate));

  if (candidateRecords.length === 0) return null;

  const events: ExDivEventRecord[] = [];

  for (const rec of candidateRecords) {
    // Locate first trading bar on or shortly after exDate (<= 7 calendar days)
    let exIdx = -1;
    for (let i = 1; i < bars.length; i++) {
      if (bars[i].time >= rec.exDate) {
        const gapDays = (parseDateMs(bars[i].time) - parseDateMs(rec.exDate)) / 86_400_000;
        if (gapDays <= 7) exIdx = i;
        break;
      }
    }
    if (exIdx < 1) continue;

    const preBar = bars[exIdx - 1];
    const exBar = bars[exIdx];
    const preExClose = preBar.rawClose;
    const cashPerShare = rec.cashPerShare;
    if (preExClose <= 0 || cashPerShare <= 0 || cashPerShare >= preExClose * 0.4) continue;

    const exRefPrice = preExClose - cashPerShare;
    // Exclude bonus-share / stock-split ex-dates (e.g. 10送转10) where raw open drops far beyond cash dividend
    if (exBar.rawOpen > 0 && Math.abs(exBar.rawOpen / exRefPrice - 1) > 0.22) {
      continue;
    }
    const divGapPct = (cashPerShare / preExClose) * 100;

    // Pre-ex run-up using QFQ close (immune to earlier ex-dates)
    const preRun5Pct =
      exIdx - 1 - 5 >= 0 && bars[exIdx - 6].close > 0
        ? round2(((preBar.close - bars[exIdx - 6].close) / bars[exIdx - 6].close) * 100)
        : null;
    const preRun10Pct =
      exIdx - 1 - 10 >= 0 && bars[exIdx - 11].close > 0
        ? round2(((preBar.close - bars[exIdx - 11].close) / bars[exIdx - 11].close) * 100)
        : null;

    const trajectory: Record<number, number> = { 0: 0 };
    for (let off = -10; off <= -1; off++) {
      const idx = exIdx - 1 + off;
      if (idx >= 0 && preBar.close > 0) {
        trajectory[off] = round2(((bars[idx].close - preBar.close) / preBar.close) * 100);
      }
    }

    const postDaysAvailable = bars.length - exIdx;
    const maxScan = Math.min(120, postDaysAvailable);
    let extraDivs = 0;

    let retD1Pct: number | null = null;
    let retD5Pct: number | null = null;
    let retD10Pct: number | null = null;
    let retD20Pct: number | null = null;
    let retD60Pct: number | null = null;

    let maxDiscount20Pct: number | null = null;
    let troughDay20: number | null = null;
    let daysToFullFill: number | null = null;

    for (let k = 1; k <= maxScan; k++) {
      const bar = bars[exIdx + k - 1];
      // Add any subsequent cash dividends paid AFTER this ex-date so fill measurement stays total-return true
      if (k > 1 && bar.div > 0) {
        extraDivs += bar.div;
      }

      const adjClose = bar.rawClose + extraDivs;
      const adjHigh = bar.rawHigh + extraDivs;
      const adjLow = bar.rawLow + extraDivs;

      const closeRet = ((adjClose - exRefPrice) / exRefPrice) * 100;
      const lowRet = ((adjLow - exRefPrice) / exRefPrice) * 100;

      if (k <= 30) {
        trajectory[k] = round2(closeRet);
      }
      if (k === 1) retD1Pct = round2(closeRet);
      if (k === 5) retD5Pct = round2(closeRet);
      if (k === 10) retD10Pct = round2(closeRet);
      if (k === 20) retD20Pct = round2(closeRet);
      if (k === 60) retD60Pct = round2(closeRet);

      if (k <= 20) {
        if (maxDiscount20Pct === null || lowRet < maxDiscount20Pct) {
          maxDiscount20Pct = round2(lowRet);
          troughDay20 = k;
        }
      }

      if (daysToFullFill === null && adjHigh >= preExClose - 0.005) {
        daysToFullFill = k;
      }
    }

    const filledWithin20 = daysToFullFill !== null && daysToFullFill <= 20;
    const filledWithin60 = daysToFullFill !== null && daysToFullFill <= 60;
    const filledWithin120 = daysToFullFill !== null && daysToFullFill <= 120;

    let outcome: ExDivEventRecord['outcome'] = 'discount';
    if (filledWithin20) {
      outcome = 'fast_fill';
    } else if (filledWithin120) {
      outcome = 'slow_fill';
    } else if (postDaysAvailable < 20) {
      outcome = 'pending';
    } else {
      outcome = 'discount';
    }

    events.push({
      exDate: bars[exIdx].time,
      recordDate: rec.recordDate,
      planText: rec.planText,
      cashPerShare: round2(cashPerShare * 100) / 100,
      preExClose: round2(preExClose),
      exRefPrice: round2(exRefPrice),
      divGapPct: round2(divGapPct),
      preRun5Pct,
      preRun10Pct,
      retD1Pct,
      retD5Pct,
      retD10Pct,
      retD20Pct,
      retD60Pct,
      maxDiscount20Pct,
      troughDay20,
      daysToFullFill,
      filledWithin20,
      filledWithin60,
      filledWithin120,
      outcome,
      postDaysAvailable,
      trajectory,
    });
  }

  if (events.length === 0) return null;

  const avgDivGapPct = round2(mean(events.map((e) => e.divGapPct)) ?? 0);
  const pre5Vals = events.map((e) => e.preRun5Pct).filter((v): v is number => v !== null);
  const pre10Vals = events.map((e) => e.preRun10Pct).filter((v): v is number => v !== null);
  const avgPreRun5Pct = pre5Vals.length > 0 ? round2(mean(pre5Vals)!) : null;
  const avgPreRun10Pct = pre10Vals.length > 0 ? round2(mean(pre10Vals)!) : null;
  const preRun5PositiveRatePct =
    pre5Vals.length > 0
      ? round1((pre5Vals.filter((v) => v > 0).length / pre5Vals.length) * 100)
      : null;

  const eligible20 = events.filter((e) => e.postDaysAvailable >= 10 || e.filledWithin20);
  const eligible60 = events.filter((e) => e.postDaysAvailable >= 30 || e.filledWithin60);
  const eligible120 = events.filter((e) => e.postDaysAvailable >= 40 || e.filledWithin120);

  const fillRate20Pct =
    eligible20.length > 0
      ? round1((eligible20.filter((e) => e.filledWithin20).length / eligible20.length) * 100)
      : 0;
  const fillRate60Pct =
    eligible60.length > 0
      ? round1((eligible60.filter((e) => e.filledWithin60).length / eligible60.length) * 100)
      : 0;
  const fillRate120Pct =
    eligible120.length > 0
      ? round1((eligible120.filter((e) => e.filledWithin120).length / eligible120.length) * 100)
      : 0;

  const fillDaysList = events
    .map((e) => e.daysToFullFill)
    .filter((d): d is number => d !== null);
  const medianDaysToFill =
    fillDaysList.length > 0 ? Math.round(quantile(fillDaysList, 0.5)!) : null;
  const fastestFillDays = fillDaysList.length > 0 ? Math.min(...fillDaysList) : null;

  const d5Valid = events.map((e) => e.retD5Pct).filter((v): v is number => v !== null);
  const d10Valid = events.map((e) => e.retD10Pct).filter((v): v is number => v !== null);
  const discountRateD5Pct =
    d5Valid.length > 0
      ? round1((d5Valid.filter((v) => v < 0).length / d5Valid.length) * 100)
      : null;
  const discountRateD10Pct =
    d10Valid.length > 0
      ? round1((d10Valid.filter((v) => v < 0).length / d10Valid.length) * 100)
      : null;

  const disc20Vals = events
    .map((e) => e.maxDiscount20Pct)
    .filter((v): v is number => v !== null);
  const troughDaysWhenDiscount = events
    .filter((e) => e.maxDiscount20Pct !== null && e.maxDiscount20Pct < -0.3 && e.troughDay20 !== null)
    .map((e) => e.troughDay20!);

  const avgMaxDiscount20Pct = disc20Vals.length > 0 ? round2(mean(disc20Vals)!) : null;
  const medianMaxDiscount20Pct =
    disc20Vals.length > 0 ? round2(quantile(disc20Vals, 0.5)!) : null;
  const medianTroughDay20 =
    troughDaysWhenDiscount.length > 0
      ? Math.round(quantile(troughDaysWhenDiscount, 0.5)!)
      : null;

  const windowStats: ExDivWindowStat[] = [
    buildWindowStat('除息前5日', -5, events.map((e) => e.preRun5Pct)),
    buildWindowStat('除息首日', 1, events.map((e) => e.retD1Pct)),
    buildWindowStat('除息后5日', 5, events.map((e) => e.retD5Pct)),
    buildWindowStat('除息后10日', 10, events.map((e) => e.retD10Pct)),
    buildWindowStat('除息后20日', 20, events.map((e) => e.retD20Pct)),
    buildWindowStat('除息后60日', 60, events.map((e) => e.retD60Pct)),
  ];

  // Build average & percentile trajectory across relative trading days -10..+30
  const trajectory: ExDivTrajectoryPoint[] = [];
  for (let off = -10; off <= 30; off++) {
    const vals: number[] = [];
    for (const ev of events) {
      const v = ev.trajectory[off];
      if (v !== undefined && Number.isFinite(v)) vals.push(v);
    }
    if (vals.length === 0) continue;
    trajectory.push({
      offset: off,
      meanPct: round2(mean(vals) ?? 0),
      medianPct: round2(quantile(vals, 0.5) ?? 0),
      p25Pct: round2(quantile(vals, 0.25) ?? 0),
      p75Pct: round2(quantile(vals, 0.75) ?? 0),
      positiveRatePct: round1((vals.filter((v) => v > 0).length / vals.length) * 100),
      sampleCount: vals.length,
    });
  }

  // Synthesize data-backed Rule #4 L1 resume guidance
  const medD5 = windowStats[2].medianPct ?? 0;
  const medD10 = windowStats[3].medianPct ?? 0;
  const d10Disc = discountRateD10Pct ?? 50;
  const d5Disc = discountRateD5Pct ?? 50;
  const medMaxDisc = medianMaxDiscount20Pct ?? 0;

  let discipline: ExDivDisciplineAdvice;
  if (d10Disc >= 55 || (d5Disc >= 55 && medMaxDisc <= -2.2) || medD10 <= -1.2) {
    const waitDays = Math.max(4, Math.min(12, medianTroughDay20 ?? 8));
    discipline = {
      tone: 'wait_discount',
      title: `贴权概率较高 · 建议除息后多等 ${waitDays} 个交易日再恢复新 L1`,
      recommendedWaitDays: waitDays,
      summary: `近 ${events.length} 次除息中，第 5 日贴权率 ${d5Disc.toFixed(0)}%、第 10 日贴权率 ${d10Disc.toFixed(0)}%，20 日内中位最大贴权 ${medMaxDisc.toFixed(2)}%（中位第 ${medianTroughDay20 ?? waitDays} 日见底）。建议除息日先对在途挂单等额减去每股派息，空仓新开 L1 可耐心多等 ${waitDays} 日避开初期贴权坑。`,
    };
  } else if (fillRate60Pct >= 62 && medD10 >= 0 && medD5 >= -0.3) {
    discipline = {
      tone: 'normal_fill',
      title: '填权韧性较强 · 除息日可按除权价正常恢复 L1 挂单',
      recommendedWaitDays: 0,
      summary: `近 ${events.length} 次除息中，60 日内完整填权率达 ${fillRate60Pct.toFixed(0)}%${medianDaysToFill !== null ? `（中位 ${medianDaysToFill} 个交易日填满）` : ''}，除息后 10 日中位表现 ${medD10 >= 0 ? '+' : ''}${medD10.toFixed(2)}%。除息日将所有未成交挂单减去每股派息后即可正常恢复执行，不必过度踏空。`,
    };
  } else {
    const waitDays = Math.max(2, Math.min(6, Math.round((medianTroughDay20 ?? 4) / 2)));
    discipline = {
      tone: 'balanced',
      title: `填权与贴权均衡 · 除息后可观察 ${waitDays} 日或正常微调挂单`,
      recommendedWaitDays: waitDays,
      summary: `近 ${events.length} 次除息 60 日填权率 ${fillRate60Pct.toFixed(0)}%，第 10 日贴权率 ${d10Disc.toFixed(0)}%，20 日中位最大贴权 ${medMaxDisc.toFixed(2)}%。股权登记日前 2~3 日仍应停买 L1 避 20% 短线红利税，除息后按铁律扣除派息额正常跟进即可。`,
    };
  }

  return {
    code,
    name,
    totalEvents: events.length,
    completed60Events: eligible60.length,
    earliestExDate: events[0].exDate,
    latestExDate: events[events.length - 1].exDate,
    avgDivGapPct,
    avgPreRun5Pct,
    avgPreRun10Pct,
    preRun5PositiveRatePct,
    fillRate20Pct,
    fillRate60Pct,
    fillRate120Pct,
    medianDaysToFill,
    fastestFillDays,
    discountRateD5Pct,
    discountRateD10Pct,
    avgMaxDiscount20Pct,
    medianMaxDiscount20Pct,
    medianTroughDay20,
    windowStats,
    trajectory,
    discipline,
    events: [...events].reverse(), // newest first for UI table
  };
}
