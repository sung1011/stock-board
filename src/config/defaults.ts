import type { PortfolioConfig, StrategyParams } from '../types/stock';

export const DEFAULT_STRATEGY_PARAMS: StrategyParams = {
  steps: [0.04, 0.065, 0.095, 0.13],
  mults: [1, 1, 2, 3],
  tpShallow: 0.04,
  tpDeep: 0.05,
  bearMult: 1.5,
  dyGateDeep: 0.04,
  dyR4Buy: 0.05,
  dyR4Sell: 0.032,
  dyR3Cut: 0.042,
};

export const DEFAULT_PORTFOLIO: PortfolioConfig = {
  sharedCash: 407300,
  cashFloor: 200000,
  params: { ...DEFAULT_STRATEGY_PARAMS },
  stocks: [
    {
      code: '601318',
      market: 'sh',
      name: '中国平安',
      baseShares: 2800,
      unitShares: 500,
      tShares: 0,
      tAvgCost: 0,
      tier: 0,
      lockedHigh: null,
      expectedAnnualDiv: null,
      divsPerYear: 2,
    },
    {
      code: '600036',
      market: 'sh',
      name: '招商银行',
      baseShares: 3500,
      unitShares: 600,
      tShares: 0,
      tAvgCost: 0,
      tier: 0,
      lockedHigh: null,
      expectedAnnualDiv: null,
      divsPerYear: 2,
    },
  ],
};

export const STORAGE_KEY = 's7_ratchet_portfolio_v1';
export const LEGACY_STORAGE_KEYS = [
  's6_ratchet_portfolio_v1',
  's5_pro_r4_portfolio_v1',
] as const;
export const MAX_HOLDINGS = 8;
export const MIN_HOLDINGS = 1;

/**
 * Temporarily lock holdings to Ping An (601318) & CMB (600036).
 * Adding/changing stocks is gated as paid content while this flag is true.
 */
export const LOCK_CORE_HOLDINGS = true;
export const LOCKED_HOLDING_CODES = ['601318', '600036'] as const;

export function enforceCoreHoldings(stocks: PortfolioConfig['stocks']): PortfolioConfig['stocks'] {
  if (!LOCK_CORE_HOLDINGS) return stocks;
  const byCode = new Map(stocks.map((s) => [s.code, s]));
  return DEFAULT_PORTFOLIO.stocks.map((def) => {
    const saved = byCode.get(def.code);
    if (!saved) return structuredClone(def);
    return {
      ...saved,
      code: def.code,
      market: def.market,
      name: def.name,
    };
  });
}
