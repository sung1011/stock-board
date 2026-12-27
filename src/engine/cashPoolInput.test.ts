import { describe, expect, it } from 'vitest';
import {
  computeFromBrokerCash,
  computeFromBrokerTotal,
  computeHoldingValuations,
  decomposeSharedCashToBrokerCash,
  deriveBrokerTotalFromSharedCash,
  suggestCashFloor,
} from './cashPoolInput';

describe('cashPoolInput broker-app calculators', () => {
  const sampleHoldings = [
    { code: '601318', name: '中国平安', baseShares: 2800, tShares: 0, price: 54.0 },
    { code: '600036', name: '招商银行', baseShares: 3500, tShares: 600, price: 40.0 },
  ];

  it('computes holding valuations including both baseShares and tShares', () => {
    const res = computeHoldingValuations(sampleHoldings);
    expect(res.hasMissingQuote).toBe(false);
    // 2800*54 = 151200; (3500+600)*40 = 164000 -> total 315200
    expect(res.items[0].marketValue).toBe(151200);
    expect(res.items[1].totalShares).toBe(4100);
    expect(res.items[1].marketValue).toBe(164000);
    expect(res.boardStockValue).toBe(315200);
  });

  it('round-trips sharedCash through brokerTotalAssets with exact fen precision', () => {
    const holdingsWithCents = [
      { code: '601318', name: '中国平安', baseShares: 1300, tShares: 0, price: 54.37 },
      { code: '600036', name: '招商银行', baseShares: 2100, tShares: 0, price: 38.91 },
    ];
    const { boardStockValue } = computeHoldingValuations(holdingsWithCents);
    const originalCash = 185432.65;
    const brokerTotal = deriveBrokerTotalFromSharedCash(originalCash, boardStockValue, 25000, 30000);
    const forward = computeFromBrokerTotal(brokerTotal, holdingsWithCents, 25000, 30000);
    expect(forward.deficit).toBe(0);
    expect(forward.derivedCash).toBeCloseTo(originalCash, 2);
    expect(forward.totalPortfolioEquity).toBeCloseTo(originalCash + boardStockValue, 2);
  });

  it('clamps derivedCash to 0 and reports exact deficit when brokerTotal is below holdings value', () => {
    const res = computeFromBrokerTotal(250000, sampleHoldings, 0, 0);
    expect(res.boardStockValue).toBe(315200);
    expect(res.rawDerivedCash).toBe(-65200);
    expect(res.derivedCash).toBe(0);
    expect(res.deficit).toBe(65200);
  });

  it('preserves fallbackSharedCash safely when live stock quotes are still missing', () => {
    const unloaded = [
      { code: '601318', name: '中国平安', baseShares: 2800, tShares: 0, price: 0 },
      { code: '600036', name: '招商银行', baseShares: 3500, tShares: 0, price: 0 },
    ];
    const res = computeFromBrokerTotal(600000, unloaded, 0, 0, 407300);
    expect(res.hasMissingQuote).toBe(true);
    expect(res.derivedCash).toBe(407300);
    expect(res.deficit).toBe(0);
  });

  it('does not flag missing quote when shares are 0 even if price is 0', () => {
    const zeroHoldings = [
      { code: '601318', name: '中国平安', baseShares: 0, tShares: 0, price: 0 },
    ];
    const res = computeFromBrokerTotal(150000, zeroHoldings, 0, 0, 407300);
    expect(res.hasMissingQuote).toBe(false);
    expect(res.derivedCash).toBe(150000);
  });

  it('decomposes sharedCash across Tier 1/2/3 buckets keeping exact total and Tier 1 sensitivity', () => {
    // Routine L1 trade reduces sharedCash from 400k -> 375k while MMF (150k) and off-exchange (50k) stay sticky
    const d1 = decomposeSharedCashToBrokerCash(375000, 150000, 50000);
    expect(d1).toEqual({ availableCash: 175000, mmfCash: 150000, offExchangeCash: 50000 });

    // Deep bear drawdown drops sharedCash to 120k -> Tier 1 becomes 0, Tier 2 trims to 70k, Tier 3 keeps 50k
    const d2 = decomposeSharedCashToBrokerCash(120000, 150000, 50000);
    expect(d2).toEqual({ availableCash: 0, mmfCash: 70000, offExchangeCash: 50000 });

    // Extreme drawdown drops sharedCash to 30k -> Tier 1/2 are 0, Tier 3 trims to 30k
    const d3 = decomposeSharedCashToBrokerCash(30000, 150000, 50000);
    expect(d3).toEqual({ availableCash: 0, mmfCash: 0, offExchangeCash: 30000 });
  });

  it('sums broker available cash, MMF/repo, and off-exchange standby cash cleanly', () => {
    const res = computeFromBrokerCash(125000.5, 80000, 50000, 315200);
    expect(res.derivedCash).toBe(255000.5);
    expect(res.totalPortfolioEquity).toBe(570200.5);
  });

  it('suggests sensible rounded ~50% cash floor redlines across small and large cash pools', () => {
    expect(suggestCashFloor(0)).toBeNull();
    expect(suggestCashFloor(500)).toBeNull();
    expect(suggestCashFloor(3000)).toBe(1500);
    expect(suggestCashFloor(30000)).toBe(15000);
    expect(suggestCashFloor(103000)).toBe(50000);
    expect(suggestCashFloor(407300)).toBe(200000);
  });
});
