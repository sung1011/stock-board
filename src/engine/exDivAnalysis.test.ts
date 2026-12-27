import { describe, expect, it } from 'vitest';
import { analyzeExDividendHistory } from './exDivAnalysis';
import type { DividendRecord, EnrichedBar } from '../types/stock';

function buildSyntheticDividendBars(
  pattern: 'fill' | 'discount',
): { bars: EnrichedBar[]; dividends: DividendRecord[] } {
  const totalDays = 260;
  const exIndices = [40, 140]; // 2 semi-annual dividends with plenty of pre/post bars
  const cashDiv = 2.0;
  const baseMs = Date.UTC(2025, 0, 2);

  const rawPrices: number[] = [];
  let px = 50.0;
  for (let i = 0; i < totalDays; i++) {
    if (exIndices.includes(i)) {
      // Exact exchange ex-dividend drop at open
      px -= cashDiv;
    }
    const sinceEx = exIndices
      .filter((idx) => idx <= i)
      .map((idx) => i - idx)
      .sort((a, b) => a - b)[0];

    if (sinceEx !== undefined && sinceEx >= 0 && sinceEx < 25) {
      if (pattern === 'fill') {
        // Steadily fills the 2.0 gap within ~8 trading days (+0.32/day)
        px += sinceEx < 10 ? 0.32 : 0.05;
      } else {
        // Discounts sharply for first 8 trading days (-0.35/day), then drifts sideways below exRef
        px += sinceEx < 8 ? -0.35 : 0.04;
      }
    } else {
      // Mild pre-ex upward drift
      px += 0.04;
    }
    rawPrices.push(Number(px.toFixed(2)));
  }

  // Compute additive QFQ closes (subtract remaining future dividends)
  const bars: EnrichedBar[] = rawPrices.map((rawC, i) => {
    const dt = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    const futureDiv = exIndices.filter((idx) => idx > i).length * cashDiv;
    const qfqC = Number((rawC - futureDiv).toFixed(2));
    const divToday = exIndices.includes(i) ? cashDiv : 0;
    return {
      time: dt,
      open: qfqC,
      high: Number((qfqC + 0.15).toFixed(2)),
      low: Number((qfqC - 0.15).toFixed(2)),
      close: qfqC,
      rawOpen: rawC,
      rawHigh: Number((rawC + 0.15).toFixed(2)),
      rawLow: Number((rawC - 0.15).toFixed(2)),
      rawClose: rawC,
      volume: 100000,
      div: divToday,
      ma20: qfqC,
      ma60: qfqC,
      ma120: qfqC,
      ma60Slope: 0,
      isBearMa60: false,
      divTtm: cashDiv * 2,
      dy: (cashDiv * 2) / rawC,
      volMa5: 100000,
      volMa20: 100000,
      pb: 0.9,
      peTtm: 8,
      bondYield10y: 1.7,
      dividendSpread: 3.0,
      pbPct: 0.4,
      dyPct: 0.6,
      valTemp: 40,
      macdDif: 0,
      macdDea: 0,
      macdHist: 0,
    };
  });

  const dividends: DividendRecord[] = exIndices.map((idx) => ({
    exDate: bars[idx].time,
    cashPerShare: cashDiv,
    planText: '10派20元',
  }));

  return { bars, dividends };
}

describe('exDivAnalysis engine', () => {
  it('identifies fast full-fill pattern and recommends normal_fill discipline', () => {
    const { bars, dividends } = buildSyntheticDividendBars('fill');
    const summary = analyzeExDividendHistory('600036', '招商银行', bars, dividends);

    expect(summary).not.toBeNull();
    expect(summary!.totalEvents).toBe(2);
    expect(summary!.fillRate20Pct).toBe(100);
    expect(summary!.fillRate60Pct).toBe(100);
    expect(summary!.medianDaysToFill).not.toBeNull();
    expect(summary!.medianDaysToFill!).toBeLessThanOrEqual(10);
    expect(summary!.discountRateD10Pct).toBe(0);
    expect(summary!.discipline.tone).toBe('normal_fill');
    expect(summary!.discipline.recommendedWaitDays).toBe(0);
    expect(summary!.trajectory.length).toBeGreaterThanOrEqual(40);
  });

  it('identifies persistent post-ex discount pattern and recommends waiting before L1', () => {
    const { bars, dividends } = buildSyntheticDividendBars('discount');
    const summary = analyzeExDividendHistory('601318', '中国平安', bars, dividends);

    expect(summary).not.toBeNull();
    expect(summary!.totalEvents).toBe(2);
    expect(summary!.fillRate20Pct).toBe(0);
    expect(summary!.discountRateD5Pct).toBe(100);
    expect(summary!.discountRateD10Pct).toBe(100);
    expect(summary!.medianMaxDiscount20Pct!).toBeLessThan(-3);
    expect(summary!.medianTroughDay20).toBeGreaterThanOrEqual(6);
    expect(summary!.medianTroughDay20).toBeLessThanOrEqual(10);
    expect(summary!.discipline.tone).toBe('wait_discount');
    expect(summary!.discipline.recommendedWaitDays).toBeGreaterThanOrEqual(4);
  });

  it('falls back cleanly to bar.div events even when explicit dividends array is empty', () => {
    const { bars } = buildSyntheticDividendBars('fill');
    const summary = analyzeExDividendHistory('600036', '招商银行', bars, []);

    expect(summary).not.toBeNull();
    expect(summary!.totalEvents).toBe(2);
    expect(summary!.fillRate60Pct).toBe(100);
  });

  it('ignores noisy bar.div artifacts when official dividends exist and excludes bonus-share split days', () => {
    const { bars, dividends } = buildSyntheticDividendBars('discount');
    // Inject fake pre-split bar.div noise on unrelated days
    bars[10].div = 0.5;
    bars[11].div = 0.5;
    // Simulate a 2-for-1 stock split on the first ex-date (rawOpen halved!)
    bars[40].rawOpen = Number((bars[39].rawClose * 0.48).toFixed(2));

    const summary = analyzeExDividendHistory('601318', '中国平安', bars, dividends);
    expect(summary).not.toBeNull();
    // Only the 2nd pure cash dividend (index 140) should remain
    expect(summary!.totalEvents).toBe(1);
    expect(summary!.events[0].exDate).toBe(bars[140].time);
  });
});
