import { DEFAULT_PORTFOLIO, DEFAULT_STRATEGY_PARAMS, MAX_HOLDINGS } from '../config/defaults';
import { sanitizeCustomBuyLevels } from '../engine/s7Ratchet';
import type { PortfolioConfig, StockPosition } from '../types/stock';
import type { PersistedBacktestRange } from './storage';

const PREFIX_DEFLATE = 'S7SYNC1:';
const PREFIX_PLAIN = 'S7SYNC0:';
const LEGACY_S6_PREFIX_DEFLATE = 'S6SYNC1:';
const LEGACY_S6_PREFIX_PLAIN = 'S6SYNC0:';
const LEGACY_S5_PREFIX_DEFLATE = 'S5SYNC1:';
const LEGACY_S5_PREFIX_PLAIN = 'S5SYNC0:';

const DEFLATE_PREFIXES = [
  PREFIX_DEFLATE,
  LEGACY_S6_PREFIX_DEFLATE,
  LEGACY_S5_PREFIX_DEFLATE,
] as const;
const ALL_SYNC_PREFIXES = [
  PREFIX_DEFLATE,
  PREFIX_PLAIN,
  LEGACY_S6_PREFIX_DEFLATE,
  LEGACY_S6_PREFIX_PLAIN,
  LEGACY_S5_PREFIX_DEFLATE,
  LEGACY_S5_PREFIX_PLAIN,
] as const;

export interface CrossDeviceSyncPayload {
  v: 1;
  config: PortfolioConfig;
  backtestRange?: PersistedBacktestRange | null;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function compressDeflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    // Must begin consuming readable BEFORE awaiting writer.close() to avoid Chromium Web Streams backpressure deadlock
    const readPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    await writer.write(input as unknown as BufferSource);
    await writer.close();
    const ab = await readPromise;
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}

async function decompressDeflateRaw(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持压缩口令解压，请改用 JSON 导出导入');
  }
  const ds = new DecompressionStream('deflate-raw');
  const readPromise = new Response(ds.readable).arrayBuffer();
  const writer = ds.writable.getWriter();
  await writer.write(input as unknown as BufferSource);
  await writer.close();
  const ab = await readPromise;
  return new Uint8Array(ab);
}

/**
 * Normalizes and validates decoded sync payload against strict portfolio invariants.
 */
export function normalizeSyncPayload(raw: unknown): CrossDeviceSyncPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('同步口令格式无效');
  }
  const obj = raw as Partial<CrossDeviceSyncPayload> & {
    c?: number;
    f?: number;
    s?: unknown[];
    p?: Partial<PortfolioConfig['params']>;
    b?: [string, string | null] | null;
  };

  // Support both compact minified wire format (c/f/s/p/b) and readable object format
  let configObj: Partial<PortfolioConfig> | undefined = obj.config;
  let btRange: PersistedBacktestRange | null | undefined = obj.backtestRange;

  if (!configObj && Array.isArray(obj.s)) {
    const stocks: StockPosition[] = [];
    for (const row of obj.s.slice(0, MAX_HOLDINGS)) {
      if (!Array.isArray(row)) continue;
      const [
        code,
        market,
        name,
        baseShares,
        unitShares,
        tShares,
        tAvgCost,
        tier,
        lockedHigh,
        expectedAnnualDiv,
        divsPerYear,
        baseCostPrice,
        priorDivReceived,
        priorTPnl,
        customBuyLevels,
      ] = row;
      if (typeof code !== 'string' || !/^\d{6}$/.test(code)) continue;
      const mkt: StockPosition['market'] = market === 'sz' || market === 'bj' ? market : 'sh';
      stocks.push({
        code,
        market: mkt,
        name: typeof name === 'string' && name ? name : code,
        baseShares: Math.max(0, Number(baseShares) || 0),
        unitShares: Math.max(100, Math.round((Number(unitShares) || 500) / 100) * 100),
        tShares: Math.max(0, Number(tShares) || 0),
        tAvgCost: Math.max(0, Number(tAvgCost) || 0),
        tier: ([0, 1, 2, 3, 4].includes(Number(tier)) ? Number(tier) : 0) as 0 | 1 | 2 | 3 | 4,
        lockedHigh: lockedHigh !== null && lockedHigh !== undefined && Number(lockedHigh) > 0 ? Number(lockedHigh) : null,
        expectedAnnualDiv:
          expectedAnnualDiv !== null && expectedAnnualDiv !== undefined && Number(expectedAnnualDiv) > 0
            ? Number(expectedAnnualDiv)
            : null,
        divsPerYear:
          divsPerYear === null || divsPerYear === undefined
            ? null
            : [1, 2, 4].includes(Number(divsPerYear))
              ? Number(divsPerYear)
              : null,
        baseCostPrice:
          baseCostPrice !== null && baseCostPrice !== undefined && Number(baseCostPrice) > 0
            ? Number(baseCostPrice)
            : null,
        priorDivReceived:
          priorDivReceived !== null &&
          priorDivReceived !== undefined &&
          Number.isFinite(Number(priorDivReceived)) &&
          Number(priorDivReceived) >= 0
            ? Number(priorDivReceived)
            : 0,
        priorTPnl:
          priorTPnl !== null &&
          priorTPnl !== undefined &&
          Number.isFinite(Number(priorTPnl))
            ? Number(priorTPnl)
            : 0,
        ...(sanitizeCustomBuyLevels(customBuyLevels)
          ? { customBuyLevels: sanitizeCustomBuyLevels(customBuyLevels) }
          : {}),
      });
    }

    configObj = {
      sharedCash: Math.max(0, Number(obj.c) || DEFAULT_PORTFOLIO.sharedCash),
      cashFloor: Math.max(0, Number(obj.f) || DEFAULT_PORTFOLIO.cashFloor),
      stocks,
      params: {
        ...DEFAULT_STRATEGY_PARAMS,
        ...(obj.p ?? {}),
      },
    };
    if (Array.isArray(obj.b) && typeof obj.b[0] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.b[0])) {
      btRange = {
        startDate: obj.b[0],
        endDate: typeof obj.b[1] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.b[1]) ? obj.b[1] : null,
      };
    }
  }

  if (!configObj || !Array.isArray(configObj.stocks) || configObj.stocks.length === 0) {
    throw new Error('同步配置中未包含有效持仓股票');
  }

  const validStocks: StockPosition[] = configObj.stocks
    .slice(0, MAX_HOLDINGS)
    .filter((s): s is StockPosition => Boolean(s && typeof s.code === 'string' && /^\d{6}$/.test(s.code)))
    .map((s) => ({
      code: s.code,
      market: s.market === 'sz' || s.market === 'bj' ? s.market : 'sh',
      name: s.name || s.code,
      baseShares: Math.max(0, Number(s.baseShares) || 0),
      unitShares: Math.max(100, Math.round((Number(s.unitShares) || 500) / 100) * 100),
      tShares: Math.max(0, Number(s.tShares) || 0),
      tAvgCost: Math.max(0, Number(s.tAvgCost) || 0),
      tier: ([0, 1, 2, 3, 4].includes(Number(s.tier)) ? Number(s.tier) : 0) as 0 | 1 | 2 | 3 | 4,
      lockedHigh:
        s.lockedHigh !== null && s.lockedHigh !== undefined && Number(s.lockedHigh) > 0
          ? Number(s.lockedHigh)
          : null,
      expectedAnnualDiv:
        s.expectedAnnualDiv !== null && s.expectedAnnualDiv !== undefined && Number(s.expectedAnnualDiv) > 0
          ? Number(s.expectedAnnualDiv)
          : null,
      divsPerYear:
        s.divsPerYear === null || s.divsPerYear === undefined
          ? null
          : [1, 2, 4].includes(Number(s.divsPerYear))
            ? Number(s.divsPerYear)
            : null,
      baseCostPrice:
        s.baseCostPrice !== null && s.baseCostPrice !== undefined && Number(s.baseCostPrice) > 0
          ? Number(s.baseCostPrice)
          : null,
      priorDivReceived:
        s.priorDivReceived !== null &&
        s.priorDivReceived !== undefined &&
        Number.isFinite(Number(s.priorDivReceived)) &&
        Number(s.priorDivReceived) >= 0
          ? Number(s.priorDivReceived)
          : 0,
      priorTPnl:
        s.priorTPnl !== null &&
        s.priorTPnl !== undefined &&
        Number.isFinite(Number(s.priorTPnl))
          ? Number(s.priorTPnl)
          : 0,
      ...(sanitizeCustomBuyLevels(s.customBuyLevels)
        ? { customBuyLevels: sanitizeCustomBuyLevels(s.customBuyLevels) }
        : {}),
    }));

  if (validStocks.length === 0) {
    throw new Error('同步配置中未包含有效股票代码');
  }

  const p = configObj.params ?? DEFAULT_STRATEGY_PARAMS;
  const normalizedConfig: PortfolioConfig = {
    sharedCash: Math.max(0, Number(configObj.sharedCash) || DEFAULT_PORTFOLIO.sharedCash),
    cashFloor: Math.max(0, Number(configObj.cashFloor) || DEFAULT_PORTFOLIO.cashFloor),
    stocks: validStocks,
    params: {
      ...DEFAULT_STRATEGY_PARAMS,
      ...p,
      steps:
        Array.isArray(p.steps) && p.steps.length === 4
          ? (p.steps.map(Number) as [number, number, number, number])
          : [...DEFAULT_STRATEGY_PARAMS.steps],
      mults:
        Array.isArray(p.mults) && p.mults.length === 4
          ? (p.mults.map(Number) as [number, number, number, number])
          : [...DEFAULT_STRATEGY_PARAMS.mults],
    },
  };

  return {
    v: 1,
    config: normalizedConfig,
    backtestRange: btRange ?? null,
  };
}

/**
 * Encodes portfolio config + backtest range into a short URL-safe sync token suitable for QR codes.
 */
export async function encodeSyncToken(
  config: PortfolioConfig,
  backtestRange?: PersistedBacktestRange | null,
): Promise<string> {
  // Compact tuple encoding keeps QR code small and effortless to scan on mobile cameras
  const compact = {
    v: 1,
    c: config.sharedCash,
    f: config.cashFloor,
    s: config.stocks.map((s) => {
      const cleanCustom = sanitizeCustomBuyLevels(s.customBuyLevels);
      const tuple: unknown[] = [
        s.code,
        s.market,
        s.name,
        s.baseShares,
        s.unitShares,
        s.tShares,
        s.tAvgCost,
        s.tier,
        s.lockedHigh,
        s.expectedAnnualDiv ?? null,
        s.divsPerYear ?? null,
        s.baseCostPrice ?? null,
        s.priorDivReceived ?? 0,
        s.priorTPnl ?? 0,
      ];
      if (cleanCustom) {
        tuple.push(cleanCustom);
      }
      return tuple;
    }),
    p: config.params,
    b: backtestRange ? [backtestRange.startDate, backtestRange.endDate] : null,
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(compact));
  const compressed = await compressDeflateRaw(jsonBytes);
  if (compressed && compressed.length < jsonBytes.length) {
    return `${PREFIX_DEFLATE}${bytesToBase64Url(compressed)}`;
  }
  return `${PREFIX_PLAIN}${bytesToBase64Url(jsonBytes)}`;
}

/**
 * Extracts a sync token from a URL hash (e.g. `#sync=S7SYNC1:...`) or pasted full URL/token string.
 * Supports current S7SYNC* tokens as well as legacy S6SYNC* / S5SYNC* tokens for seamless upgrades.
 */
export function extractSyncToken(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (ALL_SYNC_PREFIXES.some((p) => trimmed.startsWith(p))) {
    return trimmed;
  }
  const hashIdx = trimmed.indexOf('#sync=');
  if (hashIdx >= 0) {
    const raw = decodeURIComponent(trimmed.slice(hashIdx + 6).split('&')[0]);
    if (ALL_SYNC_PREFIXES.some((p) => raw.startsWith(p))) {
      return raw;
    }
  }
  return null;
}

/**
 * Decodes either a sync token (`S7SYNC1:...` / `S7SYNC0:...`, plus legacy `S6SYNC*` / `S5SYNC*`) or full sync URL back into a validated payload.
 */
export async function decodeSyncToken(input: string): Promise<CrossDeviceSyncPayload> {
  const token = extractSyncToken(input);
  if (!token) {
    throw new Error('无法识别的同步口令（应以 S7SYNC1: 或 S7SYNC0: 开头）');
  }
  let jsonBytes: Uint8Array;
  const matchedDeflate = DEFLATE_PREFIXES.find((p) => token.startsWith(p));
  if (matchedDeflate) {
    const compressed = base64UrlToBytes(token.slice(matchedDeflate.length));
    jsonBytes = await decompressDeflateRaw(compressed);
  } else {
    const matchedPlain = ALL_SYNC_PREFIXES.find((p) => token.startsWith(p)) ?? PREFIX_PLAIN;
    jsonBytes = base64UrlToBytes(token.slice(matchedPlain.length));
  }
  const jsonStr = new TextDecoder().decode(jsonBytes);
  return normalizeSyncPayload(JSON.parse(jsonStr));
}

/**
 * Builds a shareable URL that opens the app directly into the sync import prompt.
 */
export function buildSyncUrl(token: string, baseHref?: string): string {
  const base = (baseHref ?? (typeof window !== 'undefined' ? window.location.href : '')).split('#')[0];
  return `${base}#sync=${encodeURIComponent(token)}`;
}
