import { ALL_SECTOR_DEFINITIONS, SECTOR_BENCHMARKS } from '../config/sectors';
import type {
  SectorBenchmarkId,
  SectorDefinition,
  SectorIntradayPoint,
  SectorIntradaySeries,
  SectorQuote,
  SectorSortKey,
} from '../types/sector';
import type { StockPosition } from '../types/stock';
import { parseTencentMinuteDay } from './marketData';

function toNum(v: string | number | undefined, fallback = 0): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (!v) return fallback;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

function toNullableNum(v: string | undefined): number | null {
  if (v === undefined || v === '') return null;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function formatTencentTs(raw: string): { timestamp: string; tradeDate: string } {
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
  const iso = new Date().toISOString().slice(0, 10);
  return { tradeDate: iso, timestamp: `${iso} --:--:--` };
}

function formatYmd(raw8: string): string {
  const s = (raw8 || '').replace(/\D/g, '');
  if (s.length === 8) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Parses Tencent qt.gtimg.cn payload for sector indices (pt0180xxxx), market indices (sh000xxx),
 * and sector ETFs (sh51xxxx / sz159xxx).
 */
export function parseTencentSectorQuotePayload(
  text: string,
  defsBySymbol: Map<string, SectorDefinition>,
): Record<string, SectorQuote> {
  const result: Record<string, SectorQuote> = {};
  const lines = text.split(/\r?\n/).filter((l) => l.includes('="'));

  for (const line of lines) {
    const match = line.match(/v_([a-z]{2}[0-9a-zA-Z]+)="([^"]*)"/i);
    if (!match) continue;
    const symbol = match[1].toLowerCase();
    const parts = match[2].split('~');
    if (parts.length < 40) continue;

    const def = defsBySymbol.get(symbol);
    const isPtBoard = symbol.startsWith('pt');
    const { timestamp, tradeDate } = formatTencentTs(parts[30] || '');
    const price = toNum(parts[3]);
    const prevClose = toNum(parts[4]);
    if (price <= 0 && prevClose <= 0) continue;

    const amountWan = toNum(parts[37]);

    result[symbol] = {
      symbol,
      name: def?.name || parts[1] || symbol,
      category: def?.category ?? 'theme',
      tag: def?.tag,
      price,
      prevClose,
      open: toNum(parts[5]),
      high: toNum(parts[33]),
      low: toNum(parts[34]),
      change: toNum(parts[31]),
      changePct: toNum(parts[32]),
      amountYi: amountWan / 10000,
      turnoverRate: toNum(parts[38]),
      volRatio: toNum(parts[49]),
      change5d: isPtBoard ? toNullableNum(parts[51]) : null,
      change20d: isPtBoard ? toNullableNum(parts[52]) : null,
      changeYtd: isPtBoard ? toNullableNum(parts[50]) : null,
      speed: isPtBoard ? toNullableNum(parts[59]) : null,
      timestamp,
      tradeDate,
    };
  }

  return result;
}

async function fetchQtBatch(
  symbols: string[],
  defsBySymbol: Map<string, SectorDefinition>,
): Promise<Record<string, SectorQuote>> {
  if (symbols.length === 0) return {};
  const url = `https://qt.gtimg.cn/q=${symbols.join(',')}&_=${Date.now()}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`板块行情接口异常 (${res.status})`);
  }
  const buf = await res.arrayBuffer();
  let text = '';
  try {
    text = new TextDecoder('gbk').decode(buf);
  } catch {
    text = new TextDecoder('utf-8').decode(buf);
  }
  return parseTencentSectorQuotePayload(text, defsBySymbol);
}

/**
 * Fetches live quotes for all 31 Shenwan industries, curated hot themes, and market benchmarks
 * in 2 fast parallel CORS-native requests.
 */
export async function fetchAllSectorQuotes(): Promise<{
  quotes: Record<string, SectorQuote>;
  benchmarks: Record<Exclude<SectorBenchmarkId, 'none'>, SectorQuote | undefined>;
}> {
  const defsBySymbol = new Map<string, SectorDefinition>();
  for (const def of ALL_SECTOR_DEFINITIONS) {
    defsBySymbol.set(def.symbol, def);
  }
  for (const bm of SECTOR_BENCHMARKS) {
    if (!defsBySymbol.has(bm.id)) {
      defsBySymbol.set(bm.id, { symbol: bm.id, name: bm.name, category: 'theme' });
    }
  }

  const allSymbols = Array.from(defsBySymbol.keys());
  const mid = Math.ceil(allSymbols.length / 2);
  const batchA = allSymbols.slice(0, mid);
  const batchB = allSymbols.slice(mid);

  const [resA, resB] = await Promise.all([
    fetchQtBatch(batchA, defsBySymbol),
    fetchQtBatch(batchB, defsBySymbol),
  ]);

  const quotes = { ...resA, ...resB };
  return {
    quotes,
    benchmarks: {
      sh000001: quotes.sh000001,
      sh000300: quotes.sh000300,
      sh000922: quotes.sh000922,
    },
  };
}

interface TencentMinute1dRes {
  data?: Record<
    string,
    {
      data?: { date?: string; data?: string[] };
      qt?: Record<string, string[]>;
    }
  >;
}

interface TencentMinute5dRes {
  data?: Record<
    string,
    {
      data?: Array<{ date?: string; prec?: string; data?: string[] }>;
    }
  >;
}

const intradayCache = new Map<string, SectorIntradaySeries>();
const INTRADAY_TTL_MS = 25_000;

export function toPctSeries(
  points: Array<{ time: number; date: string; hhmm: string; price: number; volume: number }>,
  basePrevClose: number,
): SectorIntradayPoint[] {
  const denom = basePrevClose > 0 ? basePrevClose : points[0]?.price ?? 0;
  if (denom <= 0) return [];
  return points.map((p) => ({
    time: p.time,
    date: p.date,
    hhmm: p.hhmm,
    price: p.price,
    pct: ((p.price - denom) / denom) * 100,
    volume: p.volume,
  }));
}

export async function fetchSectorIntraday(
  symbol: string,
  fallbackPrevClose = 0,
  forceRefresh = false,
): Promise<SectorIntradaySeries> {
  const cached = intradayCache.get(symbol);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < INTRADAY_TTL_MS) {
    return cached;
  }

  const ts = Date.now();
  const [res1d, res5d] = await Promise.all([
    fetch(`https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=${symbol}&_=${ts}`),
    fetch(`https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${symbol}&_=${ts}`).catch(() => null),
  ]);

  if (!res1d.ok) {
    throw new Error(`板块分时接口异常 (${res1d.status})`);
  }

  const json1d = (await res1d.json()) as TencentMinute1dRes;
  const node1d = json1d.data?.[symbol];
  const qtArr = node1d?.qt?.[symbol];
  const prevClose1d = (qtArr && toNum(qtArr[4])) || fallbackPrevClose;
  const rawDate1d = node1d?.data?.date ?? '';
  const rows1d = node1d?.data?.data ?? [];
  const rawPts1d = parseTencentMinuteDay(rawDate1d, rows1d, prevClose1d);
  const points1d = toPctSeries(rawPts1d, prevClose1d);

  let points5d: SectorIntradayPoint[] = [];
  let prevClose5d = prevClose1d;

  if (res5d && res5d.ok) {
    try {
      const json5d = (await res5d.json()) as TencentMinute5dRes;
      const days = json5d.data?.[symbol]?.data ?? [];
      const sortedDays = [...days].sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
      const raw5d: ReturnType<typeof parseTencentMinuteDay> = [];
      const seen = new Set<number>();
      for (const dayItem of sortedDays) {
        const dayPrec = toNum(dayItem.prec, prevClose1d);
        const dayPts = parseTencentMinuteDay(dayItem.date ?? '', dayItem.data ?? [], dayPrec);
        for (const pt of dayPts) {
          if (!seen.has(pt.time)) {
            seen.add(pt.time);
            raw5d.push(pt);
          }
        }
      }
      if (raw5d.length > 0) {
        prevClose5d = raw5d[0].prevClose > 0 ? raw5d[0].prevClose : raw5d[0].price;
        points5d = toPctSeries(raw5d, prevClose5d);
      } else {
        points5d = points1d;
      }
    } catch {
      points5d = points1d;
    }
  } else {
    points5d = points1d;
  }

  const last5d = points5d.length > 0 ? points5d[points5d.length - 1] : null;
  const derivedChange5d = last5d ? Number(last5d.pct.toFixed(2)) : null;

  const series: SectorIntradaySeries = {
    symbol,
    date: formatYmd(rawDate1d),
    prevClose1d,
    prevClose5d,
    points1d,
    points5d,
    derivedChange5d,
    fetchedAt: Date.now(),
  };
  intradayCache.set(symbol, series);
  return series;
}

/**
 * Concurrency-bounded batch intraday fetcher for visible top sectors + selected overlay sectors.
 */
export async function fetchSectorIntradayBatch(
  symbols: string[],
  prevCloseMap: Record<string, number>,
  forceRefresh = false,
  concurrency = 6,
): Promise<Record<string, SectorIntradaySeries>> {
  const unique = Array.from(new Set(symbols.filter(Boolean)));
  const results: Record<string, SectorIntradaySeries> = {};
  let idx = 0;

  async function worker() {
    while (idx < unique.length) {
      const sym = unique[idx++];
      try {
        results[sym] = await fetchSectorIntraday(sym, prevCloseMap[sym] ?? 0, forceRefresh);
      } catch {
        // Keep partial successes resilient
      }
    }
  }

  const workerCount = Math.min(concurrency, unique.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

export function sortSectors(
  quotes: SectorQuote[],
  sortKey: SectorSortKey,
  intradayMap?: Record<string, SectorIntradaySeries>,
): SectorQuote[] {
  const list = [...quotes];
  const get5d = (q: SectorQuote): number =>
    q.change5d ?? intradayMap?.[q.symbol]?.derivedChange5d ?? Number.NEGATIVE_INFINITY;

  switch (sortKey) {
    case 'changePct':
      return list.sort((a, b) => b.changePct - a.changePct);
    case 'changePctAsc':
      return list.sort((a, b) => a.changePct - b.changePct);
    case 'change5d':
      return list.sort((a, b) => get5d(b) - get5d(a));
    case 'speed':
      return list.sort((a, b) => (b.speed ?? -999) - (a.speed ?? -999));
    case 'amountYi':
      return list.sort((a, b) => b.amountYi - a.amountYi);
  }
}

/**
 * Returns bar fill width percentage (0..100) for a diverging magnitude bar centered on 0%.
 */
export function computeDivergingBarPct(value: number, maxAbs: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(maxAbs) || maxAbs <= 0) return 0;
  const ratio = Math.min(1, Math.abs(value) / maxAbs);
  return Math.max(value === 0 ? 0 : 4, Math.round(ratio * 100));
}

/**
 * Matches user portfolio holdings belonging to each sector definition.
 */
export function buildHoldingMatchesBySector(
  defs: SectorDefinition[],
  holdings: Pick<StockPosition, 'code' | 'name'>[],
): Record<string, Array<Pick<StockPosition, 'code' | 'name'>>> {
  const byCode = new Map<string, Pick<StockPosition, 'code' | 'name'>>();
  for (const h of holdings) {
    byCode.set(h.code.trim(), h);
  }
  const map: Record<string, Array<Pick<StockPosition, 'code' | 'name'>>> = {};
  for (const def of defs) {
    if (!def.stockCodes || def.stockCodes.length === 0) continue;
    const matched: Array<Pick<StockPosition, 'code' | 'name'>> = [];
    for (const c of def.stockCodes) {
      const hit = byCode.get(c);
      if (hit) matched.push(hit);
    }
    if (matched.length > 0) {
      map[def.symbol] = matched;
    }
  }
  return map;
}
