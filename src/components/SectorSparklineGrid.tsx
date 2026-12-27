import { ChevronDown, ChevronUp, ArrowUpRight } from 'lucide-react';
import { SECTOR_LINE_PALETTE } from '../config/sectors';
import type {
  SectorIntradayPoint,
  SectorIntradaySeries,
  SectorQuote,
  SectorSortKey,
} from '../types/sector';
import type { StockPosition } from '../types/stock';

interface SectorSparklineGridProps {
  sectors: SectorQuote[];
  intradayMap: Record<string, SectorIntradaySeries>;
  selectedSymbols: string[];
  primarySymbol: string | null;
  sortKey: SectorSortKey;
  mode: 'intraday' | 'intraday5d';
  expanded: boolean;
  onToggleExpand: () => void;
  holdingMatches: Record<string, Array<Pick<StockPosition, 'code' | 'name'>>>;
  onCardClick: (symbol: string) => void;
  onJumpHolding: (code: string) => void;
}

function fmtAmountYi(yi: number): string {
  if (!Number.isFinite(yi) || yi <= 0) return '--';
  if (yi >= 100) return `${Math.round(yi)}亿`;
  if (yi >= 10) return `${yi.toFixed(1)}亿`;
  return `${yi.toFixed(2)}亿`;
}

function getSectionHeading(sortKey: SectorSortKey, count: number): string {
  switch (sortKey) {
    case 'changePct':
      return `领涨 Top ${count} 板块分时缩略墙`;
    case 'changePctAsc':
      return `领跌 Top ${count} 板块分时缩略墙`;
    case 'change5d':
      return `5日强势 Top ${count} 板块分时墙`;
    case 'speed':
      return `涨速靠前 Top ${count} 板块分时墙`;
    case 'amountYi':
      return `成交活跃 Top ${count} 板块分时墙`;
  }
}

interface MiniSvgSparklineProps {
  symbol: string;
  points: SectorIntradayPoint[];
  isPositive: boolean;
}

function MiniSvgSparkline({ symbol, points, isPositive }: MiniSvgSparklineProps) {
  const width = 220;
  const height = 56;
  const padX = 2;
  const padY = 5;

  if (points.length < 2) {
    return (
      <div className="spark-placeholder">
        <span>分时加载中...</span>
      </div>
    );
  }

  let minV = 0;
  let maxV = 0;
  for (const p of points) {
    if (p.pct < minV) minV = p.pct;
    if (p.pct > maxV) maxV = p.pct;
  }
  const span = Math.max(0.25, maxV - minV);
  const lo = minV - span * 0.08;
  const hi = maxV + span * 0.08;
  const range = hi - lo;

  const toX = (i: number) => padX + (i / (points.length - 1)) * (width - padX * 2);
  const toY = (v: number) => padY + ((hi - v) / range) * (height - padY * 2);

  // Downsample gently if 5D has 1200+ points so SVG stays crisp and fast
  const step = points.length > 260 ? Math.ceil(points.length / 220) : 1;
  const coords: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < points.length; i += step) {
    coords.push({ x: toX(i), y: toY(points[i].pct) });
  }
  const lastIdx = points.length - 1;
  if (lastIdx % step !== 0) {
    coords.push({ x: toX(lastIdx), y: toY(points[lastIdx].pct) });
  }

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');

  const bottomY = height - 1;
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${bottomY} L${coords[0].x.toFixed(1)},${bottomY} Z`;
  const zeroY = toY(0);
  const lastCoord = coords[coords.length - 1];
  const gradId = `spark-grad-${symbol.replace(/[^a-z0-9]/gi, '')}`;
  const strokeColor = isPositive ? 'var(--up-color)' : 'var(--down-color)';

  return (
    <svg
      className="spark-svg"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <line
        x1={padX}
        y1={zeroY.toFixed(1)}
        x2={width - padX}
        y2={zeroY.toFixed(1)}
        stroke="var(--border-strong)"
        strokeWidth="1"
        strokeDasharray="2.5 2.5"
      />
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={lastCoord.x.toFixed(1)} cy={lastCoord.y.toFixed(1)} r="2.6" fill={strokeColor} />
    </svg>
  );
}

export function SectorSparklineGrid({
  sectors,
  intradayMap,
  selectedSymbols,
  primarySymbol,
  sortKey,
  mode,
  expanded,
  onToggleExpand,
  holdingMatches,
  onCardClick,
  onJumpHolding,
}: SectorSparklineGridProps) {
  const displayCount = expanded ? Math.min(12, sectors.length) : Math.min(6, sectors.length);
  const visibleSectors = sectors.slice(0, displayCount);

  return (
    <div className="panel sector-spark-panel">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h3 className="panel-title">{getSectionHeading(sortKey, displayCount)}</h3>
          <span className="badge badge-neutral">
            {mode === 'intraday' ? '今日分时' : '5日分时'}
          </span>
        </div>
        {sectors.length > 6 && (
          <button
            id="btn-sector-spark-expand"
            type="button"
            className="btn btn-sm"
            onClick={onToggleExpand}
          >
            {expanded ? (
              <>
                收起 Top 6 <ChevronUp size={13} />
              </>
            ) : (
              <>
                展开 Top {Math.min(12, sectors.length)} <ChevronDown size={13} />
              </>
            )}
          </button>
        )}
      </div>

      <div className="sector-spark-grid">
        {visibleSectors.map((sector, idx) => {
          const series = intradayMap[sector.symbol];
          const points = series
            ? mode === 'intraday'
              ? series.points1d
              : series.points5d
            : [];
          const displayPct =
            mode === 'intraday5d'
              ? sector.change5d ?? series?.derivedChange5d ?? sector.changePct
              : sector.changePct;
          const isPositive = displayPct >= 0;
          const overlayIndex = selectedSymbols.indexOf(sector.symbol);
          const isOverlaid = overlayIndex >= 0;
          const isPrimary = primarySymbol === sector.symbol;
          const overlayColor = isOverlaid
            ? SECTOR_LINE_PALETTE[overlayIndex % SECTOR_LINE_PALETTE.length]
            : undefined;
          const matchedHoldings = holdingMatches[sector.symbol] ?? [];

          return (
            <div
              key={sector.symbol}
              id={`spark-card-${sector.symbol}`}
              className={`sector-spark-card ${isPrimary ? 'primary' : isOverlaid ? 'overlaid' : ''}`}
              onClick={() => onCardClick(sector.symbol)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onCardClick(sector.symbol);
                }
              }}
              title="点击将此板块加入/聚焦到上方分时对比主图"
            >
              <div className="sector-spark-top">
                <div className="sector-spark-name-wrap">
                  <span className="sector-spark-rank mono">{idx + 1}</span>
                  {overlayColor && (
                    <span
                      className="sector-legend-dot"
                      style={{ background: overlayColor, width: 7, height: 7 }}
                    />
                  )}
                  <span className="sector-spark-name">{sector.name}</span>
                </div>
                <span
                  className={`sector-spark-pct mono ${
                    displayPct > 0 ? 'up' : displayPct < 0 ? 'down' : 'flat'
                  }`}
                >
                  {displayPct >= 0 ? '+' : ''}
                  {displayPct.toFixed(2)}%
                </span>
              </div>

              <MiniSvgSparkline
                symbol={sector.symbol}
                points={points}
                isPositive={isPositive}
              />

              <div className="sector-spark-meta">
                <span className="mono">
                  成交 {fmtAmountYi(sector.amountYi)}
                  {sector.turnoverRate > 0 ? ` · 换手 ${sector.turnoverRate.toFixed(2)}%` : ''}
                </span>
                {matchedHoldings.length > 0 ? (
                  <button
                    type="button"
                    className="sector-holding-link"
                    onClick={(e) => {
                      e.stopPropagation();
                      onJumpHolding(matchedHoldings[0].code);
                    }}
                    title={`跳转精看持仓股：${matchedHoldings.map((h) => h.name).join('、')}`}
                  >
                    持仓: {matchedHoldings[0].name}
                    <ArrowUpRight size={11} />
                  </button>
                ) : sector.change5d !== null ? (
                  <span
                    className={`mono ${
                      sector.change5d > 0 ? 'up' : sector.change5d < 0 ? 'down' : 'flat'
                    }`}
                  >
                    5日 {sector.change5d >= 0 ? '+' : ''}
                    {sector.change5d.toFixed(1)}%
                  </span>
                ) : sector.tag ? (
                  <span className="sector-tag-pill">{sector.tag}</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
