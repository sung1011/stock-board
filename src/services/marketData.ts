import type {
  BondYieldPoint,
  DailyBar,
  DividendRecord,
  IntradayBundle,
  IntradayPoint,
  LiveQuote,
  MarketPrefix,
  RawKlineBar,
  SearchCandidate,
  StockMarketBundle,
  StockPosition,
  ValuationPoint,
} from '../types/stock';
import {
  clearPersistentMarketCache,
  loadCachedBondYields,
  loadCachedExtendedDaily,
  saveCachedBondYields,
  saveCachedExtendedDaily,
  saveCachedStockBundle,
} from './marketCache';

export function inferMarket(code: string): MarketPrefix {
  const clean = code.trim();
  if (clean.startsWith('6') || clean.startsWith('5') || clean.startsWith('900')) {
    return 'sh';
  }
  if (clean.startsWith('4') || clean.startsWith('8') || clean.startsWith('92')) {
    return 'bj';
  }
  return 'sz';
}

export function formatSymbol(code: string, market?: MarketPrefix): string {
  const clean = code.trim();
  return `${market ?? inferMarket(clean)}${clean}`;
}

function toNum(v: string | number | undefined, fallback = 0): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (!v) return fallback;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

function formatTencentTimestamp(raw: string): { timestamp: string; tradeDate: string } {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length >= 14) {
    const y = digits.slice(0, 4);
    const m = digits.slice(4, 6);
    const d = digits.slice(6, 8);
    const hh = digits.slice(8, 10);
    const mm = digits.slice(10, 12);
    const ss = digits.slice(12, 14);
    return {
      tradeDate: `${y}-${m}-${d}`,
      timestamp: `${y}-${m}-${d} ${hh}:${mm}:${ss}`,
    };
  }
  const now = new Date();
  const iso = now.toISOString().slice(0, 10);
  return { tradeDate: iso, timestamp: `${iso} --:--:--` };
}

export function parseTencentQuotePayload(text: string): Record<string, LiveQuote> {
  const result: Record<string, LiveQuote> = {};
  const lines = text.split(/\r?\n/).filter((l) => l.includes('="'));
  for (const line of lines) {
    const match = line.match(/v_([a-z]{2}\d{6})="([^"]*)"/i);
    if (!match) continue;
    const symbol = match[1].toLowerCase();
    const parts = match[2].split('~');
    if (parts.length < 47) continue;

    const market = symbol.slice(0, 2) as MarketPrefix;
    const code = parts[2] || symbol.slice(2);
    const { timestamp, tradeDate } = formatTencentTimestamp(parts[30] || '');
    const rawDy = parts[64] ? toNum(parts[64], Number.NaN) : Number.NaN;

    result[symbol] = {
      code,
      market,
      symbol,
      name: parts[1] || code,
      price: toNum(parts[3]),
      prevClose: toNum(parts[4]),
      open: toNum(parts[5]),
      volume: toNum(parts[6] || parts[36]),
      change: toNum(parts[31]),
      changePct: toNum(parts[32]),
      high: toNum(parts[33]),
      low: toNum(parts[34]),
      amountWan: toNum(parts[37]),
      turnoverRate: toNum(parts[38]),
      peTtm: toNum(parts[39]),
      floatCapYi: toNum(parts[44]),
      totalCapYi: toNum(parts[45]),
      pb: toNum(parts[46]),
      limitUp: toNum(parts[47]),
      limitDown: toNum(parts[48]),
      volRatio: toNum(parts[49]),
      dyTtm: Number.isFinite(rawDy) && rawDy >= 0 ? rawDy : null,
      high52w: toNum(parts[67]),
      low52w: toNum(parts[68]),
      timestamp,
      tradeDate,
    };
  }
  return result;
}

export async function fetchLiveQuotes(
  targets: Array<Pick<StockPosition, 'code' | 'market'>>,
): Promise<Record<string, LiveQuote>> {
  if (targets.length === 0) return {};
  const symbols = targets.map((t) => formatSymbol(t.code, t.market)).join(',');
  const url = `https://qt.gtimg.cn/q=${symbols}&_=${Date.now()}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`行情接口返回异常 (${res.status})`);
  }
  const buf = await res.arrayBuffer();
  let text = '';
  try {
    text = new TextDecoder('gbk').decode(buf);
  } catch {
    text = new TextDecoder('utf-8').decode(buf);
  }
  return parseTencentQuotePayload(text);
}

interface TencentKlineResponse {
  code: number;
  data?: Record<
    string,
    {
      day?: string[][];
      qfqday?: string[][];
      week?: string[][];
      qfqweek?: string[][];
      month?: string[][];
      qfqmonth?: string[][];
      qt?: Record<string, string[]>;
    }
  >;
}

/**
 * For multi-decade forward-adjusted (qfq) series on high-dividend blue chips, additive
 * dividend subtraction can push very old pre-2015 bars <= 0. Keep the contiguous positive
 * trailing history so the chart never has multi-year gaps or negative prices.
 */
export function trimNegativeQfqPrefix(rows?: string[][]): string[][] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  let lastNonPositive = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.length < 5) continue;
    const o = toNum(r[1]);
    const c = toNum(r[2]);
    const h = toNum(r[3]);
    const l = toNum(r[4]);
    if (Math.min(o, c, h, l) <= 0) {
      lastNonPositive = i;
    }
  }
  return lastNonPositive >= 0 ? rows.slice(lastNonPositive + 1) : rows;
}

function parseKlineArray(rows?: string[][]): RawKlineBar[] {
  if (!Array.isArray(rows)) return [];
  const bars: RawKlineBar[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 6) continue;
    const time = String(r[0]).slice(0, 10);
    const open = toNum(r[1]);
    const close = toNum(r[2]);
    const high = toNum(r[3]);
    const low = toNum(r[4]);
    const volume = toNum(r[5]);
    if (!time || close <= 0) continue;
    bars.push({ time, open, high, low, close, volume });
  }
  return bars;
}

const IFZQ_BASES = [
  'https://proxy.finance.qq.com/ifzqgtimg',
  'https://web.ifzq.gtimg.cn',
] as const;

export async function fetchIfzqJson<T>(paths: string[]): Promise<T> {
  let lastError: Error | null = null;
  for (const base of IFZQ_BASES) {
    for (const path of paths) {
      try {
        const res = await fetch(`${base}${path}`);
        if (!res.ok) {
          lastError = new Error(`行情接口返回异常 (${res.status})`);
          continue;
        }
        return (await res.json()) as T;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('行情网络请求失败');
      }
    }
  }
  throw lastError ?? new Error('行情接口请求失败');
}

async function fetchTencentKline(
  symbol: string,
  period: 'day' | 'week' | 'month',
  count: number,
  adjust: '' | 'qfq',
  startDate = '',
  endDate = '',
): Promise<RawKlineBar[]> {
  const param = `${symbol},${period},${startDate},${endDate},${count},${adjust}`;
  const json = await fetchIfzqJson<TencentKlineResponse>([
    `/appstock/app/newfqkline/get?param=${param}`,
    `/appstock/app/fqkline/get?param=${param}`,
  ]);
  const stockNode = json.data?.[symbol];
  if (!stockNode) return [];
  const key = `${adjust}${period}` as keyof typeof stockNode;
  const rows = (stockNode[key] ?? stockNode[period]) as string[][] | undefined;
  const cleaned = adjust === 'qfq' ? trimNegativeQfqPrefix(rows) : rows;
  return parseKlineArray(cleaned);
}

const dividendCache = new Map<string, DividendRecord[]>();
const valuationCache = new Map<string, ValuationPoint[]>();
let bondYieldPromise: Promise<BondYieldPoint[]> | null = null;

function requestEastmoneyJsonp<T>(paramsObj: Record<string, string>, timeoutMs = 8000): Promise<T | null> {
  if (typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const cbName = `__emCb_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (script.parentNode) script.parentNode.removeChild(script);
      delete (window as unknown as Record<string, unknown>)[cbName];
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, timeoutMs);

    (window as unknown as Record<string, unknown>)[cbName] = (payload: T) => {
      cleanup();
      resolve(payload);
    };

    const params = new URLSearchParams({ ...paramsObj, callback: cbName });
    script.src = `https://datacenter-web.eastmoney.com/api/data/v1/get?${params.toString()}`;
    script.async = true;
    script.onerror = () => {
      cleanup();
      resolve(null);
    };
    document.head.appendChild(script);
  });
}

export async function fetchDividendsJsonp(code: string): Promise<DividendRecord[]> {
  const clean = code.trim();
  const cached = dividendCache.get(clean);
  if (cached) return cached;

  const payload = await requestEastmoneyJsonp<{
    result?: {
      data?: Array<{
        EX_DIVIDEND_DATE?: string;
        EQUITY_RECORD_DATE?: string;
        PRETAX_BONUS_RMB?: number;
        IMPL_PLAN_PROFILE?: string;
      }>;
    };
  }>({
    reportName: 'RPT_SHAREBONUS_DET',
    columns: 'SECURITY_CODE,EX_DIVIDEND_DATE,EQUITY_RECORD_DATE,PRETAX_BONUS_RMB,IMPL_PLAN_PROFILE',
    filter: `(SECURITY_CODE="${clean}")`,
    pageSize: '30',
    sortColumns: 'EX_DIVIDEND_DATE',
    sortTypes: '-1',
  });

  const rows = payload?.result?.data ?? [];
  const records: DividendRecord[] = [];
  for (const r of rows) {
    if (!r.EX_DIVIDEND_DATE || typeof r.PRETAX_BONUS_RMB !== 'number' || r.PRETAX_BONUS_RMB <= 0) {
      continue;
    }
    records.push({
      exDate: r.EX_DIVIDEND_DATE.slice(0, 10),
      recordDate: r.EQUITY_RECORD_DATE ? r.EQUITY_RECORD_DATE.slice(0, 10) : undefined,
      cashPerShare: Number((r.PRETAX_BONUS_RMB / 10).toFixed(4)),
      planText: r.IMPL_PLAN_PROFILE,
    });
  }
  dividendCache.set(clean, records);
  return records;
}

export async function fetchValuationHistoryJsonp(code: string): Promise<ValuationPoint[]> {
  const clean = code.trim();
  const cached = valuationCache.get(clean);
  if (cached) return cached;

  const payload = await requestEastmoneyJsonp<{
    result?: {
      data?: Array<{
        TRADE_DATE?: string;
        PB_MRQ?: number;
        PE_TTM?: number;
        CLOSE_PRICE?: number;
      }>;
    };
  }>({
    reportName: 'RPT_VALUEANALYSIS_DET',
    columns: 'TRADE_DATE,PB_MRQ,PE_TTM,CLOSE_PRICE',
    filter: `(SECURITY_CODE="${clean}")`,
    pageSize: '1300',
    sortColumns: 'TRADE_DATE',
    sortTypes: '-1',
  });

  const rows = payload?.result?.data ?? [];
  const points: ValuationPoint[] = [];
  for (const r of rows) {
    if (!r.TRADE_DATE) continue;
    points.push({
      date: r.TRADE_DATE.slice(0, 10),
      pb: typeof r.PB_MRQ === 'number' && Number.isFinite(r.PB_MRQ) && r.PB_MRQ > 0 ? r.PB_MRQ : null,
      peTtm:
        typeof r.PE_TTM === 'number' && Number.isFinite(r.PE_TTM) && r.PE_TTM > 0 && r.PE_TTM < 500
          ? r.PE_TTM
          : null,
      closePrice:
        typeof r.CLOSE_PRICE === 'number' && Number.isFinite(r.CLOSE_PRICE) && r.CLOSE_PRICE > 0
          ? r.CLOSE_PRICE
          : null,
    });
  }
  points.sort((a, b) => a.date.localeCompare(b.date));
  valuationCache.set(clean, points);
  return points;
}

export function fetchChina10yYieldJsonp(): Promise<BondYieldPoint[]> {
  if (bondYieldPromise) return bondYieldPromise;

  bondYieldPromise = (async () => {
    const cached = await loadCachedBondYields();
    if (cached && cached.length > 0) {
      return cached;
    }

    const pages = await Promise.all(
      ['1', '2', '3'].map((pageNumber) =>
        requestEastmoneyJsonp<{
          result?: {
            data?: Array<{
              SOLAR_DATE?: string;
              EMM00166466?: number;
            }>;
          };
        }>({
          reportName: 'RPTA_WEB_TREASURYYIELD',
          columns: 'SOLAR_DATE,EMM00166466',
          pageSize: '500',
          pageNumber,
          sortColumns: 'SOLAR_DATE',
          sortTypes: '-1',
        }),
      ),
    );

    const byDate = new Map<string, number>();
    for (const p of pages) {
      for (const r of p?.result?.data ?? []) {
        if (!r.SOLAR_DATE || typeof r.EMM00166466 !== 'number' || !Number.isFinite(r.EMM00166466)) {
          continue;
        }
        byDate.set(r.SOLAR_DATE.slice(0, 10), r.EMM00166466);
      }
    }

    const result: BondYieldPoint[] = Array.from(byDate.entries())
      .map(([date, yield10y]) => ({ date, yield10y }))
      .sort((a, b) => a.date.localeCompare(b.date));

    if (result.length === 0) {
      bondYieldPromise = null;
    } else {
      void saveCachedBondYields(result);
    }
    return result;
  })();

  return bondYieldPromise;
}

/**
 * Fallback dividend inference if Eastmoney JSONP is unavailable:
 * Requires genuine return divergence between QFQ and RAW bars so multiplicative stock-split
 * regions (e.g. 2-for-1 bonus share issues) never generate false daily dividend entries.
 */
function inferDividendsFromRawAndQfq(rawBars: RawKlineBar[], qfqBars: RawKlineBar[]): DividendRecord[] {
  const qfqMap = new Map(qfqBars.map((b) => [b.time, b]));
  const inferred: DividendRecord[] = [];
  let prevRaw: RawKlineBar | null = null;
  let prevQfq: RawKlineBar | null = null;

  for (const raw of rawBars) {
    const qfq = qfqMap.get(raw.time);
    if (!qfq) continue;

    if (prevRaw && prevQfq && prevRaw.close > 0 && prevQfq.close > 0) {
      const rawRet = raw.close / prevRaw.close - 1;
      const qfqRet = qfq.close / prevQfq.close - 1;
      // On a true cash ex-dividend day (no split): qfqRet exceeds rawRet by ~div/prevRaw (>0.35%)
      // while rawRet stays within normal single-day range (>-22%, excluding 2-for-1 stock splits).
      const retDivergence = qfqRet - rawRet;
      if (retDivergence > 0.0035 && retDivergence < 0.2 && rawRet > -0.22) {
        const prevDiff = prevRaw.close - prevQfq.close;
        const curDiff = raw.close - qfq.close;
        const additiveJump = prevDiff - curDiff;
        const impliedFromRet = prevRaw.close * retDivergence;
        const estDiv =
          additiveJump > 0.03 && additiveJump < prevRaw.close * 0.2
            ? additiveJump
            : impliedFromRet;
        if (estDiv > 0.03 && estDiv < prevRaw.close * 0.2) {
          inferred.push({
            exDate: raw.time,
            cashPerShare: Number(estDiv.toFixed(4)),
            planText: '自动推算除息',
          });
        }
      }
    }

    prevRaw = raw;
    prevQfq = qfq;
  }
  return inferred;
}

export function mergeDailyWithLiveQuote(bars: DailyBar[], quote?: LiveQuote): DailyBar[] {
  if (!quote || quote.price <= 0 || !quote.tradeDate || bars.length === 0) {
    return bars;
  }
  const cloned = bars.slice();
  const last = cloned[cloned.length - 1];
  const open = quote.open > 0 ? quote.open : quote.price;
  const high = Math.max(quote.high > 0 ? quote.high : quote.price, quote.price, open);
  const low = Math.min(quote.low > 0 ? quote.low : quote.price, quote.price, open);
  const liveVol = quote.volume > 0 ? quote.volume : last.volume;

  if (last.time === quote.tradeDate) {
    cloned[cloned.length - 1] = {
      ...last,
      open,
      high,
      low,
      close: quote.price,
      rawOpen: open,
      rawHigh: high,
      rawLow: low,
      rawClose: quote.price,
      volume: liveVol,
    };
  } else if (quote.tradeDate > last.time && quote.open > 0) {
    cloned.push({
      time: quote.tradeDate,
      open,
      high,
      low,
      close: quote.price,
      rawOpen: open,
      rawHigh: high,
      rawLow: low,
      rawClose: quote.price,
      volume: liveVol,
      div: 0,
    });
  }
  return cloned;
}

function getIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function mergeWeeklyWithLiveQuote(weeklyBars: RawKlineBar[], quote?: LiveQuote): RawKlineBar[] {
  if (!quote || quote.price <= 0 || !quote.tradeDate || weeklyBars.length === 0) {
    return weeklyBars;
  }
  const cloned = weeklyBars.slice();
  const last = cloned[cloned.length - 1];
  const open = quote.open > 0 ? quote.open : quote.price;
  const high = Math.max(quote.high > 0 ? quote.high : quote.price, quote.price, open);
  const low = Math.min(quote.low > 0 ? quote.low : quote.price, quote.price, open);

  if (getIsoWeekKey(last.time) === getIsoWeekKey(quote.tradeDate)) {
    cloned[cloned.length - 1] = {
      ...last,
      time: quote.tradeDate >= last.time ? quote.tradeDate : last.time,
      high: Math.max(last.high, high),
      low: Math.min(last.low, low),
      close: quote.price,
      volume: quote.tradeDate > last.time ? last.volume + quote.volume : Math.max(last.volume, quote.volume),
    };
  } else if (quote.tradeDate > last.time && quote.open > 0) {
    cloned.push({
      time: quote.tradeDate,
      open,
      high,
      low,
      close: quote.price,
      volume: quote.volume,
    });
  }
  return cloned;
}

export function mergeMonthlyWithLiveQuote(monthlyBars: RawKlineBar[], quote?: LiveQuote): RawKlineBar[] {
  if (!quote || quote.price <= 0 || !quote.tradeDate || monthlyBars.length === 0) {
    return monthlyBars;
  }
  const cloned = monthlyBars.slice();
  const last = cloned[cloned.length - 1];
  const open = quote.open > 0 ? quote.open : quote.price;
  const high = Math.max(quote.high > 0 ? quote.high : quote.price, quote.price, open);
  const low = Math.min(quote.low > 0 ? quote.low : quote.price, quote.price, open);

  if (last.time.slice(0, 7) === quote.tradeDate.slice(0, 7)) {
    cloned[cloned.length - 1] = {
      ...last,
      time: quote.tradeDate >= last.time ? quote.tradeDate : last.time,
      high: Math.max(last.high, high),
      low: Math.min(last.low, low),
      close: quote.price,
      volume: quote.tradeDate > last.time ? last.volume + quote.volume : Math.max(last.volume, quote.volume),
    };
  } else if (quote.tradeDate > last.time && quote.open > 0) {
    cloned.push({
      time: quote.tradeDate,
      open,
      high,
      low,
      close: quote.price,
      volume: quote.volume,
    });
  }
  return cloned;
}

export async function fetchStockBundle(
  code: string,
  market?: MarketPrefix,
  preloadedQuote?: LiveQuote,
): Promise<StockMarketBundle> {
  const mkt = market ?? inferMarket(code);
  const symbol = formatSymbol(code, mkt);

  const [rawDaily, qfqDaily, qfqWeekly, qfqMonthly, dividendsFetched, valuations, bondYields, quoteMap] =
    await Promise.all([
      fetchTencentKline(symbol, 'day', 640, ''),
      fetchTencentKline(symbol, 'day', 640, 'qfq'),
      fetchTencentKline(symbol, 'week', 260, 'qfq'),
      fetchTencentKline(symbol, 'month', 240, 'qfq'),
      fetchDividendsJsonp(code),
      fetchValuationHistoryJsonp(code),
      fetchChina10yYieldJsonp(),
      preloadedQuote ? Promise.resolve({ [symbol]: preloadedQuote }) : fetchLiveQuotes([{ code, market: mkt }]),
    ]);

  const quote = quoteMap[symbol];
  if (!quote || rawDaily.length === 0 || qfqDaily.length === 0) {
    throw new Error(`未找到股票 ${symbol} 的有效行情数据`);
  }

  const dividends =
    dividendsFetched.length > 0 ? dividendsFetched : inferDividendsFromRawAndQfq(rawDaily, qfqDaily);

  const divByDate = new Map<string, number>();
  for (const d of dividends) {
    divByDate.set(d.exDate, (divByDate.get(d.exDate) ?? 0) + d.cashPerShare);
  }

  const rawByDate = new Map(rawDaily.map((b) => [b.time, b]));
  const alignedDaily: DailyBar[] = [];
  for (const q of qfqDaily) {
    const raw = rawByDate.get(q.time) ?? q;
    alignedDaily.push({
      time: q.time,
      open: q.open,
      high: q.high,
      low: q.low,
      close: q.close,
      volume: q.volume,
      rawOpen: raw.open,
      rawHigh: raw.high,
      rawLow: raw.low,
      rawClose: raw.close,
      div: divByDate.get(q.time) ?? 0,
    });
  }

  const dailyBars = mergeDailyWithLiveQuote(alignedDaily, quote);
  const weeklyBars = mergeWeeklyWithLiveQuote(qfqWeekly, quote);
  const monthlyBars = mergeMonthlyWithLiveQuote(qfqMonthly, quote);

  const bundle: StockMarketBundle = {
    code,
    market: mkt,
    symbol,
    name: quote.name,
    quote,
    dailyBars,
    weeklyBars,
    monthlyBars,
    dividends,
    valuations,
    bondYields,
    fetchedAt: Date.now(),
  };

  await saveCachedStockBundle(bundle);
  return bundle;
}

const extendedDailyCache = new Map<string, DailyBar[]>();

export async function clearAllMarketCaches(): Promise<void> {
  dividendCache.clear();
  valuationCache.clear();
  bondYieldPromise = null;
  extendedDailyCache.clear();
  await clearPersistentMarketCache();
}

function isQfqAlignedWithCurrent(persisted: DailyBar[], currentBars: DailyBar[]): boolean {
  if (persisted.length === 0 || currentBars.length === 0) return false;
  const anchor = currentBars[0];
  const match = persisted.find((b) => b.time === anchor.time);
  if (!match) return false;
  return Math.abs(match.close - anchor.close) < 0.02 && Math.abs(match.rawClose - anchor.rawClose) < 0.02;
}

function shiftDateDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Backfills earlier daily raw + qfq bars on demand (up to ~5+ years, ~2021 onward)
 * whenever the user triggers a point-in-time backtest on an older weekly/monthly candle.
 */
export async function fetchExtendedDailyBars(
  symbol: string,
  currentBars: DailyBar[],
  targetDate: string,
  dividends: DividendRecord[],
  maxRounds = 2,
): Promise<DailyBar[]> {
  if (currentBars.length === 0) return currentBars;
  // Require ~110 calendar days (~70 trading days) before targetDate so MA60 is warmed up
  const neededEarliest = shiftDateDays(targetDate, -110);
  if (currentBars[0].time <= neededEarliest) {
    return currentBars;
  }

  const divByDate = new Map<string, number>();
  let oldestExplicitDivDate = '';
  for (const d of dividends) {
    if (!d.exDate || d.cashPerShare <= 0) continue;
    divByDate.set(d.exDate, (divByDate.get(d.exDate) ?? 0) + d.cashPerShare);
    if (!oldestExplicitDivDate || d.exDate < oldestExplicitDivDate) {
      oldestExplicitDivDate = d.exDate;
    }
  }

  const sanitizeDivs = (bars: DailyBar[]): DailyBar[] => {
    if (divByDate.size === 0) return bars;
    return bars.map((b) =>
      b.time >= oldestExplicitDivDate ? { ...b, div: divByDate.get(b.time) ?? 0 } : b,
    );
  };

  const cached = extendedDailyCache.get(symbol);
  if (
    cached &&
    cached.length > currentBars.length &&
    cached[0].time <= neededEarliest &&
    isQfqAlignedWithCurrent(cached, currentBars)
  ) {
    // Re-sync tail with latest live currentBars & official dividend stamps
    const olderOnly = sanitizeDivs(cached.filter((b) => b.time < currentBars[0].time));
    return [...olderOnly, ...currentBars];
  }

  const persisted = await loadCachedExtendedDaily(symbol);
  let merged = [...currentBars];
  if (persisted && isQfqAlignedWithCurrent(persisted, currentBars)) {
    if (persisted[0].time <= neededEarliest) {
      const olderOnly = sanitizeDivs(persisted.filter((b) => b.time < currentBars[0].time));
      const synced = [...olderOnly, ...currentBars];
      extendedDailyCache.set(symbol, synced);
      return synced;
    }
    if (persisted[0].time < merged[0].time) {
      const olderOnly = sanitizeDivs(persisted.filter((b) => b.time < merged[0].time));
      merged = [...olderOnly, ...merged];
    }
  }

  // Backward 640-day chunks (default 2 rounds ≈ 5Y; up to 5 rounds ≈ 10+ years for rolling audit)
  const safeRounds = Math.max(1, Math.min(6, Math.round(maxRounds)));
  for (let round = 0; round < safeRounds; round++) {
    const earliest = merged[0]?.time;
    if (!earliest || earliest <= neededEarliest) break;
    const chunkEnd = shiftDateDays(earliest, -1);
    const chunkStart = shiftDateDays(chunkEnd, -1150);

    try {
      const [rawOlder, qfqOlder] = await Promise.all([
        fetchTencentKline(symbol, 'day', 640, '', chunkStart, chunkEnd),
        fetchTencentKline(symbol, 'day', 640, 'qfq', chunkStart, chunkEnd),
      ]);
      if (rawOlder.length === 0 || qfqOlder.length === 0) break;

      // Only supplement inferred dividends for dates older than official Eastmoney records
      if (divByDate.size === 0 || chunkStart < oldestExplicitDivDate) {
        const inferred = inferDividendsFromRawAndQfq(rawOlder, qfqOlder);
        for (const inf of inferred) {
          if (
            !divByDate.has(inf.exDate) &&
            (divByDate.size === 0 || inf.exDate < oldestExplicitDivDate)
          ) {
            divByDate.set(inf.exDate, inf.cashPerShare);
          }
        }
      }

      const rawByDate = new Map(rawOlder.map((b) => [b.time, b]));
      const olderAligned: DailyBar[] = [];
      for (const q of qfqOlder) {
        if (q.time >= earliest) continue;
        const raw = rawByDate.get(q.time) ?? q;
        olderAligned.push({
          time: q.time,
          open: q.open,
          high: q.high,
          low: q.low,
          close: q.close,
          volume: q.volume,
          rawOpen: raw.open,
          rawHigh: raw.high,
          rawLow: raw.low,
          rawClose: raw.close,
          div: divByDate.get(q.time) ?? 0,
        });
      }

      if (olderAligned.length === 0) break;
      merged = [...olderAligned, ...merged];
    } catch {
      break;
    }
  }

  extendedDailyCache.set(symbol, merged);
  if (merged.length > currentBars.length) {
    void saveCachedExtendedDaily(symbol, merged);
  }
  return merged;
}

export const POPULAR_DIVIDEND_STOCKS: SearchCandidate[] = [
  { code: '601318', market: 'sh', name: '中国平安', category: '保险 · 高股息' },
  { code: '600036', market: 'sh', name: '招商银行', category: '银行 · 高股息' },
  { code: '600900', market: 'sh', name: '长江电力', category: '水电 · 公用事业' },
  { code: '601088', market: 'sh', name: '中国神华', category: '煤炭 · 红利龙头' },
  { code: '601288', market: 'sh', name: '农业银行', category: '国有大行' },
  { code: '601398', market: 'sh', name: '工商银行', category: '国有大行' },
  { code: '601988', market: 'sh', name: '中国银行', category: '国有大行' },
  { code: '600938', market: 'sh', name: '中国海油', category: '能源 · 高股息' },
  { code: '600941', market: 'sh', name: '中国移动', category: '通信 · 高股息' },
  { code: '000333', market: 'sz', name: '美的集团', category: '家电龙头' },
  { code: '000651', market: 'sz', name: '格力电器', category: '家电 · 高股息' },
  { code: '600519', market: 'sh', name: '贵州茅台', category: '消费龙头' },
  { code: '000001', market: 'sz', name: '平安银行', category: '银行' },
  { code: '601225', market: 'sh', name: '陕西煤业', category: '煤炭 · 高股息' },
  { code: '511260', market: 'sh', name: '十年国债ETF', category: '第2梯队 · 跨资产债券' },
  { code: '518880', market: 'sh', name: '黄金ETF', category: '跨资产对冲' },
];

export function searchAStocks(query: string): Promise<SearchCandidate[]> {
  const q = query.trim();
  if (!q) return Promise.resolve(POPULAR_DIVIDEND_STOCKS);

  const localHits = POPULAR_DIVIDEND_STOCKS.filter(
    (s) => s.code.includes(q) || s.name.toLowerCase().includes(q.toLowerCase()),
  );

  if (typeof document === 'undefined') {
    return Promise.resolve(localHits);
  }

  return new Promise((resolve) => {
    const script = document.createElement('script');
    let settled = false;

    const finish = (items: SearchCandidate[]) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (script.parentNode) script.parentNode.removeChild(script);
      resolve(items);
    };

    const timer = window.setTimeout(() => finish(localHits), 3500);

    script.src = `https://smartbox.gtimg.cn/s3/?v=2&q=${encodeURIComponent(q)}&t=gp`;
    script.async = true;
    script.onload = () => {
      const raw = (window as unknown as { v_hint?: string }).v_hint ?? '';
      if (!raw || raw === 'N') {
        finish(localHits);
        return;
      }
      const parsed: SearchCandidate[] = [];
      for (const entry of raw.split('^')) {
        const segs = entry.split('~');
        if (segs.length < 5) continue;
        const [mkt, code, name, , cat] = segs;
        if (!['sh', 'sz', 'bj'].includes(mkt)) continue;
        if (!/^\d{6}$/.test(code)) continue;
        if (!cat.startsWith('GP-A') && !cat.includes('ETF')) continue;
        const decodedName = name.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
          String.fromCharCode(parseInt(hex, 16)),
        );
        parsed.push({
          code,
          market: mkt as MarketPrefix,
          name: decodedName,
          category: cat.includes('ETF') ? 'ETF' : mkt.toUpperCase() + ' A股',
        });
      }
      const seen = new Set<string>();
      const merged: SearchCandidate[] = [];
      for (const item of [...parsed, ...localHits]) {
        const key = `${item.market}${item.code}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }
      finish(merged.slice(0, 10));
    };
    script.onerror = () => finish(localHits);
    document.head.appendChild(script);
  });
}

export function getAShareMarketSession(now = new Date()): {
  isTrading: boolean;
  isBeforeTailConfirm: boolean;
  todayCst: string;
  label: string;
} {
  // Convert to UTC+8 (Asia/Shanghai)
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const cst = new Date(utcMs + 8 * 3600000);
  const y = cst.getFullYear();
  const m = String(cst.getMonth() + 1).padStart(2, '0');
  const d = String(cst.getDate()).padStart(2, '0');
  const todayCst = `${y}-${m}-${d}`;
  const day = cst.getDay();
  const minutes = cst.getHours() * 60 + cst.getMinutes();

  if (day === 0 || day === 6) {
    return { isTrading: false, isBeforeTailConfirm: false, todayCst, label: '周末休市' };
  }
  if (minutes >= 9 * 60 + 15 && minutes < 9 * 60 + 30) {
    return { isTrading: true, isBeforeTailConfirm: true, todayCst, label: '集合竞价' };
  }
  if (minutes >= 9 * 60 + 30 && minutes <= 11 * 60 + 30) {
    return { isTrading: true, isBeforeTailConfirm: true, todayCst, label: '早盘交易中' };
  }
  if (minutes > 11 * 60 + 30 && minutes < 13 * 60) {
    return { isTrading: false, isBeforeTailConfirm: true, todayCst, label: '午间休市' };
  }
  if (minutes >= 13 * 60 && minutes < 14 * 60 + 55) {
    return { isTrading: true, isBeforeTailConfirm: true, todayCst, label: '午盘交易中' };
  }
  if (minutes >= 14 * 60 + 55 && minutes <= 15 * 60 + 1) {
    return { isTrading: true, isBeforeTailConfirm: false, todayCst, label: '14:55 尾盘确认' };
  }
  if (minutes < 9 * 60 + 15) {
    return { isTrading: false, isBeforeTailConfirm: false, todayCst, label: '盘前准备' };
  }
  return { isTrading: false, isBeforeTailConfirm: false, todayCst, label: '已收盘' };
}

function formatYmd(raw8: string): string {
  const s = (raw8 || '').replace(/\D/g, '');
  if (s.length === 8) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Parses a single day's Tencent minute array ("HHMM price cumVolLots cumAmountRMB")
 * into CST wall-clock UTCTimestamps so charts display 09:30..15:00 uniformly in any timezone.
 */
export function parseTencentMinuteDay(
  rawDate: string,
  rows: string[],
  prevClose: number,
): IntradayPoint[] {
  const dateStr = formatYmd(rawDate);
  const [y, m, d] = dateStr.split('-').map(Number);
  const points: IntradayPoint[] = [];
  let prevCumVol = 0;

  for (const line of rows) {
    const segs = line.trim().split(/\s+/);
    if (segs.length < 3) continue;
    const hhmmRaw = segs[0];
    // Trim post-close fixed-price ticks (15:01+) to keep standard 09:30~15:00 A-share session
    if (hhmmRaw < '0930' || hhmmRaw > '1500') continue;

    const hh = Number(hhmmRaw.slice(0, 2));
    const mm = Number(hhmmRaw.slice(2, 4));
    const price = toNum(segs[1]);
    const cumVol = toNum(segs[2]);
    const cumAmt = segs.length >= 4 ? toNum(segs[3]) : 0;
    if (price <= 0) continue;

    const deltaVol = Math.max(0, cumVol - prevCumVol);
    prevCumVol = Math.max(prevCumVol, cumVol);

    let avgPrice = price;
    if (cumVol > 0 && cumAmt > 0) {
      const vwap = cumAmt / (cumVol * 100);
      // Guard against ETF/bond lot-size anomalies where cumAmt/(cumVol*100) diverges wildly
      if (Number.isFinite(vwap) && vwap > price * 0.5 && vwap < price * 1.5) {
        avgPrice = vwap;
      }
    }

    const time = Math.floor(Date.UTC(y, m - 1, d, hh, mm, 0) / 1000);
    // Avoid duplicate timestamps within a day
    if (points.length > 0 && points[points.length - 1].time === time) {
      points[points.length - 1] = {
        time,
        date: dateStr,
        hhmm: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
        price,
        avgPrice,
        volume: points[points.length - 1].volume + deltaVol,
        cumVolume: cumVol,
        prevClose,
      };
    } else {
      points.push({
        time,
        date: dateStr,
        hhmm: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
        price,
        avgPrice,
        volume: deltaVol,
        cumVolume: cumVol,
        prevClose,
      });
    }
  }
  return points;
}

interface TencentMinute1dResponse {
  data?: Record<
    string,
    {
      data?: {
        date?: string;
        data?: string[];
      };
      qt?: Record<string, string[]>;
    }
  >;
}

interface TencentMinute5dResponse {
  data?: Record<
    string,
    {
      data?: Array<{
        date?: string;
        prec?: string;
        data?: string[];
      }>;
      qt?: Record<string, string[]>;
    }
  >;
}

export async function fetchIntradayBundle(
  code: string,
  market?: MarketPrefix,
  fallbackPrevClose = 0,
): Promise<IntradayBundle> {
  const mkt = market ?? inferMarket(code);
  const symbol = formatSymbol(code, mkt);
  const ts = Date.now();

  const [json1d, json5d] = await Promise.all([
    fetchIfzqJson<TencentMinute1dResponse>([`/appstock/app/minute/query?code=${symbol}&_=${ts}`]),
    fetchIfzqJson<TencentMinute5dResponse>([`/appstock/app/day/query?code=${symbol}&_=${ts}`]).catch(() => null),
  ]);

  const node1d = json1d.data?.[symbol];
  const qtArr = node1d?.qt?.[symbol];
  const prevClose1d = (qtArr && toNum(qtArr[4])) || fallbackPrevClose;
  const rawDate1d = node1d?.data?.date ?? '';
  const rows1d = node1d?.data?.data ?? [];
  const points1d = parseTencentMinuteDay(rawDate1d, rows1d, prevClose1d);

  let points5d: IntradayPoint[] = [];
  if (json5d) {
    try {
      const days = json5d.data?.[symbol]?.data ?? [];
      // Tencent returns 5D days newest-first; sort ascending chronologically
      const sortedDays = [...days].sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
      const seenTimes = new Set<number>();
      for (const dayItem of sortedDays) {
        const dayPrec = toNum(dayItem.prec, prevClose1d);
        const dayPts = parseTencentMinuteDay(dayItem.date ?? '', dayItem.data ?? [], dayPrec);
        for (const p of dayPts) {
          if (!seenTimes.has(p.time)) {
            seenTimes.add(p.time);
            points5d.push(p);
          }
        }
      }
    } catch {
      points5d = points1d;
    }
  } else {
    points5d = points1d;
  }

  return {
    code,
    symbol,
    date: formatYmd(rawDate1d),
    prevClose: prevClose1d,
    points1d,
    points5d,
    fetchedAt: Date.now(),
  };
}
