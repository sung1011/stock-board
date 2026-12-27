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

export const STORAGE_KEY = 's5_pro_r4_portfolio_v1';
export const MAX_HOLDINGS = 8;
export const MIN_HOLDINGS = 1;
