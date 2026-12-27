import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Compass,
  History,
  LineChart,
  Radar,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {
  RADAR_WEIGHT_PROFILES,
  buildValueRadarReport,
  computeCashAllocationPlan,
  type RadarWeightProfile,
  type ValueRadarItem,
} from '../engine/valueRadar';
import type {
  PortfolioReserveSummary,
  StockAnalysis,
  StrategyParams,
} from '../types/stock';

interface ValueRadarBoardProps {
  analyses: StockAnalysis[];
  params: StrategyParams;
  sharedCash: number;
  portfolioReserve: PortfolioReserveSummary;
  onJumpStock: (code: string) => void;
  onOpenBacktest: (code: string) => void;
  onOpenSandbox: (code: string) => void;
}

type SortKey = 'score' | 'dy' | 'spread' | 'temp' | 'buyDist' | 'divIncome';

const SERIES_COLORS = [
  '#c81e1e', // Crimson
  '#1d4ed8', // Royal Blue
  '#0f766e', // Deep Teal
  '#b45309', // Warm Amber
  '#7c3aed', // Violet
  '#0891b2', // Cyan
  '#be185d', // Rose
  '#475569', // Slate
];

const RADAR_AXES: Array<{
  key: keyof ValueRadarItem['axes'];
  label: string;
}> = [
  { key: 'yieldScore', label: '股息率' },
  { key: 'spreadScore', label: '股债利差' },
  { key: 'valuationScore', label: '估值低温' },
  { key: 'proximityScore', label: '买点贴近' },
  { key: 'macroSafetyScore', label: 'R4 空间' },
];

function fmtWan(rmb: number): string {
  return `${(rmb / 10000).toFixed(2)}万`;
}

function getTierBadgeClass(tier: ValueRadarItem['tier']): string {
  switch (tier) {
    case 'excellent':
      return 'badge-r4-buy';
    case 'good':
      return 'badge-sell-soft';
    case 'neutral':
      return 'badge-neutral';
    case 'expensive':
      return 'badge-r4-sell';
  }
}

function getActionBadgeClass(tone: ValueRadarItem['actionTone']): string {
  switch (tone) {
    case 'buy':
      return 'badge-buy-soft';
    case 'sell':
      return 'badge-sell-soft';
    case 'r4_buy':
      return 'badge-r4-buy';
    case 'r4_sell':
      return 'badge-r4-sell';
    case 'neutral':
      return 'badge-neutral';
  }
}

interface SpiderRadarSvgProps {
  items: ValueRadarItem[];
  activeCode: string | null;
  onSelectCode: (code: string | null) => void;
}

function SpiderRadarSvg({ items, activeCode, onSelectCode }: SpiderRadarSvgProps) {
  const size = 300;
  const cx = 150;
  const cy = 154;
  const radius = 104;
  const rings = [25, 50, 75, 100];

  const getPoint = (axisIdx: number, score: number): [number, number] => {
    const angle = -Math.PI / 2 + (axisIdx * 2 * Math.PI) / RADAR_AXES.length;
    const r = (Math.max(0, Math.min(100, score)) / 100) * radius;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const activeItem = items.find((it) => it.code === activeCode) ?? items[0] ?? null;

  return (
    <div className="radar-chart-card panel">
      <div className="panel-header">
        <h3 className="panel-title">
          <Radar size={15} />
          五维性价比雷达叠图
        </h3>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>面积越大 = 综合性价比越高</span>
      </div>

      <div className="radar-svg-wrap">
        <svg
          id="radar-overlay-svg"
          viewBox={`0 0 ${size} ${size}`}
          className="radar-spider-svg"
          role="img"
          aria-label="持仓五维性价比雷达叠图"
        >
          {/* Concentric pentagon grid rings */}
          {rings.map((lvl) => {
            const pts = RADAR_AXES.map((_, idx) => getPoint(idx, lvl))
              .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
              .join(' ');
            return (
              <polygon
                key={lvl}
                points={pts}
                fill="none"
                stroke="var(--border-hairline)"
                strokeWidth={lvl === 100 ? 1.2 : 1}
                strokeDasharray={lvl === 50 ? '3 2' : undefined}
              />
            );
          })}

          {/* Axis spokes and labels */}
          {RADAR_AXES.map((ax, idx) => {
            const [x2, y2] = getPoint(idx, 100);
            const [lx, ly] = getPoint(idx, idx === 0 ? 123 : 120);
            return (
              <g key={ax.key}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={x2.toFixed(1)}
                  y2={y2.toFixed(1)}
                  stroke="var(--border-hairline)"
                  strokeWidth="1"
                />
                <text
                  x={lx.toFixed(1)}
                  y={(ly + (idx === 0 ? -1 : 3)).toFixed(1)}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  fill="var(--text-secondary)"
                >
                  {ax.label}
                </text>
              </g>
            );
          })}

          {/* Ring scale ticks (positioned slightly right inside top spoke for zero overlap) */}
          {[50, 100].map((lvl) => (
            <text
              key={`tick-${lvl}`}
              x={cx + 6}
              y={(cy - (lvl / 100) * radius + 11).toFixed(1)}
              fontSize="9"
              fill="var(--text-faint)"
              className="mono"
            >
              {lvl}
            </text>
          ))}

          {/* Overlaid holding polygons (draw highlighted one last so it sits on top) */}
          {[...items]
            .sort((a, b) => {
              const aAct = activeItem?.code === a.code ? 1 : 0;
              const bAct = activeItem?.code === b.code ? 1 : 0;
              return aAct - bAct;
            })
            .map((item) => {
              const origIdx = items.findIndex((x) => x.code === item.code);
              const color = SERIES_COLORS[origIdx % SERIES_COLORS.length];
              const isFocus = activeItem?.code === item.code;
              const pts = RADAR_AXES.map((ax, idx) => getPoint(idx, item.axes[ax.key]));
              const polyStr = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
              return (
                <g
                  key={item.code}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectCode(item.code)}
                >
                  <polygon
                    points={polyStr}
                    fill={color}
                    fillOpacity={isFocus ? 0.22 : 0.08}
                    stroke={color}
                    strokeWidth={isFocus ? 2.4 : 1.3}
                    strokeOpacity={isFocus ? 0.95 : 0.55}
                    strokeLinejoin="round"
                  />
                  {isFocus &&
                    pts.map(([x, y], idx) => (
                      <circle
                        key={`${item.code}-v-${idx}`}
                        cx={x.toFixed(1)}
                        cy={y.toFixed(1)}
                        r="3.4"
                        fill={color}
                        stroke="var(--bg-surface)"
                        strokeWidth="1.2"
                      />
                    ))}
                </g>
              );
            })}
        </svg>
      </div>

      {/* Interactive holding legend pills + focused 5-axis numeric readout */}
      <div className="radar-legend-wrap">
        <div className="radar-legend-pills">
          {items.map((item, idx) => {
            const color = SERIES_COLORS[idx % SERIES_COLORS.length];
            const isFocus = activeItem?.code === item.code;
            return (
              <button
                key={item.code}
                type="button"
                className={`radar-legend-btn ${isFocus ? 'active' : ''}`}
                onClick={() => onSelectCode(item.code)}
              >
                <span className="radar-dot" style={{ background: color }} />
                <span>
                  #{item.rank} {item.name}
                </span>
                <strong className="mono">{item.totalScore.toFixed(1)}</strong>
              </button>
            );
          })}
        </div>

        {activeItem && (
          <div className="radar-focus-strip mono">
            <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
              {activeItem.name} 分项：
            </span>
            <span>股息 {activeItem.axes.yieldScore.toFixed(0)}</span>
            <span>利差 {activeItem.axes.spreadScore.toFixed(0)}</span>
            <span>低温 {activeItem.axes.valuationScore.toFixed(0)}</span>
            <span>贴近 {activeItem.axes.proximityScore.toFixed(0)}</span>
            <span>R4 {activeItem.axes.macroSafetyScore.toFixed(0)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

interface QuadrantMapSvgProps {
  items: ValueRadarItem[];
  params: StrategyParams;
  activeCode: string | null;
  onSelectCode: (code: string | null) => void;
}

function QuadrantMapSvg({ items, params, activeCode, onSelectCode }: QuadrantMapSvgProps) {
  const width = 460;
  const height = 286;
  const padL = 44;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const dySell = params.dyR4Sell * 100;
  const dyGate = params.dyGateDeep * 100;
  const dyBuy = params.dyR4Buy * 100;

  const { minDy, maxDy, maxPosVal } = useMemo(() => {
    let lo = Math.min(2.2, dySell - 0.8);
    let hi = Math.max(6.2, dyBuy + 1.0);
    let maxVal = 1;
    for (const it of items) {
      lo = Math.min(lo, it.dyPct - 0.5);
      hi = Math.max(hi, it.dyPct + 0.6);
      if (it.positionValue > maxVal) maxVal = it.positionValue;
    }
    return { minDy: Math.max(0, lo), maxDy: hi, maxPosVal: maxVal };
  }, [items, dySell, dyBuy]);

  // X: valTemp 0 (left = cold/cheap) -> 100 (right = hot/expensive)
  const toX = (temp: number) => padL + (Math.max(0, Math.min(100, temp)) / 100) * plotW;
  const toY = (dy: number) =>
    padT + ((maxDy - Math.max(minDy, Math.min(maxDy, dy))) / Math.max(0.5, maxDy - minDy)) * plotH;

  const yBuy = toY(dyBuy);
  const ySell = toY(dySell);
  const xCold = toX(45);

  const activeItem = items.find((it) => it.code === activeCode) ?? items[0] ?? null;

  return (
    <div className="radar-chart-card panel">
      <div className="panel-header">
        <h3 className="panel-title">
          <Sparkles size={15} />
          估值温度 × 股息率象限图
        </h3>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>越靠左上角越便宜高息 · 气泡=持仓市值</span>
      </div>

      <div className="radar-svg-wrap">
        <svg
          id="radar-quadrant-svg"
          viewBox={`0 0 ${width} ${height}`}
          className="radar-quadrant-svg"
          role="img"
          aria-label="估值温度与股息率性价比象限图"
        >
          {/* Shaded top-left Golden Value Zone (Cold temp <= 45° & DY >= R4 Buy) */}
          <rect
            x={padL}
            y={padT}
            width={Math.max(0, xCold - padL)}
            height={Math.max(0, yBuy - padT)}
            fill="var(--r4-buy-bg)"
            opacity="0.85"
          />
          <text
            x={padL + 6}
            y={padT + 13}
            fontSize="10"
            fontWeight="700"
            fill="var(--r4-buy-color)"
          >
            黄金性价比区（低温+高息）
          </text>

          {/* Shaded bottom overheated zone (DY < R4 Sell) */}
          <rect
            x={padL}
            y={ySell}
            width={plotW}
            height={Math.max(0, height - padB - ySell)}
            fill="var(--r4-sell-bg)"
            opacity="0.7"
          />
          <text
            x={width - padR - 6}
            y={height - padB - 6}
            textAnchor="end"
            fontSize="10"
            fontWeight="600"
            fill="var(--r4-sell-color)"
          >
            R4 过热警戒区（DY &lt; {dySell.toFixed(1)}%）
          </text>

          {/* Vertical gridlines for Valuation Temperature */}
          {[0, 25, 50, 75, 100].map((t) => {
            const x = toX(t);
            return (
              <g key={`x-${t}`}>
                <line
                  x1={x.toFixed(1)}
                  y1={padT}
                  x2={x.toFixed(1)}
                  y2={height - padB}
                  stroke="var(--border-hairline)"
                  strokeWidth="1"
                />
                <text
                  x={x.toFixed(1)}
                  y={height - padB + 14}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--text-muted)"
                  className="mono"
                >
                  {t}°
                </text>
              </g>
            );
          })}

          {/* Horizontal R4 & Gate Threshold Lines */}
          {[
            { v: dyBuy, label: `${dyBuy.toFixed(1)}% 黄金坑`, color: 'var(--r4-buy-color)' },
            { v: dyGate, label: `${dyGate.toFixed(1)}% 门控`, color: 'var(--border-strong)' },
            { v: dySell, label: `${dySell.toFixed(1)}% 过热`, color: 'var(--r4-sell-color)' },
          ].map((line) => {
            const y = toY(line.v);
            return (
              <g key={line.label}>
                <line
                  x1={padL}
                  y1={y.toFixed(1)}
                  x2={width - padR}
                  y2={y.toFixed(1)}
                  stroke={line.color}
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
                <text
                  x={padL - 5}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="9.5"
                  fill={line.color === 'var(--border-strong)' ? 'var(--text-muted)' : line.color}
                  className="mono"
                >
                  {line.v.toFixed(1)}%
                </text>
              </g>
            );
          })}

          {/* Plot each holding as an interactive sized bubble */}
          {items.map((item, idx) => {
            const color = SERIES_COLORS[idx % SERIES_COLORS.length];
            const isFocus = activeItem?.code === item.code;
            const effTemp = item.valTemp ?? 100 - item.axes.valuationScore;
            const cx = toX(effTemp);
            const cy = toY(item.dyPct);
            const r = 8 + Math.sqrt(Math.max(0.05, item.positionValue / maxPosVal)) * 10;
            const labelRight = cx < padL + plotW * 0.65;

            return (
              <g
                key={item.code}
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectCode(item.code)}
              >
                <circle
                  cx={cx.toFixed(1)}
                  cy={cy.toFixed(1)}
                  r={isFocus ? r + 2 : r}
                  fill={color}
                  fillOpacity={isFocus ? 0.34 : 0.18}
                  stroke={color}
                  strokeWidth={isFocus ? 2.4 : 1.5}
                />
                <text
                  x={(cx + (labelRight ? r + 5 : -(r + 5))).toFixed(1)}
                  y={(cy + 3.5).toFixed(1)}
                  textAnchor={labelRight ? 'start' : 'end'}
                  fontSize="11"
                  fontWeight={isFocus ? '700' : '600'}
                  fill="var(--text-primary)"
                >
                  #{item.rank} {item.name} ({item.dyPct.toFixed(2)}%)
                </text>
              </g>
            );
          })}

          {/* X-axis footer title */}
          <text
            x={padL + plotW / 2}
            y={height - 4}
            textAnchor="middle"
            fontSize="10"
            fill="var(--text-muted)"
          >
            ← 历史低温便宜　　综合估值温度 (PB + 股息率分位)　　历史高温偏贵 →
          </text>
        </svg>
      </div>

      {activeItem && (
        <div className="radar-legend-wrap">
          <div className="radar-focus-strip mono">
            <strong style={{ color: 'var(--text-primary)' }}>{activeItem.name}</strong>
            <span>DY {activeItem.dyPct.toFixed(2)}%</span>
            <span>
              利差{' '}
              {activeItem.dividendSpread !== null
                ? `${activeItem.dividendSpread >= 0 ? '+' : ''}${activeItem.dividendSpread.toFixed(2)}%`
                : '--'}
            </span>
            <span>温度 {activeItem.valTemp !== null ? `${activeItem.valTemp.toFixed(0)}°` : '--'}</span>
            <span>PB {activeItem.pb !== null ? activeItem.pb.toFixed(2) : '--'}</span>
            <span>市值 {fmtWan(activeItem.positionValue)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function ValueRadarBoard({
  analyses,
  params,
  sharedCash,
  portfolioReserve,
  onJumpStock,
  onOpenBacktest,
  onOpenSandbox,
}: ValueRadarBoardProps) {
  const [profile, setProfile] = useState<RadarWeightProfile>('balanced');
  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [budgetWan, setBudgetWan] = useState<number>(() => {
    const availWan = Math.floor(portfolioReserve.availableR4Cash / 10000);
    return Math.max(5, Math.min(20, availWan > 0 ? availWan : 10));
  });

  const report = useMemo(
    () => buildValueRadarReport(analyses, params, sharedCash, portfolioReserve, profile),
    [analyses, params, sharedCash, portfolioReserve, profile],
  );

  const analysesByCode = useMemo(() => {
    const map: Record<string, StockAnalysis> = {};
    for (const a of analyses) map[a.position.code] = a;
    return map;
  }, [analyses]);

  const sortedItems = useMemo(() => {
    const arr = [...report.items];
    switch (sortKey) {
      case 'score':
        return arr.sort((a, b) => b.totalScore - a.totalScore);
      case 'dy':
        return arr.sort((a, b) => b.dyPct - a.dyPct);
      case 'spread':
        return arr.sort((a, b) => (b.dividendSpread ?? -99) - (a.dividendSpread ?? -99));
      case 'temp':
        return arr.sort((a, b) => (a.valTemp ?? 999) - (b.valTemp ?? 999));
      case 'buyDist':
        return arr.sort(
          (a, b) => (a.nextBuyDistancePct ?? 999) - (b.nextBuyDistancePct ?? 999),
        );
      case 'divIncome':
        return arr.sort((a, b) => b.annualDivIncome - a.annualDivIncome);
    }
  }, [report.items, sortKey]);

  const allocPlan = useMemo(
    () => computeCashAllocationPlan(report.items, budgetWan * 10000, analysesByCode),
    [report.items, budgetWan, analysesByCode],
  );

  if (analyses.length === 0) {
    return (
      <main className="empty-state">
        <div>暂无已加载的持仓数据，请等待行情同步完成。</div>
      </main>
    );
  }

  const profileMeta = RADAR_WEIGHT_PROFILES[profile];

  return (
    <main id="value-radar-board" className="workspace grid-view">
      {/* 1. Top Priority Callout & Scoring Weight Switcher */}
      <section className="panel radar-hero-panel" aria-label="性价比排位总览">
        <div className="radar-hero-top">
          <div className="radar-hero-main">
            <div className="radar-hero-eyebrow">
              <Radar size={15} />
              <span>持仓横向性价比排位雷达 · 共享现金池指路</span>
            </div>
            <h2 id="radar-headline" className="radar-hero-title">
              {report.headline}
            </h2>
            <p className="radar-hero-sub">{report.subHeadline}</p>
          </div>

          <div className="radar-hero-kpis mono">
            <div className="kpi-chip">
              <span className="kpi-label">组合加权股息率</span>
              <span className="kpi-val" style={{ color: 'var(--r4-buy-color)' }}>
                {report.portfolioWeightedDyPct.toFixed(2)}%
              </span>
            </div>
            <div className="kpi-chip">
              <span className="kpi-label">持仓预计年息</span>
              <span className="kpi-val">{fmtWan(report.totalAnnualDivIncome)}</span>
            </div>
            <div className="kpi-chip">
              <span className="kpi-label">R4 富余现金</span>
              <span className="kpi-val">{fmtWan(report.availableR4Cash)}</span>
            </div>
            <div className="kpi-chip">
              <span className="kpi-label">持仓平均分</span>
              <span className="kpi-val">{report.avgScore.toFixed(1)}</span>
            </div>
          </div>
        </div>

        <div className="radar-profile-bar">
          <div className="rolling-control-group">
            <span className="rolling-control-label">打分偏好</span>
            <div className="segmented" role="tablist" aria-label="性价比打分权重模板">
              {(Object.keys(RADAR_WEIGHT_PROFILES) as RadarWeightProfile[]).map((key) => (
                <button
                  key={key}
                  id={`btn-radar-profile-${key}`}
                  type="button"
                  role="tab"
                  aria-selected={profile === key}
                  className={`seg-btn ${profile === key ? 'active' : ''}`}
                  onClick={() => setProfile(key)}
                >
                  {RADAR_WEIGHT_PROFILES[key].label}
                </button>
              ))}
            </div>
          </div>
          <span className="radar-weight-formula mono">{profileMeta.desc}</span>
        </div>
      </section>

      {/* 2. Side-by-Side 5-Axis Spider Radar + Valuation-Yield Quadrant Map */}
      <section className="radar-visual-grid">
        <SpiderRadarSvg
          items={report.items}
          activeCode={activeCode}
          onSelectCode={setActiveCode}
        />
        <QuadrantMapSvg
          items={report.items}
          params={params}
          activeCode={activeCode}
          onSelectCode={setActiveCode}
        />
      </section>

      {/* 3. Full Sortable Horizontal Ranking Leaderboard */}
      <section className="panel" aria-label="全持仓性价比排位榜">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h3 className="panel-title">
            全持仓横向排位与行动清单
            <span className="badge badge-neutral mono">共 {report.items.length} 只</span>
          </h3>
          <div className="bt-filter-pills">
            <span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <ArrowUpDown size={11} />
              排序:
            </span>
            {(
              [
                ['score', '综合分'],
                ['dy', '股息率'],
                ['spread', '股债利差'],
                ['temp', '估值低温'],
                ['buyDist', '最接近买档'],
                ['divIncome', '年分红'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                id={`btn-radar-sort-${key}`}
                type="button"
                className={`sector-mini-action ${sortKey === key ? 'active' : ''}`}
                onClick={() => setSortKey(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="radar-table-wrap">
          <table id="radar-ranking-table" className="bt-table">
            <thead>
              <tr>
                <th>排位 & 标的</th>
                <th style={{ minWidth: 142 }}>综合性价比分</th>
                <th>股息率 / 利差</th>
                <th>估值温度 & PB</th>
                <th>下一买档 & 贴近度</th>
                <th>仓位 / 预计年息</th>
                <th>行动建议</th>
                <th style={{ textAlign: 'right' }}>直达</th>
              </tr>
            </thead>
            <tbody>
              {sortedItems.map((item) => {
                const origIdx = report.items.findIndex((x) => x.code === item.code);
                const color = SERIES_COLORS[origIdx % SERIES_COLORS.length];
                return (
                  <tr
                    key={item.code}
                    className={activeCode === item.code ? 'radar-row-active' : ''}
                    onMouseEnter={() => setActiveCode(item.code)}
                  >
                    <td>
                      <div className="radar-stock-cell">
                        <span
                          className={`radar-rank-badge mono ${item.rank === 1 ? 'top1' : ''}`}
                        >
                          #{item.rank}
                        </span>
                        <span className="radar-dot" style={{ background: color }} />
                        <div>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                            {item.name}{' '}
                            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
                              {item.code}
                            </span>
                          </div>
                          <div className="mono" style={{ fontSize: 11 }}>
                            {item.price.toFixed(2)}{' '}
                            <span className={item.changePct >= 0 ? 'up' : 'down'}>
                              ({item.changePct >= 0 ? '+' : ''}
                              {item.changePct.toFixed(2)}%)
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div className="radar-score-cell">
                        <div className="radar-score-top mono">
                          <strong>{item.totalScore.toFixed(1)}</strong>
                          <span className={`badge ${getTierBadgeClass(item.tier)}`}>
                            {item.tierLabel}
                          </span>
                        </div>
                        <div className="rolling-tier-track">
                          <div
                            className="rolling-tier-fill"
                            style={{
                              width: `${Math.min(100, item.totalScore)}%`,
                              background: color,
                            }}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="mono">
                      <div style={{ fontWeight: 700, color: 'var(--r4-buy-color)' }}>
                        DY {item.dyPct.toFixed(2)}%
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        利差{' '}
                        {item.dividendSpread !== null
                          ? `${item.dividendSpread >= 0 ? '+' : ''}${item.dividendSpread.toFixed(2)}%`
                          : '--'}
                      </div>
                    </td>

                    <td className="mono">
                      <div style={{ fontWeight: 600 }}>
                        {item.valTemp !== null ? `${item.valTemp.toFixed(0)}°` : '--'}
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', marginLeft: 4 }}>
                          {item.valTemp !== null
                            ? item.valTemp <= 35
                              ? '偏冷'
                              : item.valTemp >= 70
                                ? '偏热'
                                : '中性'
                            : ''}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        PB {item.pb !== null ? item.pb.toFixed(2) : '--'}
                        {item.pbPct !== null ? ` (${item.pbPct.toFixed(0)}%分位)` : ''}
                      </div>
                    </td>

                    <td className="mono">
                      {item.nextBuyTier !== null && item.nextBuyPrice !== null ? (
                        <>
                          <div style={{ fontWeight: 600, color: item.nextBuyTriggered ? 'var(--buy-color)' : 'var(--text-primary)' }}>
                            B-L{item.nextBuyTier} {item.nextBuyPrice.toFixed(2)}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {item.nextBuyTriggered
                              ? '已触发'
                              : `差 -${item.nextBuyDistancePct?.toFixed(1)}%`}
                            {item.nextBuyAmount !== null ? ` · ${fmtWan(item.nextBuyAmount)}` : ''}
                          </div>
                        </>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>
                          {item.currentTier >= 4 ? '已满 L4' : 'L3/L4 门控'}
                        </span>
                      )}
                    </td>

                    <td className="mono">
                      <div>
                        底仓 {item.baseWeightPct.toFixed(1)}%
                        {item.tShares > 0 ? ` · T${item.tShares}` : ''}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--r4-buy-color)' }}>
                        年息 {fmtWan(item.annualDivIncome)}
                      </div>
                    </td>

                    <td>
                      <span
                        className={`badge ${getActionBadgeClass(item.actionTone)}`}
                        title={item.actionReason}
                      >
                        {item.actionTag}
                      </span>
                    </td>

                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div className="radar-row-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          title={`跳转精看 ${item.name} K线与策略面板`}
                          onClick={() => onJumpStock(item.code)}
                        >
                          <LineChart size={12} />
                          精看
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          title={`打开 ${item.name} 回测与滚动体检`}
                          onClick={() => onOpenBacktest(item.code)}
                        >
                          <History size={12} />
                          回测
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          title={`打开 ${item.name} 情景沙盘推演`}
                          onClick={() => onOpenSandbox(item.code)}
                        >
                          <Compass size={12} />
                          沙盘
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Smart Incremental Cash Allocator */}
      <section id="radar-allocator-card" className="panel" aria-label="新增资金分配模拟">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <h3 className="panel-title">
            <Wallet size={15} />
            新增/闲置现金 · 性价比分配模拟器
          </h3>

          <div className="radar-alloc-controls">
            <label className="sandbox-cash-inline" style={{ marginLeft: 0 }}>
              <span className="rolling-control-label">计划投入(万)</span>
              <input
                id="inp-radar-budget"
                type="number"
                className="input mono"
                min={1}
                step={1}
                value={budgetWan}
                onChange={(e) => setBudgetWan(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
            <div className="bt-filter-pills">
              {[5, 10, 20].map((w) => (
                <button
                  key={w}
                  type="button"
                  className={`sector-mini-action ${budgetWan === w ? 'active' : ''}`}
                  onClick={() => setBudgetWan(w)}
                >
                  {w}万
                </button>
              ))}
              {report.availableR4Cash >= 10000 && (
                <button
                  type="button"
                  className="sector-mini-action"
                  onClick={() => setBudgetWan(Number((report.availableR4Cash / 10000).toFixed(1)))}
                >
                  全部R4富余({(report.availableR4Cash / 10000).toFixed(1)}万)
                </button>
              )}
            </div>
          </div>
        </div>

        <div style={{ padding: '10px 14px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="pbt-roster-strip">{allocPlan.summary}</div>

          {allocPlan.slices.length > 0 && (
            <div className="radar-alloc-grid">
              {allocPlan.slices.map((s) => (
                <div key={s.code} className="radar-alloc-item">
                  <div className="radar-alloc-head">
                    <span>
                      <strong style={{ color: 'var(--text-primary)' }}>
                        #{s.rank} {s.name}
                      </strong>{' '}
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {s.code}
                      </span>
                    </span>
                    <span className="badge badge-r4-buy mono">占 {s.weightSharePct.toFixed(0)}%</span>
                  </div>
                  <div className="radar-alloc-nums mono">
                    <strong>{fmtWan(s.suggestedRmb)}</strong>
                    <span>
                      约 {s.suggestedShares} 股（{s.unitGrids} 格）
                    </span>
                    <span style={{ color: 'var(--r4-buy-color)' }}>
                      +年息 {Math.round(s.expectedAnnualDivAdded).toLocaleString('zh-CN')}元
                    </span>
                  </div>
                  <div className="radar-alloc-note">{s.note}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
