import { describe, expect, it } from 'vitest';
import { DEFAULT_PORTFOLIO } from '../config/defaults';
import {
  applyExDivAdjustToConfig,
  applyQuickBuyToConfig,
  applyQuickSellToConfig,
  estimateAShareTradeFee,
  summarizeTradeJournal,
  undoLatestJournalEntry,
} from './tradeJournal';

describe('Real Trade Journal, Ex-Dividend Adjustment & Undo Engine', () => {
  it('estimates standard A-share buy/sell commission and stamp duty accurately', () => {
    // Buy 27,155 RMB -> 0.015% = 4.07 -> clamped to 5.00 min commission
    expect(estimateAShareTradeFee('BUY_S7', 27155)).toBe(5);
    // Buy 100,000 RMB -> 15.00
    expect(estimateAShareTradeFee('BUY_S7', 100000)).toBe(15);
    // Sell 100,000 RMB -> 15.00 comm + 50.00 stamp = 65.00
    expect(estimateAShareTradeFee('SELL_S7', 100000)).toBe(65);
  });

  it('records buy + sell (including 卖三留一), computes net P&L, and cleanly undoes latest entry', () => {
    const baseCfg = structuredClone(DEFAULT_PORTFOLIO);
    const buyFee = estimateAShareTradeFee('BUY_S7', 54.31 * 500);
    const buyRes = applyQuickBuyToConfig(baseCfg, {
      code: '601318',
      name: '中国平安',
      tier: 1,
      price: 54.31,
      shares: 500,
      fee: buyFee,
      anchorHigh: 56.57,
      timestamp: '2026-12-27 09:35:00',
    });
    expect(buyRes).not.toBeNull();
    const afterBuy = buyRes!.nextConfig;
    const paAfterBuy = afterBuy.stocks[0];
    expect(paAfterBuy.tShares).toBe(500);
    expect(paAfterBuy.tier).toBe(1);
    expect(paAfterBuy.lockedHigh).toBe(56.57);
    expect(paAfterBuy.customBuyLevels).toEqual([54.31, null, null, null]);
    expect(paAfterBuy.tAvgCost).toBeCloseTo((54.31 * 500 + buyFee) / 500, 2);
    expect(afterBuy.sharedCash).toBeCloseTo(baseCfg.sharedCash - (54.31 * 500 + buyFee), 2);

    // Sell with 100 shares kept (simulating keep-1 behavior)
    const sellFee = estimateAShareTradeFee('SELL_S7', 56.5 * 400);
    const sellRes = applyQuickSellToConfig(afterBuy, {
      code: '601318',
      name: '中国平安',
      price: 56.5,
      sellShares: 400,
      keepShares: 100,
      fee: sellFee,
      modeLabel: '卖三留一',
      timestamp: '2026-12-28 10:12:00',
    });
    expect(sellRes).not.toBeNull();
    const afterSell = sellRes!.nextConfig;
    const paAfterSell = afterSell.stocks[0];
    expect(paAfterSell.tShares).toBe(0);
    expect(paAfterSell.tier).toBe(0);
    expect(paAfterSell.customBuyLevels).toBeUndefined();
    expect(paAfterSell.baseShares).toBe(2900); // 2800 + 100 kept
    expect(sellRes!.entry.realizedPnl).toBeGreaterThan(1000);

    const journal = [sellRes!.entry, buyRes!.entry];
    const summary = summarizeTradeJournal(journal);
    expect(summary.buyCount).toBe(1);
    expect(summary.sellCount).toBe(1);
    expect(summary.keptBaseShares).toBe(100);
    expect(summary.realizedTPnl).toBeCloseTo(sellRes!.entry.realizedPnl!, 2);

    // Undo latest (sell) -> restores exact post-buy state
    const undoSell = undoLatestJournalEntry(afterSell, journal, sellRes!.entry.id);
    expect(undoSell).not.toBeNull();
    expect(undoSell!.nextConfig.sharedCash).toBeCloseTo(afterBuy.sharedCash, 2);
    expect(undoSell!.nextConfig.stocks[0].tShares).toBe(500);
    expect(undoSell!.nextConfig.stocks[0].customBuyLevels).toEqual([54.31, null, null, null]);
    expect(undoSell!.nextConfig.stocks[0].baseShares).toBe(2800);
    expect(undoSell!.nextJournal).toHaveLength(1);

    // Attempting to undo non-latest fails safely
    expect(undoLatestJournalEntry(afterSell, journal, buyRes!.entry.id)).toBeNull();
  });

  it('applies Rule #4 ex-dividend deduction equally to lockedHigh and tAvgCost, credits cash, and supports undo', () => {
    const cfg = structuredClone(DEFAULT_PORTFOLIO);
    cfg.stocks[0].tShares = 500;
    cfg.stocks[0].tAvgCost = 54.31;
    cfg.stocks[0].tier = 1;
    cfg.stocks[0].lockedHigh = null; // unlocked -> should anchor from anchorHigh (56.57) - 1.75

    const res = applyExDivAdjustToConfig(cfg, {
      code: '601318',
      name: '中国平安',
      exDate: '2026-06-15',
      cashPerShare: 1.75,
      anchorHigh: 56.57,
      creditDividendCash: true,
      dividendCashAmount: 3300 * 1.75,
      timestamp: '2026-06-15 09:00:00',
    });
    expect(res).not.toBeNull();
    expect(res!.nextConfig.stocks[0].lockedHigh).toBeCloseTo(54.82, 2);
    expect(res!.nextConfig.stocks[0].tAvgCost).toBeCloseTo(52.56, 2);
    expect(res!.nextConfig.sharedCash).toBeCloseTo(cfg.sharedCash + 5775, 2);

    const undone = undoLatestJournalEntry(res!.nextConfig, [res!.entry], res!.entry.id);
    expect(undone).not.toBeNull();
    expect(undone!.nextConfig.stocks[0].lockedHigh).toBeNull();
    expect(undone!.nextConfig.stocks[0].tAvgCost).toBe(54.31);
    expect(undone!.nextConfig.sharedCash).toBe(cfg.sharedCash);
  });
});
