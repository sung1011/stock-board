export type SectorCategory = 'shenwan' | 'theme';

export type SectorSortKey = 'changePct' | 'changePctAsc' | 'change5d' | 'speed' | 'amountYi';

export type SectorBenchmarkId = 'sh000001' | 'sh000300' | 'sh000922' | 'none';

export interface SectorDefinition {
  symbol: string; // e.g. 'pt01801790' or 'sh512480' or 'sh000922'
  name: string;
  category: SectorCategory;
  tag?: string;
  /** Representative A-share 6-digit codes belonging to this sector for holding auto-matching */
  stockCodes?: string[];
}

export interface SectorQuote {
  symbol: string;
  name: string;
  category: SectorCategory;
  tag?: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  changePct: number; // percentage, e.g. 2.84
  amountYi: number; // 亿元
  turnoverRate: number; // percentage
  volRatio: number;
  change5d: number | null; // percentage (available natively for pt* sector indices, or derived from 5D intraday)
  change20d: number | null;
  changeYtd: number | null;
  speed: number | null; // percentage per recent window (pt* native)
  timestamp: string;
  tradeDate: string;
}

export interface SectorIntradayPoint {
  time: number; // UTCTimestamp in seconds (CST wall-clock)
  date: string; // YYYY-MM-DD
  hhmm: string; // HH:MM
  price: number;
  pct: number; // relative to basePrevClose, percentage e.g. +2.84
  volume: number; // lots delta
}

export interface SectorIntradaySeries {
  symbol: string;
  date: string;
  prevClose1d: number;
  prevClose5d: number;
  points1d: SectorIntradayPoint[];
  points5d: SectorIntradayPoint[];
  derivedChange5d: number | null;
  fetchedAt: number;
}
