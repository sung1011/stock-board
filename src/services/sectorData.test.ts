import { describe, expect, it } from 'vitest';
import { SHENWAN_SECTORS, THEME_SECTORS } from '../config/sectors';
import type { SectorDefinition, SectorQuote } from '../types/sector';
import {
  buildHoldingMatchesBySector,
  computeDivergingBarPct,
  parseTencentSectorQuotePayload,
  sortSectors,
  toPctSeries,
} from './sectorData';

describe('sectorData service helpers', () => {
  it('parses Tencent pt0180 sector indices and sh51 ETF quotes accurately', () => {
    const ptLine =
      'v_pt01801790="2~非银金融~01801790~1607.49~1594.45~1594.96~25691600.0000~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~~20261225150300~13.04~0.82~1619.44~1594.96~~25691600.0000~2631292.0000~0.62~11.05~~1619.44~1594.96~1.54~49257.82~63591.17~1.00~-1~-1~1.39~-21.74~0.80~-2.99~-0.86~-5.50~2200.28~1580.37~-8.05~BK-HY-1~-0.11";';
    const etfLine =
      'v_sh512480="1~半导体ETF国联安~512480~0.728~0.752~0.750~100000~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~~20261225150000~-0.024~-3.19~0.755~0.726~~100000~84895~5.33~0~~0.755~0.726~3.86~0~0~0~0~0~0.99~95988~0.737~~~~~~~~15210";';

    const defs = new Map<string, SectorDefinition>([
      ['pt01801790', SHENWAN_SECTORS[0]],
      ['sh512480', { symbol: 'sh512480', name: '半导体', category: 'theme', tag: '科技' }],
    ]);

    const parsed = parseTencentSectorQuotePayload(`${ptLine}\n${etfLine}`, defs);

    expect(parsed.pt01801790).toBeDefined();
    expect(parsed.pt01801790.name).toBe('非银金融');
    expect(parsed.pt01801790.changePct).toBeCloseTo(0.82, 2);
    expect(parsed.pt01801790.amountYi).toBeCloseTo(263.1292, 3);
    expect(parsed.pt01801790.change5d).toBeCloseTo(0.8, 2);
    expect(parsed.pt01801790.speed).toBeCloseTo(-0.11, 2);

    // ETF must keep custom concise name and NOT misinterpret parts[51] (avgPrice) as change5d
    expect(parsed.sh512480).toBeDefined();
    expect(parsed.sh512480.name).toBe('半导体');
    expect(parsed.sh512480.changePct).toBeCloseTo(-3.19, 2);
    expect(parsed.sh512480.amountYi).toBeCloseTo(8.4895, 3);
    expect(parsed.sh512480.change5d).toBeNull();
    expect(parsed.sh512480.speed).toBeNull();
  });

  it('converts intraday prices into percentage series anchored on prevClose', () => {
    const pts = toPctSeries(
      [
        { time: 1, date: '2026-12-25', hhmm: '09:30', price: 101, volume: 100 },
        { time: 2, date: '2026-12-25', hhmm: '09:31', price: 98.5, volume: 120 },
      ],
      100,
    );
    expect(pts[0].pct).toBeCloseTo(1.0, 4);
    expect(pts[1].pct).toBeCloseTo(-1.5, 4);
  });

  it('sorts sectors across gain, loss, 5D, speed, and turnover modes', () => {
    const make = (symbol: string, changePct: number, change5d: number | null, speed: number | null, amountYi: number): SectorQuote => ({
      symbol,
      name: symbol,
      category: 'shenwan',
      price: 1000,
      prevClose: 1000,
      open: 1000,
      high: 1010,
      low: 990,
      change: 0,
      changePct,
      amountYi,
      turnoverRate: 1,
      volRatio: 1,
      change5d,
      change20d: null,
      changeYtd: null,
      speed,
      timestamp: '',
      tradeDate: '',
    });

    const sample = [
      make('a', 0.82, 0.8, -0.11, 260),
      make('b', -3.89, -9.54, 0.25, 2600),
      make('c', 0.75, 2.47, -0.12, 274),
    ];

    expect(sortSectors(sample, 'changePct').map((s) => s.symbol)).toEqual(['a', 'c', 'b']);
    expect(sortSectors(sample, 'changePctAsc').map((s) => s.symbol)).toEqual(['b', 'c', 'a']);
    expect(sortSectors(sample, 'change5d').map((s) => s.symbol)).toEqual(['c', 'a', 'b']);
    expect(sortSectors(sample, 'speed').map((s) => s.symbol)).toEqual(['b', 'a', 'c']);
    expect(sortSectors(sample, 'amountYi').map((s) => s.symbol)).toEqual(['b', 'c', 'a']);
  });

  it('scales diverging magnitude bars and auto-matches user holdings to Shenwan & theme sectors', () => {
    expect(computeDivergingBarPct(2.84, 2.84)).toBe(100);
    expect(computeDivergingBarPct(-1.42, 2.84)).toBe(50);
    expect(computeDivergingBarPct(0, 2.84)).toBe(0);

    const matches = buildHoldingMatchesBySector(
      [...SHENWAN_SECTORS, ...THEME_SECTORS],
      [
        { code: '601318', name: '中国平安' },
        { code: '600036', name: '招商银行' },
      ],
    );
    expect(matches.pt01801790?.map((h) => h.name)).toContain('中国平安');
    expect(matches.pt01801780?.map((h) => h.name)).toContain('招商银行');
    expect(matches.sh000922?.map((h) => h.name)).toEqual(['中国平安', '招商银行']);
  });
});
