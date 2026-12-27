import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Compass,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_SCENARIO_CONFIG,
  SCENARIO_PRESETS,
  runScenarioSandbox,
  type SandboxDayPoint,
  type SandboxEventKind,
  type ScenarioConfig,
  type ScenarioPathShape,
  type ScenarioPreset,
} from '../engine/scenarioSandbox';
import type { StockAnalysis, StrategyParams } from '../types/stock';

interface ScenarioSandboxModalProps {
  analyses: StockAnalysis[];
  primaryCode: string;
  params: StrategyParams;
  sharedCash: number;
  cashFloor: number;
  onClose: () => void;
}

type EventFilter = 'all' | 's5' | 'r4' | 'risk';

const PATH_SHAPES: Array<{ id: ScenarioPathShape; label: string }> = [
  { id: 'step_down', label: '阴跌阶梯' },
  { id: 'v_shape', label: '急跌V反' },
  { id: 'w_bottom', label: '双底震荡' },
  { id: 'wave', label: '箱体震荡' },
  { id: 'shock', label: '急跌冲击' },
];

const HORIZON_OPTIONS = [30, 60, 120, 180];

function fmtWan(rmb: number, signed = false): string {
  const wan = rmb / 10000;
  const prefix = signed && wan > 0 ? '+' : '';
  return `${prefix}${wan.toFixed(2)}万`;
}

function fmtSignedPct(v: number, digits = 2): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function getEventBadgeClass(kind: SandboxEventKind): string {
  switch (kind) {
    case 'B_S5':
      return 'badge-buy-soft';
    case 'S_SHALLOW':
    case 'S_KEEP1':
    case 'S_FLOOR':
      return 'badge-sell-soft';
    case 'B_R4':
    case 'DIVIDEND':
      return 'badge-r4-buy';
    case 'S_R4':
    case 'BEAR_ON':
      return 'badge-r4-sell';
    case 'SHORTFALL':
      return 'badge-buy-soft';
  }
}

function getDotColor(kind: SandboxEventKind): string {
  switch (kind) {
    case 'B_S5':
      return 'var(--buy-color)';
    case 'S_SHALLOW':
    case 'S_KEEP1':
    case 'S_FLOOR':
      return 'var(--sell-color)';
    case 'B_R4':
    case 'DIVIDEND':
      return 'var(--r4-buy-color)';
    case 'S_R4':
    case 'BEAR_ON':
      return 'var(--r4-sell-color)';
    case 'SHORTFALL':
      return '#dc2626';
  }
}

interface DualSandboxChartsProps {
  timeline: SandboxDayPoint[];
  scope: ScenarioConfig['scope'];
  primaryStartPrice: number;
  cashFloor: number;
  startCash: number;
}

function DualSandboxCharts({
  timeline,
  scope,
  primaryStartPrice,
  cashFloor,
  startCash,
}: DualSandboxChartsProps) {
  const [hoverDay, setHoverDay] = useState<number | null>(null);

  const width = 760;
  const topH = 188;
  const cashH = 112;
  const padL = 52;
  const padR = 16;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const topPlotH = topH - padT - padB;
  const cashPlotH = cashH - 12 - 20;

  const n = timeline.length;
  const maxDay = Math.max(1, n - 1);

  const topChart = useMemo(() => {
    if (n < 2) {
      return {
        minV: 0,
        maxV: 1,
        mainPath: '',
        secondaryPath: '',
        tAvgSegments: [] as string[],
        sellSegments: [] as string[],
        refY: padT + topPlotH / 2,
        yTicks: [0],
      };
    }

    let lo = Infinity;
    let hi = -Infinity;

    if (scope === 'single') {
      for (const pt of timeline) {
        lo = Math.min(lo, pt.primaryPrice);
        hi = Math.max(hi, pt.primaryPrice);
        if (pt.primaryTAvgCost !== null) {
          lo = Math.min(lo, pt.primaryTAvgCost);
          hi = Math.max(hi, pt.primaryTAvgCost);
        }
        if (pt.primarySellTarget !== null) {
          hi = Math.max(hi, pt.primarySellTarget);
        }
      }
      lo = Math.min(lo, primaryStartPrice);
      hi = Math.max(hi, primaryStartPrice);
    } else {
      lo = 0;
      hi = 0;
      for (const pt of timeline) {
        lo = Math.min(lo, pt.strategyReturnPct, pt.holdReturnPct);
        hi = Math.max(hi, pt.strategyReturnPct, pt.holdReturnPct);
      }
    }

    const span = Math.max(scope === 'single' ? primaryStartPrice * 0.06 : 3, hi - lo);
    const minV = lo - span * 0.1;
    const maxV = hi + span * 0.1;
    const range = Math.max(0.001, maxV - minV);

    const toX = (idx: number) => padL + (idx / maxDay) * plotW;
    const toY = (v: number) => padT + ((maxV - v) / range) * topPlotH;

    const mainPts: string[] = [];
    const secPts: string[] = [];
    const tAvgSegments: string[] = [];
    const sellSegments: string[] = [];
    let curAvgSeg: string[] = [];
    let curSellSeg: string[] = [];

    for (let i = 0; i < n; i++) {
      const pt = timeline[i];
      const x = toX(i).toFixed(1);
      const cmd = i === 0 ? 'M' : 'L';
      if (scope === 'single') {
        mainPts.push(`${cmd}${x},${toY(pt.primaryPrice).toFixed(1)}`);
        if (pt.primaryTAvgCost !== null) {
          curAvgSeg.push(`${curAvgSeg.length === 0 ? 'M' : 'L'}${x},${toY(pt.primaryTAvgCost).toFixed(1)}`);
        } else if (curAvgSeg.length > 0) {
          tAvgSegments.push(curAvgSeg.join(' '));
          curAvgSeg = [];
        }
        if (pt.primarySellTarget !== null) {
          curSellSeg.push(`${curSellSeg.length === 0 ? 'M' : 'L'}${x},${toY(pt.primarySellTarget).toFixed(1)}`);
        } else if (curSellSeg.length > 0) {
          sellSegments.push(curSellSeg.join(' '));
          curSellSeg = [];
        }
      } else {
        mainPts.push(`${cmd}${x},${toY(pt.strategyReturnPct).toFixed(1)}`);
        secPts.push(`${cmd}${x},${toY(pt.holdReturnPct).toFixed(1)}`);
      }
    }
    if (curAvgSeg.length > 0) tAvgSegments.push(curAvgSeg.join(' '));
    if (curSellSeg.length > 0) sellSegments.push(curSellSeg.join(' '));

    const refVal = scope === 'single' ? primaryStartPrice : 0;
    return {
      minV,
      maxV,
      mainPath: mainPts.join(' '),
      secondaryPath: secPts.join(' '),
      tAvgSegments,
      sellSegments,
      refY: toY(refVal),
      yTicks: [maxV, (maxV + minV) / 2, minV],
    };
  }, [timeline, n, maxDay, scope, primaryStartPrice, plotW, topPlotH]);

  const cashChart = useMemo(() => {
    let hi = Math.max(startCash, cashFloor * 1.15, 10000);
    let lo = 0;
    for (const pt of timeline) {
      if (pt.cash > hi) hi = pt.cash;
      if (pt.cash < lo) lo = pt.cash;
    }
    hi = hi * 1.08;
    const range = Math.max(1000, hi - lo);
    const toX = (idx: number) => padL + (idx / maxDay) * plotW;
    const toY = (v: number) => 12 + ((hi - v) / range) * cashPlotH;

    const linePts: string[] = [];
    for (let i = 0; i < n; i++) {
      const x = toX(i).toFixed(1);
      const y = toY(timeline[i].cash).toFixed(1);
      linePts.push(`${i === 0 ? 'M' : 'L'}${x},${y}`);
    }
    const baseY = toY(0).toFixed(1);
    const areaPath =
      linePts.length > 1
        ? `${linePts.join(' ')} L${toX(n - 1).toFixed(1)},${baseY} L${padL.toFixed(1)},${baseY} Z`
        : '';

    return {
      hi,
      lo,
      linePath: linePts.join(' '),
      areaPath,
      floorY: toY(cashFloor),
      yTicks: [hi, cashFloor, 0],
    };
  }, [timeline, n, maxDay, startCash, cashFloor, plotW, cashPlotH]);

  const activeIdx =
    hoverDay !== null ? Math.min(n - 1, Math.max(0, hoverDay)) : n - 1;
  const activePt = timeline[activeIdx];
  const activeX = padL + (activeIdx / maxDay) * plotW;
  const topRange = Math.max(0.001, topChart.maxV - topChart.minV);
  const topYOf = (v: number) => padT + ((topChart.maxV - v) / topRange) * topPlotH;
  const cashRange = Math.max(1000, cashChart.hi - cashChart.lo);
  const cashYOf = (v: number) => 12 + ((cashChart.hi - v) / cashRange) * cashPlotH;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const ratio = Math.min(1, Math.max(0, (relX - padL) / plotW));
    setHoverDay(Math.round(ratio * maxDay));
  };

  const eventPoints = useMemo(
    () => timeline.filter((pt) => pt.eventKind !== null && pt.eventKind !== 'BEAR_ON'),
    [timeline],
  );

  return (
    <div className="bt-equity-wrap">
      {/* Synchronized Live Legend Strip */}
      <div className="bt-equity-legend mono">
        <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
          {activePt.day === 0 ? '今日起点' : `第 ${activePt.day} 交易日`}
        </span>
        {scope === 'single' ? (
          <>
            <span>
              模拟价:{' '}
              <strong className={activePt.pricePct >= 0 ? 'up' : 'down'}>
                {activePt.primaryPrice.toFixed(2)} ({fmtSignedPct(activePt.pricePct, 1)})
              </strong>
            </span>
            <span>
              DY: <strong style={{ color: 'var(--r4-buy-color)' }}>{activePt.primaryDyPct.toFixed(2)}%</strong>
            </span>
            {activePt.primaryTAvgCost !== null && (
              <span>
                T均价: <strong style={{ color: 'var(--sell-color)' }}>{activePt.primaryTAvgCost.toFixed(2)}</strong>
              </span>
            )}
            {activePt.primarySellTarget !== null && (
              <span>
                止盈线: <strong style={{ color: 'var(--r4-sell-color)' }}>{activePt.primarySellTarget.toFixed(2)}</strong>
              </span>
            )}
          </>
        ) : (
          <>
            <span>
              情景涨跌:{' '}
              <strong className={activePt.pricePct >= 0 ? 'up' : 'down'}>
                {fmtSignedPct(activePt.pricePct, 1)}
              </strong>
            </span>
            <span>
              策略净值:{' '}
              <strong className={activePt.strategyReturnPct >= 0 ? 'up' : 'down'}>
                {fmtSignedPct(activePt.strategyReturnPct)}
              </strong>
            </span>
            <span>
              原地死拿:{' '}
              <strong className={activePt.holdReturnPct >= 0 ? 'up' : 'down'}>
                {fmtSignedPct(activePt.holdReturnPct)}
              </strong>
            </span>
          </>
        )}
        <span style={{ marginLeft: 'auto' }}>
          现金池:{' '}
          <strong style={{ color: activePt.cash < cashFloor ? 'var(--r4-sell-color)' : 'var(--r4-buy-color)' }}>
            {fmtWan(activePt.cash)}
          </strong>
        </span>
      </div>

      {/* Upper Chart: Simulated Price & T-Cost/Sell Lines (Single) OR Strategy vs Hold Return (Portfolio) */}
      <svg
        id="sandbox-path-svg"
        className="bt-equity-svg"
        style={{ height: topH }}
        viewBox={`0 0 ${width} ${topH}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverDay(null)}
      >
        {topChart.yTicks.map((tick, i) => {
          const y = topYOf(tick);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y.toFixed(1)}
                x2={width - padR}
                y2={y.toFixed(1)}
                stroke="var(--border-hairline)"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--text-muted)"
                className="mono"
              >
                {scope === 'single' ? tick.toFixed(2) : `${tick >= 0 ? '+' : ''}${tick.toFixed(1)}%`}
              </text>
            </g>
          );
        })}

        {/* Reference baseline (Current price or 0% return) */}
        <line
          x1={padL}
          y1={topChart.refY.toFixed(1)}
          x2={width - padR}
          y2={topChart.refY.toFixed(1)}
          stroke="var(--border-strong)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Portfolio mode: Hold-only dashed benchmark */}
        {scope === 'portfolio' && topChart.secondaryPath && (
          <path
            d={topChart.secondaryPath}
            fill="none"
            stroke="var(--text-muted)"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
        )}

        {/* Single mode: Diluted T-position average cost & take-profit target lines */}
        {scope === 'single' &&
          topChart.tAvgSegments.map((seg, i) => (
            <path
              key={`avg-${i}`}
              d={seg}
              fill="none"
              stroke="var(--sell-color)"
              strokeWidth="1.6"
              strokeDasharray="4 2"
            />
          ))}
        {scope === 'single' &&
          topChart.sellSegments.map((seg, i) => (
            <path
              key={`tp-${i}`}
              d={seg}
              fill="none"
              stroke="var(--r4-sell-color)"
              strokeWidth="1.4"
              strokeDasharray="2 2"
            />
          ))}

        {/* Primary path curve */}
        <path
          d={topChart.mainPath}
          fill="none"
          stroke={scope === 'single' ? 'var(--text-primary)' : 'var(--up-color)'}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />

        {/* Event trigger markers on curve */}
        {eventPoints.map((pt) => {
          const cx = padL + (pt.day / maxDay) * plotW;
          const cy = topYOf(scope === 'single' ? pt.primaryPrice : pt.strategyReturnPct);
          const color = getDotColor(pt.eventKind!);
          return (
            <g key={`evt-${pt.day}`}>
              <circle
                cx={cx.toFixed(1)}
                cy={cy.toFixed(1)}
                r={pt.eventKind === 'SHORTFALL' ? 4.8 : 3.8}
                fill={pt.eventKind === 'SHORTFALL' ? 'var(--bg-surface)' : color}
                stroke={color}
                strokeWidth={pt.eventKind === 'SHORTFALL' ? 2.2 : 1}
              />
            </g>
          );
        })}

        {/* Hover crosshair */}
        {hoverDay !== null && (
          <line
            x1={activeX.toFixed(1)}
            y1={padT}
            x2={activeX.toFixed(1)}
            y2={topH - padB}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}
        <circle
          cx={activeX.toFixed(1)}
          cy={topYOf(scope === 'single' ? activePt.primaryPrice : activePt.strategyReturnPct).toFixed(1)}
          r="4"
          fill={scope === 'single' ? 'var(--text-primary)' : 'var(--up-color)'}
        />

        {/* Compact legend hint inside top-right */}
        <text
          x={width - padR}
          y={11}
          textAnchor="end"
          fontSize="10"
          fill="var(--text-muted)"
        >
          {scope === 'single'
            ? '黑线=模拟股价 · 蓝虚=T摊薄均价 · 橙虚=止盈目标 · 红点=买入/蓝点=止盈'
            : '红线=S5-Pro×R4策略 · 灰虚=原地死拿（含分红）'}
        </text>
      </svg>

      {/* Lower Chart: Shared Cash Pool Runway + Red Floor Line */}
      <div className="sandbox-cash-subhead mono">
        <span>共享现金池余额轨迹（万元）</span>
        <span style={{ color: 'var(--r4-sell-color)' }}>
          虚线 = {(cashFloor / 10000).toFixed(0)}万红线保护（跌破切100%全卖回血）
        </span>
      </div>
      <svg
        id="sandbox-cash-svg"
        className="bt-equity-svg"
        style={{ height: cashH }}
        viewBox={`0 0 ${width} ${cashH}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverDay(null)}
      >
        {cashChart.yTicks.map((tick, i) => {
          const y = cashYOf(tick);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y.toFixed(1)}
                x2={width - padR}
                y2={y.toFixed(1)}
                stroke="var(--border-hairline)"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--text-muted)"
                className="mono"
              >
                {(tick / 10000).toFixed(0)}万
              </text>
            </g>
          );
        })}

        {/* Cash pool area fill */}
        {cashChart.areaPath && (
          <path d={cashChart.areaPath} fill="var(--r4-buy-bg)" opacity="0.8" />
        )}

        {/* 20W Hard Cash Floor Dashed Line */}
        <line
          x1={padL}
          y1={cashChart.floorY.toFixed(1)}
          x2={width - padR}
          y2={cashChart.floorY.toFixed(1)}
          stroke="var(--r4-sell-color)"
          strokeWidth="1.4"
          strokeDasharray="5 3"
        />

        {/* Cash curve */}
        <path
          d={cashChart.linePath}
          fill="none"
          stroke="var(--r4-buy-color)"
          strokeWidth="2"
          strokeLinejoin="round"
        />

        {hoverDay !== null && (
          <line
            x1={activeX.toFixed(1)}
            y1={10}
            x2={activeX.toFixed(1)}
            y2={cashH - 20}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}
        <circle
          cx={activeX.toFixed(1)}
          cy={cashYOf(activePt.cash).toFixed(1)}
          r="3.8"
          fill={activePt.cash < cashFloor ? 'var(--r4-sell-color)' : 'var(--r4-buy-color)'}
        />

        {/* X-axis day ticks */}
        <text x={padL} y={cashH - 5} fontSize="10" fill="var(--text-muted)" className="mono">
          今日 (D0)
        </text>
        <text
          x={padL + plotW / 2}
          y={cashH - 5}
          textAnchor="middle"
          fontSize="10"
          fill="var(--text-muted)"
          className="mono"
        >
          第 {Math.round(maxDay / 2)} 日
        </text>
        <text
          x={width - padR}
          y={cashH - 5}
          textAnchor="end"
          fontSize="10"
          fill="var(--text-muted)"
          className="mono"
        >
          第 {maxDay} 交易日
        </text>
      </svg>
    </div>
  );
}

export function ScenarioSandboxModal({
  analyses,
  primaryCode,
  params,
  sharedCash,
  cashFloor,
  onClose,
}: ScenarioSandboxModalProps) {
  const [config, setConfig] = useState<ScenarioConfig>(() => ({
    ...DEFAULT_SCENARIO_CONFIG,
    scope: analyses.length >= 2 ? 'single' : 'single',
  }));
  const [cashOverrideWan, setCashOverrideWan] = useState<number | null>(null);
  const [eventFilter, setEventFilter] = useState<EventFilter>('all');

  const effectiveCash =
    cashOverrideWan !== null ? Math.max(0, Math.round(cashOverrideWan * 10000)) : sharedCash;

  const result = useMemo(
    () =>
      runScenarioSandbox(
        analyses,
        primaryCode,
        params,
        effectiveCash,
        cashFloor,
        config,
      ),
    [analyses, primaryCode, params, effectiveCash, cashFloor, config],
  );

  const filteredEvents = useMemo(() => {
    if (!result) return [];
    switch (eventFilter) {
      case 'all':
        return result.events;
      case 's5':
        return result.events.filter(
          (e) =>
            e.kind === 'B_S5' ||
            e.kind === 'S_SHALLOW' ||
            e.kind === 'S_KEEP1' ||
            e.kind === 'S_FLOOR',
        );
      case 'r4':
        return result.events.filter((e) => e.kind === 'B_R4' || e.kind === 'S_R4');
      case 'risk':
        return result.events.filter(
          (e) => e.kind === 'SHORTFALL' || e.kind === 'BEAR_ON' || e.kind === 'DIVIDEND',
        );
    }
  }, [result, eventFilter]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const applyPreset = (preset: ScenarioPreset) => {
    setConfig((prev) => ({
      ...prev,
      presetId: preset.id,
      phase1Pct: preset.phase1Pct,
      phase2Pct: preset.phase2Pct,
      pathShape: preset.pathShape,
      horizonDays: preset.horizonDays,
    }));
  };

  if (!result) return null;

  const combinedEndPct =
    config.pathShape === 'wave'
      ? config.phase2Pct
      : Math.round(((1 + config.phase1Pct / 100) * (1 + config.phase2Pct / 100) - 1) * 1000) / 10;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="scenario-sandbox-modal"
        className="modal-card bt-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="未来路径情景沙盘推演器"
      >
        {/* Header with Single vs Portfolio Scope Toggle */}
        <div className="panel-header">
          <div className="bt-header-main">
            <h2 className="panel-title">
              <Compass size={15} />
              情景沙盘 ·{' '}
              {config.scope === 'portfolio'
                ? `全持仓共振 (${analyses.length}只)`
                : result.primaryName}
              {config.scope === 'single' && (
                <span
                  className="mono"
                  style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}
                >
                  {result.primaryCode}
                </span>
              )}
            </h2>

            <div className="segmented" role="tablist" aria-label="推演范围">
              <button
                id="tab-sandbox-single"
                type="button"
                role="tab"
                aria-selected={config.scope === 'single'}
                className={`seg-btn ${config.scope === 'single' ? 'active' : ''}`}
                onClick={() => setConfig((prev) => ({ ...prev, scope: 'single' }))}
              >
                个股精演
              </button>
              <button
                id="tab-sandbox-portfolio"
                type="button"
                role="tab"
                aria-selected={config.scope === 'portfolio'}
                className={`seg-btn ${config.scope === 'portfolio' ? 'active' : ''}`}
                disabled={analyses.length < 2}
                title={analyses.length < 2 ? '至少持有 2 只股票可启用全组合共振压测' : '所有持仓同步联动推演，共用同一现金池'}
                onClick={() => setConfig((prev) => ({ ...prev, scope: 'portfolio' }))}
              >
                全组合压测 ({analyses.length}股)
              </button>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-icon btn-sm"
            aria-label="关闭情景沙盘"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>

        <div className="modal-body bt-modal-body">
          {/* 1. Hero Cash-Pool Survival Verdict Banner */}
          <div
            id="sandbox-verdict-banner"
            className={`sandbox-verdict-banner verdict-${result.survivalVerdict}`}
          >
            <div className="sandbox-verdict-icon">
              {result.survivalVerdict === 'safe' ? (
                <ShieldCheck size={18} />
              ) : result.survivalVerdict === 'floor_breach' ? (
                <AlertTriangle size={18} />
              ) : (
                <AlertOctagon size={18} />
              )}
            </div>
            <div className="sandbox-verdict-text">
              {result.survivalVerdict === 'safe' ? (
                <>
                  <strong>现金池安全充裕 · 扛得住本轮推演</strong>
                  <span className="mono">
                    全程最低余额 {fmtWan(result.minCash)}（第 {result.minCashDay} 日），高于{' '}
                    {fmtWan(result.cashFloor)}红线，峰值仅动用 {fmtWan(result.peakCashUsed)}
                  </span>
                </>
              ) : result.survivalVerdict === 'floor_breach' ? (
                <>
                  <strong>触及 {(result.cashFloor / 10000).toFixed(0)} 万红线保护 · 子弹未断档</strong>
                  <span className="mono">
                    第 {result.minCashDay} 日最低余 {fmtWan(result.minCash)}（峰值占用{' '}
                    {fmtWan(result.peakCashUsed)}），L3/L4 止盈将自动切 100% 全卖回血
                  </span>
                </>
              ) : (
                <>
                  <strong>预警：现金池子弹不足 · 存在资金缺口 {fmtWan(result.cashShortfallMax)}</strong>
                  <span className="mono">
                    共有 {result.shortfallEventCount} 笔漏斗买单因现金不足无法成交（最低仅余{' '}
                    {fmtWan(result.minCash)}），建议提前增厚现金池或下调单格股数
                  </span>
                </>
              )}
            </div>
          </div>

          {/* 2. Presets + Interactive Sliders + Toggles */}
          <div className="sandbox-controls-card">
            <div className="sandbox-presets-row">
              <span className="rolling-control-label">一键情景</span>
              <div className="sandbox-preset-pills">
                {SCENARIO_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    id={`btn-preset-${p.id}`}
                    type="button"
                    className={`sandbox-preset-btn ${config.presetId === p.id ? 'active' : ''}`}
                    title={p.description}
                    onClick={() => applyPreset(p)}
                  >
                    {p.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="sandbox-sliders-grid">
              <label className="sandbox-slider-field">
                <div className="sandbox-slider-head">
                  <span>{config.pathShape === 'wave' ? '箱体震荡振幅 (±)' : '第一阶段涨跌幅'}</span>
                  <strong
                    className={`mono ${
                      config.pathShape === 'wave'
                        ? ''
                        : config.phase1Pct > 0
                          ? 'up'
                          : config.phase1Pct < 0
                            ? 'down'
                            : 'flat'
                    }`}
                  >
                    {config.pathShape === 'wave'
                      ? `±${Math.abs(config.phase1Pct)}%`
                      : fmtSignedPct(config.phase1Pct, 0)}
                  </strong>
                </div>
                <input
                  id="slider-phase1"
                  type="range"
                  min={-50}
                  max={60}
                  step={1}
                  value={config.phase1Pct}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      presetId: 'custom',
                      phase1Pct: Number(e.target.value),
                    }))
                  }
                />
              </label>

              <label className="sandbox-slider-field">
                <div className="sandbox-slider-head">
                  <span>{config.pathShape === 'wave' ? '终点漂移幅度' : '后续反弹 / 二阶段幅度'}</span>
                  <strong className="mono">
                    <span
                      className={
                        config.phase2Pct > 0 ? 'up' : config.phase2Pct < 0 ? 'down' : 'flat'
                      }
                    >
                      {config.phase2Pct === 0 ? '0%' : fmtSignedPct(config.phase2Pct, 0)}
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontWeight: 500, marginLeft: 6, fontSize: 11 }}>
                      (终点 {fmtSignedPct(combinedEndPct, 1)})
                    </span>
                  </strong>
                </div>
                <input
                  id="slider-phase2"
                  type="range"
                  min={-20}
                  max={60}
                  step={1}
                  value={config.phase2Pct}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      presetId: 'custom',
                      phase2Pct: Number(e.target.value),
                    }))
                  }
                />
              </label>
            </div>

            <div className="sandbox-meta-row">
              <div className="rolling-control-group">
                <span className="rolling-control-label">路径</span>
                <div className="segmented">
                  {PATH_SHAPES.map((sh) => (
                    <button
                      key={sh.id}
                      id={`btn-shape-${sh.id}`}
                      type="button"
                      className={`seg-btn ${config.pathShape === sh.id ? 'active' : ''}`}
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          presetId: 'custom',
                          pathShape: sh.id,
                        }))
                      }
                    >
                      {sh.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rolling-control-group">
                <span className="rolling-control-label">周期</span>
                <div className="segmented">
                  {HORIZON_OPTIONS.map((days) => (
                    <button
                      key={days}
                      id={`btn-horizon-${days}`}
                      type="button"
                      className={`seg-btn ${config.horizonDays === days ? 'active' : ''}`}
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          presetId: 'custom',
                          horizonDays: days,
                        }))
                      }
                    >
                      {days}日
                    </button>
                  ))}
                </div>
              </div>

              <label className="sandbox-cash-inline">
                <span className="rolling-control-label">沙盘现金池(万)</span>
                <input
                  id="inp-sandbox-cash"
                  className="input mono"
                  type="number"
                  min={0}
                  step={5}
                  value={Number((effectiveCash / 10000).toFixed(1))}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 0) setCashOverrideWan(n);
                  }}
                />
                {cashOverrideWan !== null && (
                  <button
                    type="button"
                    className="bt-latest-chip"
                    title="恢复为当前实盘共享现金池"
                    onClick={() => setCashOverrideWan(null)}
                  >
                    <RotateCcw size={11} />
                  </button>
                )}
              </label>
            </div>

            <div className="sandbox-toggles-row">
              <label className="sandbox-check-chip">
                <input
                  type="checkbox"
                  checked={config.simulateBearBreaker}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, simulateBearBreaker: e.target.checked }))
                  }
                />
                熊市熔断 ×{params.bearMult}（破向下 MA60 自动拉宽步长）
              </label>
              <label className="sandbox-check-chip">
                <input
                  type="checkbox"
                  checked={config.enableR4Reserve}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, enableR4Reserve: e.target.checked }))
                  }
                />
                R4-Reserve 股息率调底仓
              </label>
              <label className="sandbox-check-chip">
                <input
                  type="checkbox"
                  checked={config.includeDividends}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, includeDividends: e.target.checked }))
                  }
                />
                计入期间预计免税分红
              </label>
            </div>
          </div>

          {/* 3. 6-Card What-If Diagnosis Scorecard */}
          <div id="sandbox-kpi-grid" className="bt-kpi-grid">
            <div className="bt-kpi-card">
              <span className="bt-kpi-label">现金池承压极限</span>
              <span
                id="sandbox-min-cash"
                className="bt-kpi-val mono"
                style={{
                  color:
                    result.survivalVerdict === 'exhausted'
                      ? 'var(--up-color)'
                      : result.survivalVerdict === 'floor_breach'
                        ? 'var(--r4-sell-color)'
                        : 'var(--r4-buy-color)',
                }}
              >
                余 {fmtWan(result.minCash)}
              </span>
              <span className="bt-kpi-sub mono">
                峰值动用 {fmtWan(result.peakCashUsed)}
                {result.cashShortfallMax > 0
                  ? ` · 缺口 ${fmtWan(result.cashShortfallMax)}`
                  : ` · 期末余 ${fmtWan(result.endCash)}`}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">
                {config.scope === 'single' ? 'T 仓摊薄均价 & 止盈线' : `${result.primaryName} T 摊薄参考`}
              </span>
              <span id="sandbox-t-cost" className="bt-kpi-val mono">
                {result.primaryTAvgCost !== null
                  ? result.primaryTAvgCost.toFixed(2)
                  : '已复位空T'}
              </span>
              <span className="bt-kpi-sub mono">
                {result.primaryNextSellPrice !== null && result.primaryReboundToTPct !== null
                  ? `止盈 ${result.primaryNextSellPrice.toFixed(2)}（距终点反弹 +${result.primaryReboundToTPct.toFixed(1)}%）`
                  : `已落袋做T ${result.realizedTPnl >= 0 ? '+' : ''}${Math.round(result.realizedTPnl).toLocaleString('zh-CN')}元 · 留仓 +${result.totalExtraBaseFromKeep}股`}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">全账户回本需反弹</span>
              <span
                id="sandbox-breakeven"
                className={`bt-kpi-val mono ${result.portfolioBreakevenReboundPct <= 0 ? 'up' : ''}`}
              >
                {result.portfolioBreakevenReboundPct <= 0
                  ? '已处盈利'
                  : `+${result.portfolioBreakevenReboundPct.toFixed(1)}%`}
              </span>
              <span className="bt-kpi-sub mono">
                {result.portfolioBreakevenReboundPct <= 0
                  ? `期末高于期初 ${fmtWan(result.strategyEndEquity - result.startEquity, true)}`
                  : config.scope === 'single' && result.primaryBreakevenPrice !== null
                    ? `涨至 ${result.primaryBreakevenPrice.toFixed(2)} 回本 · 较死拿${
                        result.breakevenAdvantagePct >= 0
                          ? `降 ${result.breakevenAdvantagePct.toFixed(1)}%`
                          : `高 ${Math.abs(result.breakevenAdvantagePct).toFixed(1)}%`
                      }`
                    : `死拿需反弹 +${result.holdBreakevenReboundPct.toFixed(1)}%（差 ${fmtSignedPct(result.breakevenAdvantagePct, 1)}）`}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">推演终点净值 vs 死拿</span>
              <span
                className={`bt-kpi-val mono ${result.strategyReturnPct >= 0 ? 'up' : 'down'}`}
              >
                {fmtSignedPct(result.strategyReturnPct)}
              </span>
              <span className="bt-kpi-sub mono">
                期末 {fmtWan(result.strategyEndEquity)} · 超额{' '}
                {fmtSignedPct(result.excessReturnPct)} ·{' '}
                {result.drawdownSavedPct >= 0
                  ? `少回撤 ${result.drawdownSavedPct.toFixed(2)}%`
                  : `多回撤 ${Math.abs(result.drawdownSavedPct).toFixed(2)}%`}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">漏斗深度与 R4 调仓</span>
              <span className="bt-kpi-val mono">
                {result.maxTierHitOverall > 0 ? `触达 L${result.maxTierHitOverall}` : '未触发买档'}
              </span>
              <span className="bt-kpi-sub mono">
                做T 买 {result.totalBuyCount} / 卖 {result.totalSellCount} 次 · R4 调仓{' '}
                {result.totalR4Count} 次
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">终点股息率 & 分红垫</span>
              <span className="bt-kpi-val mono" style={{ color: 'var(--r4-buy-color)' }}>
                DY {result.primaryEndDyPct.toFixed(2)}%
              </span>
              <span className="bt-kpi-sub mono">
                期末年收分红 {fmtWan(result.totalAnnualDividendAtEnd)}
                {result.totalDividendsReceived > 0
                  ? ` · 期间入账 +${fmtWan(result.totalDividendsReceived)}`
                  : ''}
              </span>
            </div>
          </div>

          {/* 4. Synchronized Dual-Pane SVG Path & Cash Pool Runway Chart */}
          <DualSandboxCharts
            timeline={result.timeline}
            scope={config.scope}
            primaryStartPrice={result.primaryStartPrice}
            cashFloor={result.cashFloor}
            startCash={result.startCash}
          />

          {/* 5. Multi-Stock Breakdown Table in Portfolio Correlated Stress Mode */}
          {config.scope === 'portfolio' && (
            <div>
              <div className="bt-log-header">
                <strong style={{ fontSize: 12.5 }}>全持仓共振明细（共享同一现金池）</strong>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  合计期末年股息 {fmtWan(result.totalAnnualDividendAtEnd)}
                </span>
              </div>
              <div className="bt-table-wrap">
                <table className="bt-table">
                  <thead>
                    <tr>
                      <th>标的</th>
                      <th>终点价 / DY</th>
                      <th>最高档</th>
                      <th>底仓 / T仓</th>
                      <th>T 摊薄均价 & 止盈</th>
                      <th>净用现金 / 缺口</th>
                    </tr>
                  </thead>
                  <tbody className="mono">
                    {result.stockSnapshots.map((s) => (
                      <tr key={s.code}>
                        <td>
                          <strong>{s.name}</strong>{' '}
                          <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{s.code}</span>
                        </td>
                        <td>
                          {s.endPrice.toFixed(2)}{' '}
                          <span style={{ color: 'var(--r4-buy-color)' }}>({s.endDyPct.toFixed(2)}%)</span>
                        </td>
                        <td>{s.maxTierHit > 0 ? `L${s.maxTierHit}` : '--'}</td>
                        <td>
                          {s.endBaseShares} / {s.endTShares}股
                        </td>
                        <td>
                          {s.tAvgCost !== null && s.nextSellPrice !== null
                            ? `${s.tAvgCost.toFixed(2)} → ${s.nextSellPrice.toFixed(2)} (+${s.reboundToTPct?.toFixed(1)}%)`
                            : '已复位空T'}
                        </td>
                        <td>
                          {s.maxShortfall > 0 ? (
                            <span className="up" style={{ fontWeight: 700 }}>
                              缺 {fmtWan(s.maxShortfall)}
                            </span>
                          ) : (
                            fmtWan(s.cashSpentNet, true)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. Chronological Event Log */}
          <div>
            <div className="bt-log-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 12.5 }}>推演触发时间线</strong>
                <span className="badge badge-neutral mono">共 {result.events.length} 条</span>
              </div>
              <div className="bt-filter-pills">
                {(
                  [
                    ['all', '全部'],
                    ['s5', 'S5 买卖'],
                    ['r4', 'R4 调仓'],
                    ['risk', '熔断/缺口/分红'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`sector-mini-action ${eventFilter === key ? 'active' : ''}`}
                    onClick={() => setEventFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bt-table-wrap">
              {filteredEvents.length === 0 ? (
                <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                  当前路径与筛选条件下未触发策略事件，可尝试加大跌幅或切换路径形态。
                </div>
              ) : (
                <table className="bt-table">
                  <thead>
                    <tr>
                      <th style={{ width: 66 }}>时点</th>
                      {config.scope === 'portfolio' && <th style={{ width: 84 }}>标的</th>}
                      <th style={{ width: 82 }}>事件</th>
                      <th style={{ width: 102 }}>模拟价 / DY</th>
                      <th style={{ width: 82 }}>T 均价</th>
                      <th style={{ width: 88 }}>剩余现金池</th>
                      <th>触发与资金推演说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="mono">第{ev.day}日</td>
                        {config.scope === 'portfolio' && (
                          <td style={{ fontWeight: 600 }}>{ev.name}</td>
                        )}
                        <td>
                          <span className={`badge ${getEventBadgeClass(ev.kind)} mono`}>
                            {ev.badge}
                          </span>
                        </td>
                        <td className="mono">
                          {ev.price.toFixed(2)}{' '}
                          <span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                            ({ev.dyPct.toFixed(1)}%)
                          </span>
                        </td>
                        <td className="mono">
                          {ev.tAvgAfter !== null ? ev.tAvgAfter.toFixed(2) : '--'}
                        </td>
                        <td
                          className="mono"
                          style={{
                            fontWeight: 600,
                            color:
                              ev.cashAfter < result.cashFloor
                                ? 'var(--r4-sell-color)'
                                : 'var(--text-primary)',
                          }}
                        >
                          {fmtWan(ev.cashAfter)}
                        </td>
                        <td style={{ color: 'var(--text-secondary)' }}>{ev.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            基于当前真实持仓与锁定挂单向前推演 · 不修改任何实盘数据（含佣金/印花税与 2% 货基计息）
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
