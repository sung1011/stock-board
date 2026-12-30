export type MarketPrefix = 'sh' | 'sz' | 'bj';

export type Timeframe = 'intraday' | 'intraday5d' | 'daily' | 'weekly' | 'monthly';
export type PriceMode = 'qfq' | 'raw';

export interface StrategyParams {
  steps: [number, number, number, number];
  mults: [number, number, number, number];
  tpShallow: number;
  tpDeep: number;
  bearMult: number;
  dyGateDeep: number;
  dyR4Buy: number;
  dyR4Sell: number;
  dyR3Cut: number;
}

export type CustomBuyLevels = [number | null, number | null, number | null, number | null];

export interface StockPosition {
  code: string;
  market: MarketPrefix;
  name: string;
  baseShares: number;
  unitShares: number;
  tShares: number;
  tAvgCost: number;
  tier: 0 | 1 | 2 | 3 | 4;
  lockedHigh: number | null;
  expectedAnnualDiv: number | null;
  /** Number of cash dividends per year (e.g. 2 for Ping An / CMB); null = 365D rolling auto */
  divsPerYear?: number | null;
  /** Original average cost per share for core base position (RMB); null = use live price as baseline */
  baseCostPrice?: number | null;
  /** Cumulative historical cash dividends received before journal tracking (RMB) */
  priorDivReceived?: number | null;
  /** Cumulative historical realized T swing P&L before journal tracking (RMB) */
  priorTPnl?: number | null;
  /** Optional per-tier custom buy prices for L1..L4 (null = use strategy formula) */
  customBuyLevels?: CustomBuyLevels;
}

export interface PortfolioConfig {
  sharedCash: number;
  cashFloor: number;
  stocks: StockPosition[];
  params: StrategyParams;
}

export interface RawKlineBar {
  time: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number; // 手 (lots = 100 shares)
}

export interface DailyBar extends RawKlineBar {
  rawOpen: number;
  rawHigh: number;
  rawLow: number;
  rawClose: number;
  div: number; // cash dividend per share on this ex-date
}

export interface DividendRecord {
  exDate: string; // YYYY-MM-DD
  recordDate?: string; // 股权登记日 YYYY-MM-DD
  cashPerShare: number; // RMB per 1 share
  planText?: string;
}

export interface ValuationPoint {
  date: string; // YYYY-MM-DD
  pb: number | null;
  peTtm: number | null;
  closePrice: number | null;
}

export interface BondYieldPoint {
  date: string; // YYYY-MM-DD
  yield10y: number; // percentage, e.g. 1.5497
}

export type SubChartTab = 'dy' | 'pb' | 'spread' | 'val_temp' | 'pe' | 'macd';

export interface LiveQuote {
  code: string;
  market: MarketPrefix;
  symbol: string; // e.g. sh601318
  name: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  volume: number; // lots (手)
  amountWan: number; // 万元
  change: number;
  changePct: number;
  turnoverRate: number;
  peTtm: number;
  pb: number;
  dyTtm: number | null; // percentage, e.g. 4.97
  totalCapYi: number;
  floatCapYi: number;
  limitUp: number;
  limitDown: number;
  volRatio: number;
  high52w: number;
  low52w: number;
  timestamp: string; // YYYY-MM-DD HH:mm:ss
  tradeDate: string; // YYYY-MM-DD
}

export interface StockMarketBundle {
  code: string;
  market: MarketPrefix;
  symbol: string;
  name: string;
  quote: LiveQuote;
  dailyBars: DailyBar[];
  weeklyBars: RawKlineBar[];
  monthlyBars: RawKlineBar[];
  dividends: DividendRecord[];
  valuations: ValuationPoint[];
  bondYields: BondYieldPoint[];
  fetchedAt: number;
}

export interface SearchCandidate {
  code: string;
  market: MarketPrefix;
  name: string;
  category: string;
}

export interface EnrichedBar extends DailyBar {
  ma20: number | null;
  ma60: number | null;
  ma120: number | null;
  ma60Slope: number | null;
  isBearMa60: boolean;
  divTtm: number;
  dy: number; // decimal, e.g. 0.0497
  volMa5: number | null;
  volMa20: number | null;
  pb: number | null;
  peTtm: number | null;
  bondYield10y: number | null; // percentage, e.g. 1.55
  dividendSpread: number | null; // percentage points: dy*100 - bondYield10y
  pbPct: number | null; // 0..1 historical percentile
  dyPct: number | null; // 0..1 historical percentile
  valTemp: number | null; // 0..100 composite valuation temperature (lower = cheaper)
  macdDif: number | null;
  macdDea: number | null;
  macdHist: number | null;
}

export interface WeeklyEnrichedBar extends RawKlineBar {
  ma5: number | null;
  ma20: number | null;
  ma60: number | null;
  dy: number | null;
  volMa5: number | null;
  pb: number | null;
  peTtm: number | null;
  bondYield10y: number | null;
  dividendSpread: number | null;
  pbPct: number | null;
  dyPct: number | null;
  valTemp: number | null;
  macdDif: number | null;
  macdDea: number | null;
  macdHist: number | null;
}

export type SignalKind = 'B_S7' | 'S_S7' | 'B_R4' | 'S_R4';

export interface SignalMarker {
  time: string;
  kind: SignalKind;
  shortLabel: string;
  title: string;
  tier?: number;
  rawPrice: number;
  qfqPrice: number;
  detail: string;
}

export type R4Zone = 'golden_pit' | 'neutral' | 'overheated';
export type R3Zone = 'bull' | 'neutral' | 'bear_cheap' | 'bear_expensive';

export type AlertSeverity = 'trigger_buy' | 'trigger_sell' | 'near_buy' | 'near_sell' | 'r4_buy' | 'r4_sell' | 'bear_breaker' | 'normal';

export interface NextBuyOrder {
  tier: number; // 1..4
  price: number;
  shares: number;
  amount: number;
  cashTierLabel: string;
  distancePct: number; // (currentPrice - price) / currentPrice; <= 0 means triggered
  triggered: boolean;
}

export interface NextSellOrder {
  tpRate: number;
  price: number;
  sellShares: number;
  keepShares: number;
  modeLabel: string;
  distancePct: number; // (price - currentPrice) / currentPrice; <= 0 means triggered
  triggered: boolean;
}

export interface R4ActionGuidance {
  action: 'buy_base' | 'sell_base' | 'hold';
  targetWeight: number | null;
  targetValue: number | null;
  diffValue: number;
  suggestedShares: number;
  withinBuffer: boolean;
}

export interface DividendNotice {
  type: 'pre_record' | 'ex_day' | 'post_ex';
  exDate: string;
  cashPerShare: number;
  message: string;
}

export interface PortfolioReserveDetail {
  code: string;
  name: string;
  tier: number;
  labels: string; // e.g. "L2+L3+L4"
  amount: number; // RMB reserved
}

export interface PortfolioReserveSummary {
  totalReservedCash: number;
  availableR4Cash: number;
  details: PortfolioReserveDetail[];
}

export interface LiveOrderPlan {
  lastDate: string;
  lastPrice: number;
  divTtm: number;
  usingExpectedDiv: boolean;
  divsPerYearUsed: number | null;
  dy: number; // decimal
  ma20Display: number | null;
  ma60Display: number | null;
  ma120Display: number | null;
  isBearMa60: boolean;
  stepMult: number;
  maxTier: 2 | 4;
  anchorHigh: number;
  high60d: number;
  levels: [number, number, number, number];
  /** Strategy formula L1..L4 prices before any per-tier custom buy price overrides */
  autoLevels: [number, number, number, number];
  /** Flags indicating which tiers (L1..L4) are currently using a custom buy price */
  customLevelFlags: [boolean, boolean, boolean, boolean];
  nextBuy: NextBuyOrder | null;
  nextSell: NextSellOrder | null;
  /** Preview take-profit price if empty T-position buys L1 (B-L1 × (1 + tpShallow)) */
  previewSellPrice: number | null;
  previewSellTpRate: number;
  /** Macro R4 overheated base-trim price (cleanAnnualDiv / dyR4Sell) */
  r4SellPrice: number | null;
  /** Macro R4 golden-pit base-add price (cleanAnnualDiv / dyR4Buy) */
  r4BuyPrice: number | null;
  baseMarketValue: number;
  tMarketValue: number;
  baseWeightPct: number; // 0..1 of total portfolio equity
  reservedRescueCash: number;
  reservedRescueLabels: string;
  portfolioReservedCash: number;
  availableR4Cash: number;
  r4BlockedByReserve: boolean;
  r4Zone: R4Zone;
  r4Summary: string;
  r4TargetWeight: number | null;
  r4Action: R4ActionGuidance;
  r3Zone: R3Zone;
  r3Summary: string;
  dividendNotice: DividendNotice | null;
  keepAllowed: boolean;
  alertSeverity: AlertSeverity;
  alertLabel: string;
}

export interface SimulationStats {
  shallowTCount: number;
  deepTCount: number;
  r4RebalanceCount: number;
  totalSignals: number;
  lastSignal: SignalMarker | null;
}

export interface StockAnalysis {
  position: StockPosition;
  quote: LiveQuote;
  dailyBars: EnrichedBar[];
  weeklyBars: WeeklyEnrichedBar[];
  monthlyBars: WeeklyEnrichedBar[];
  dailyMarkers: SignalMarker[];
  weeklyMarkers: SignalMarker[];
  monthlyMarkers: SignalMarker[];
  orderPlan: LiveOrderPlan;
  stats: SimulationStats;
  dividends: DividendRecord[];
  fetchedAt: number;
}

export interface IntradayPoint {
  time: number; // Wall-clock CST shifted UTCTimestamp in seconds
  date: string; // YYYY-MM-DD
  hhmm: string; // HH:mm
  price: number;
  avgPrice: number; // VWAP (分时均价)
  volume: number; // per-minute volume in lots (手)
  cumVolume: number; // cumulative daily volume in lots
  prevClose: number; // that trading day's prev close
}

export interface IntradayBundle {
  code: string;
  symbol: string;
  date: string; // latest trading date YYYY-MM-DD
  prevClose: number;
  points1d: IntradayPoint[];
  points5d: IntradayPoint[];
  fetchedAt: number;
}

export interface IntradayCrossing {
  time: number;
  date: string;
  hhmm: string;
  kind: 'BUY_CROSS' | 'SELL_CROSS';
  label: string;
  price: number;
  targetPrice: number;
  tier?: number;
  detail: string;
}

export interface AlertSettings {
  enabled: boolean;
  soundEnabled: boolean;
  browserNotifyEnabled: boolean;
  tailConfirmReminder: boolean;
}

export interface AlertRecord {
  id: string; // deduplication key: date:code:kind:tier:targetPrice
  timestamp: string; // HH:mm:ss
  date: string; // YYYY-MM-DD
  code: string;
  name: string;
  kind: 'BUY_CROSS' | 'SELL_CROSS' | 'TAIL_CONFIRM';
  label: string;
  price: number;
  targetPrice: number;
  tier?: number;
  message: string;
  read: boolean;
}

export type TradeJournalKind = 'BUY_S7' | 'SELL_S7' | 'EX_DIV_ADJUST';

export interface TradeJournalEntry {
  id: string;
  timestamp: string; // YYYY-MM-DD HH:mm:ss
  date: string; // YYYY-MM-DD
  code: string;
  name: string;
  kind: TradeJournalKind;
  tier?: number;
  price: number; // execution price or per-share dividend deducted
  shares: number; // shares bought/sold, or eligible shares for dividend
  keepShares: number; // shares transferred to baseShares on 卖三留一
  fee: number; // commission + stamp duty (RMB)
  realizedPnl: number | null; // net realized P&L on sells, or cash dividend credited on ex-div
  note: string;
  beforeSnapshot: {
    sharedCash: number;
    position: StockPosition;
  };
}

export interface TradeJournalSummary {
  totalEntries: number;
  buyCount: number;
  sellCount: number;
  exDivCount: number;
  realizedTPnl: number;
  totalFees: number;
  totalDivCredited: number;
  keptBaseShares: number;
}
