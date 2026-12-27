import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  ExDivEventRecord,
  ExDivFillSummary,
  ExDivTrajectoryPoint,
} from '../engine/exDivAnalysis';

interface ExDivFillPanelProps {
  summary: ExDivFillSummary | null;
  isBackfilling: boolean;
  earliestBarDate: string;
  latestBarDate: string;
  onDrillDownExDate: (exDate: string) => void;
}

function fmtSignedPct(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function getOutcomeBadge(outcome: ExDivEventRecord['outcome']): { cls: string; label: string } {
  switch (outcome) {
    case 'fast_fill':
      return { cls: 'badge-r4-buy', label: '快速填权' };
    case 'slow_fill':
      return { cls: 'badge-sell-soft', label: '慢速填权' };
    case 'discount':
      return { cls: 'badge-r4-sell', label: '持续贴权' };
    case 'pending':
      return { cls: 'badge-neutral', label: '观察中' };
  }
}

interface ExDivTrajectorySvgProps {
  trajectory: ExDivTrajectoryPoint[];
  avgDivGapPct: number;
  medianTroughDay20: number | null;
}

function ExDivTrajectorySvg({
  trajectory,
  avgDivGapPct,
  medianTroughDay20,
}: ExDivTrajectorySvgProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 216;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const n = trajectory.length;

  const chart = useMemo(() => {
    if (n < 2) {
      return {
        minV: -5,
        maxV: 5,
        minOff: -10,
        maxOff: 30,
        bandPath: '',
        medianPath: '',
        meanPath: '',
        zeroY: padT + plotH / 2,
        fillY: padT + plotH / 4,
        exDayX: padL + plotW * 0.25,
        yTicks: [5, 0, -5],
      };
    }

    const minOff = trajectory[0].offset;
    const maxOff = trajectory[n - 1].offset;
    const offSpan = Math.max(1, maxOff - minOff);

    let lo = -1.5;
    let hi = Math.max(1.5, avgDivGapPct + 0.8);
    for (const pt of trajectory) {
      lo = Math.min(lo, pt.p25Pct, pt.medianPct, pt.meanPct);
      hi = Math.max(hi, pt.p75Pct, pt.medianPct, pt.meanPct);
    }
    const span = Math.max(3, hi - lo);
    const minV = lo - span * 0.1;
    const maxV = hi + span * 0.12;
    const vSpan = Math.max(0.1, maxV - minV);

    const toX = (off: number) => padL + ((off - minOff) / offSpan) * plotW;
    const toY = (v: number) => padT + ((maxV - v) / vSpan) * plotH;

    const medSegs: string[] = [];
    const meanSegs: string[] = [];
    const upperPts: string[] = [];
    const lowerPts: string[] = [];

    for (let i = 0; i < n; i++) {
      const pt = trajectory[i];
      const x = toX(pt.offset).toFixed(1);
      const cmd = i === 0 ? 'M' : 'L';
      medSegs.push(`${cmd}${x},${toY(pt.medianPct).toFixed(1)}`);
      meanSegs.push(`${cmd}${x},${toY(pt.meanPct).toFixed(1)}`);
      upperPts.push(`${i === 0 ? 'M' : 'L'}${x},${toY(pt.p75Pct).toFixed(1)}`);
      lowerPts.unshift(`L${x},${toY(pt.p25Pct).toFixed(1)}`);
    }

    const bandPath = `${upperPts.join(' ')} ${lowerPts.join(' ')} Z`;
    const zeroY = toY(0);
    const fillY = toY(avgDivGapPct);
    const exDayX = toX(0);

    return {
      minV,
      maxV,
      minOff,
      maxOff,
      bandPath,
      medianPath: medSegs.join(' '),
      meanPath: meanSegs.join(' '),
      zeroY,
      fillY,
      exDayX,
      yTicks: [maxV, 0, minV],
    };
  }, [trajectory, n, avgDivGapPct, plotW, plotH]);

  if (n < 2) return null;

  const offSpan = Math.max(1, chart.maxOff - chart.minOff);
  const vSpan = Math.max(0.1, chart.maxV - chart.minV);
  const toX = (off: number) => padL + ((off - chart.minOff) / offSpan) * plotW;
  const toY = (v: number) => padT + ((chart.maxV - v) / vSpan) * plotH;

  const defaultIdx =
    trajectory.findIndex((p) => p.offset === (medianTroughDay20 ?? 10)) >= 0
      ? trajectory.findIndex((p) => p.offset === (medianTroughDay20 ?? 10))
      : n - 1;
  const activeIdx = hoverIdx !== null ? Math.min(n - 1, Math.max(0, hoverIdx)) : defaultIdx;
  const activePt = trajectory[activeIdx];
  const activeX = toX(activePt.offset);

  const offsetLabel = (off: number) =>
    off === 0 ? '股权登记日(T0)' : off < 0 ? `除息前 ${Math.abs(off)} 日` : `除息后 D${off}`;

  return (
    <div className="bt-equity-wrap">
      <div className="bt-equity-legend mono">
        <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
          {offsetLabel(activePt.offset)}
        </span>
        <span>
          中位:{' '}
          <strong className={activePt.medianPct >= 0 ? 'up' : 'down'}>
            {fmtSignedPct(activePt.medianPct)}
          </strong>
        </span>
        <span>
          均值:{' '}
          <strong className={activePt.meanPct >= 0 ? 'up' : 'down'}>
            {fmtSignedPct(activePt.meanPct)}
          </strong>
        </span>
        <span>
          P25~P75: {fmtSignedPct(activePt.p25Pct, 1)} ~ {fmtSignedPct(activePt.p75Pct, 1)}
        </span>
        <span style={{ marginLeft: 'auto' }}>
          走强概率: <strong>{activePt.positiveRatePct.toFixed(0)}%</strong> ({activePt.sampleCount}次)
        </span>
      </div>

      <svg
        id="exdiv-trajectory-svg"
        className="bt-equity-svg"
        style={{ height }}
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const ratio = Math.min(1, Math.max(0, (relX - padL) / plotW));
          const targetOff = Math.round(chart.minOff + ratio * offSpan);
          let bestI = 0;
          let bestDist = Infinity;
          for (let i = 0; i < n; i++) {
            const dist = Math.abs(trajectory[i].offset - targetOff);
            if (dist < bestDist) {
              bestDist = dist;
              bestI = i;
            }
          }
          setHoverIdx(bestI);
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal gridlines */}
        {chart.yTicks.map((tick, i) => {
          const y = toY(tick);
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
                {tick >= 0 ? '+' : ''}
                {tick.toFixed(1)}%
              </text>
            </g>
          );
        })}

        {/* Vertical divider at T0 (Ex-dividend boundary) */}
        <line
          x1={chart.exDayX.toFixed(1)}
          y1={padT}
          x2={chart.exDayX.toFixed(1)}
          y2={height - padB}
          stroke="var(--sell-color)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />
        <text
          x={chart.exDayX + 4}
          y={padT + 10}
          fontSize="10"
          fontWeight="600"
          fill="var(--sell-color)"
        >
          除息分界 →
        </text>

        {/* Zero baseline (Ex-dividend reference price) */}
        <line
          x1={padL}
          y1={chart.zeroY.toFixed(1)}
          x2={width - padR}
          y2={chart.zeroY.toFixed(1)}
          stroke="var(--border-strong)"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />

        {/* Average full-fill line (+avgDivGapPct) */}
        {avgDivGapPct > 0 && chart.fillY >= padT && chart.fillY <= height - padB && (
          <g>
            <line
              x1={chart.exDayX.toFixed(1)}
              y1={chart.fillY.toFixed(1)}
              x2={width - padR}
              y2={chart.fillY.toFixed(1)}
              stroke="var(--r4-buy-color)"
              strokeWidth="1.2"
              strokeDasharray="4 3"
            />
            <text
              x={width - padR}
              y={chart.fillY - 4}
              textAnchor="end"
              fontSize="10"
              fontWeight="600"
              fill="var(--r4-buy-color)"
              className="mono"
            >
              平均完整填权线 (+{avgDivGapPct.toFixed(2)}%)
            </text>
          </g>
        )}

        {/* Shaded P25-P75 interquartile band */}
        <path d={chart.bandPath} fill="var(--sell-color)" opacity="0.11" />

        {/* Mean dashed curve */}
        <path
          d={chart.meanPath}
          fill="none"
          stroke="var(--text-muted)"
          strokeWidth="1.4"
          strokeDasharray="4 3"
        />

        {/* Median solid curve */}
        <path
          d={chart.medianPath}
          fill="none"
          stroke="var(--up-color)"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />

        {/* Hover crosshair */}
        <line
          x1={activeX.toFixed(1)}
          y1={padT}
          x2={activeX.toFixed(1)}
          y2={height - padB}
          stroke="var(--border-strong)"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
        <circle
          cx={activeX.toFixed(1)}
          cy={toY(activePt.medianPct).toFixed(1)}
          r="4"
          fill="var(--up-color)"
          stroke="var(--bg-surface)"
          strokeWidth="1.4"
        />

        {/* X-axis tick labels */}
        {[-10, -5, 0, 5, 10, 20, 30].map((off) => {
          if (off < chart.minOff || off > chart.maxOff) return null;
          return (
            <text
              key={`x-${off}`}
              x={toX(off).toFixed(1)}
              y={height - 6}
              textAnchor="middle"
              fontSize="10"
              fill={off === 0 ? 'var(--sell-color)' : 'var(--text-muted)'}
              fontWeight={off === 0 ? '700' : '400'}
              className="mono"
            >
              {off === 0 ? 'T0' : off < 0 ? `T${off}` : `D${off}`}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

export function ExDivFillPanel({
  summary,
  isBackfilling,
  earliestBarDate,
  latestBarDate,
  onDrillDownExDate,
}: ExDivFillPanelProps) {
  if (!summary) {
    return (
      <div className="diag-box" style={{ textAlign: 'center', padding: 24, fontSize: 12.5, color: 'var(--text-muted)' }}>
        {isBackfilling ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <RefreshCw size={14} className="spin" />
            正在补拉近 10 年历史日线与除息记录...
          </span>
        ) : (
          '当前已拉取的历史区间内暂未发现现金分红除息记录（部分 ETF 或未分红标的暂无除息样本）。'
        )}
      </div>
    );
  }

  const verdictCls =
    summary.discipline.tone === 'normal_fill'
      ? 'verdict-safe'
      : summary.discipline.tone === 'wait_discount'
        ? 'verdict-floor_breach'
        : 'verdict-safe';

  return (
    <div id="exdiv-fill-panel" className="rolling-audit-stack">
      {/* 1. Data-Backed Rule #4 Verdict Banner */}
      <div id="exdiv-verdict-banner" className={`sandbox-verdict-banner ${verdictCls}`}>
        <div className="sandbox-verdict-icon">
          {summary.discipline.tone === 'wait_discount' ? (
            <AlertTriangle size={18} />
          ) : (
            <ShieldCheck size={18} />
          )}
        </div>
        <div className="sandbox-verdict-text">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong>{summary.discipline.title}</strong>
            <span className="badge badge-neutral mono">
              样本 {summary.earliestExDate} ~ {summary.latestExDate}（共 {summary.totalEvents} 次除息）
            </span>
            {isBackfilling && (
              <span className="badge badge-sell-soft" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <RefreshCw size={11} className="spin" />
                补拉 10 年历史中...
              </span>
            )}
          </div>
          <span>{summary.discipline.summary}</span>
        </div>
      </div>

      {/* 2. 6-Card Core Ex-Dividend Metrics */}
      <div id="exdiv-kpi-grid" className="bt-kpi-grid">
        <div className="bt-kpi-card">
          <span className="bt-kpi-label">60 日完整填权率</span>
          <span
            id="exdiv-fill-rate"
            className="bt-kpi-val mono"
            style={{ color: summary.fillRate60Pct >= 60 ? 'var(--r4-buy-color)' : 'var(--r4-sell-color)' }}
          >
            {summary.fillRate60Pct.toFixed(1)}%
          </span>
          <span className="bt-kpi-sub mono">
            20日填权 {summary.fillRate20Pct.toFixed(0)}% · 120日填权 {summary.fillRate120Pct.toFixed(0)}%
          </span>
        </div>

        <div className="bt-kpi-card">
          <span className="bt-kpi-label">中位完整填权用时</span>
          <span id="exdiv-fill-days" className="bt-kpi-val mono">
            {summary.medianDaysToFill !== null ? `${summary.medianDaysToFill} 交易日` : '多未填满'}
          </span>
          <span className="bt-kpi-sub mono">
            {summary.fastestFillDays !== null ? `最快 ${summary.fastestFillDays} 日 · ` : ''}
            单次平均派息缺口 {summary.avgDivGapPct.toFixed(2)}%
          </span>
        </div>

        <div className="bt-kpi-card">
          <span className="bt-kpi-label">除息后贴权概率 (D5 / D10)</span>
          <span
            id="exdiv-discount-rate"
            className="bt-kpi-val mono"
            style={{
              color:
                (summary.discountRateD10Pct ?? 0) >= 55
                  ? 'var(--r4-sell-color)'
                  : 'var(--r4-buy-color)',
            }}
          >
            D10 {summary.discountRateD10Pct !== null ? `${summary.discountRateD10Pct.toFixed(0)}%` : '--'}
          </span>
          <span className="bt-kpi-sub mono">
            D5 贴权率 {summary.discountRateD5Pct !== null ? `${summary.discountRateD5Pct.toFixed(0)}%` : '--'} ·
            低于除权参考价即贴权
          </span>
        </div>

        <div className="bt-kpi-card">
          <span className="bt-kpi-label">20 日内最大贴权深坑</span>
          <span className="bt-kpi-val mono down">
            {fmtSignedPct(summary.medianMaxDiscount20Pct)}
          </span>
          <span className="bt-kpi-sub mono">
            均值 {fmtSignedPct(summary.avgMaxDiscount20Pct)}
            {summary.medianTroughDay20 !== null ? ` · 中位第 ${summary.medianTroughDay20} 日见底` : ''}
          </span>
        </div>

        <div className="bt-kpi-card">
          <span className="bt-kpi-label">除息前抢权效应 (T-5 / T-10)</span>
          <span
            className={`bt-kpi-val mono ${
              (summary.avgPreRun5Pct ?? 0) >= 0 ? 'up' : 'down'
            }`}
          >
            {fmtSignedPct(summary.avgPreRun5Pct)}
          </span>
          <span className="bt-kpi-sub mono">
            前5日上涨率 {summary.preRun5PositiveRatePct !== null ? `${summary.preRun5PositiveRatePct.toFixed(0)}%` : '--'} ·
            前10日均 {fmtSignedPct(summary.avgPreRun10Pct)}
          </span>
        </div>

        <div className="bt-kpi-card">
          <span className="bt-kpi-label">铁律 4 实盘建议</span>
          <span className="bt-kpi-val mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <CalendarClock size={16} />
            {summary.discipline.recommendedWaitDays === 0
              ? '除息日恢复'
              : `等 ${summary.discipline.recommendedWaitDays} 交易日`}
          </span>
          <span className="bt-kpi-sub">
            登记日前 2~3 日停买 L1 避 20% 税（持满1年免税）
          </span>
        </div>
      </div>

      {/* 3. Average Post-Ex Fill/Discount Trajectory SVG Chart */}
      <ExDivTrajectorySvg
        trajectory={summary.trajectory}
        avgDivGapPct={summary.avgDivGapPct}
        medianTroughDay20={summary.medianTroughDay20}
      />

      {/* 4. 6-Window Step Performance Strip */}
      <div className="exdiv-window-grid">
        {summary.windowStats.map((w) => (
          <div key={w.label} className="exdiv-window-card">
            <span className="exdiv-window-label">{w.label}</span>
            <strong
              className={`mono exdiv-window-val ${
                (w.medianPct ?? 0) > 0 ? 'up' : (w.medianPct ?? 0) < 0 ? 'down' : 'flat'
              }`}
            >
              {fmtSignedPct(w.medianPct)}
            </strong>
            <span className="exdiv-window-sub mono">
              均 {fmtSignedPct(w.meanPct, 1)} · 走强{' '}
              {w.positiveRatePct !== null ? `${w.positiveRatePct.toFixed(0)}%` : '--'}
            </span>
          </div>
        ))}
      </div>

      {/* 5. Full Every-Dividend Historical Table with 1-Click Drill-Down */}
      <div>
        <div className="bt-log-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 12.5 }}>历次除息填权 / 贴权逐笔台账</strong>
            <span className="badge badge-neutral mono">
              日线区间 {earliestBarDate} ~ {latestBarDate}
            </span>
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            点击任意除息行，直接以该除息日为起点回测策略表现
          </span>
        </div>

        <div className="bt-table-wrap" style={{ maxHeight: 300 }}>
          <table id="exdiv-events-table" className="bt-table">
            <thead>
              <tr>
                <th>除息日</th>
                <th>派息 / 缺口</th>
                <th>除权参考价</th>
                <th>前5日抢权</th>
                <th>首日 D1</th>
                <th>D5</th>
                <th>D10</th>
                <th>D20</th>
                <th>20日深坑</th>
                <th>完整填权</th>
                <th>定性</th>
              </tr>
            </thead>
            <tbody className="mono">
              {summary.events.map((ev) => {
                const badge = getOutcomeBadge(ev.outcome);
                return (
                  <tr
                    key={ev.exDate}
                    className="clickable-row"
                    onClick={() => onDrillDownExDate(ev.exDate)}
                    title={`点击下钻：从 ${ev.exDate} 除息日起跑 S5-Pro × R4 回测`}
                  >
                    <td>
                      <strong>{ev.exDate}</strong>
                    </td>
                    <td>
                      {ev.cashPerShare.toFixed(2)}元{' '}
                      <span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                        ({ev.divGapPct.toFixed(1)}%)
                      </span>
                    </td>
                    <td>{ev.exRefPrice.toFixed(2)}</td>
                    <td className={(ev.preRun5Pct ?? 0) >= 0 ? 'up' : 'down'}>
                      {fmtSignedPct(ev.preRun5Pct, 1)}
                    </td>
                    <td className={(ev.retD1Pct ?? 0) >= 0 ? 'up' : 'down'}>
                      {fmtSignedPct(ev.retD1Pct, 1)}
                    </td>
                    <td className={(ev.retD5Pct ?? 0) >= 0 ? 'up' : 'down'}>
                      {fmtSignedPct(ev.retD5Pct, 1)}
                    </td>
                    <td className={(ev.retD10Pct ?? 0) >= 0 ? 'up' : 'down'}>
                      {fmtSignedPct(ev.retD10Pct, 1)}
                    </td>
                    <td className={(ev.retD20Pct ?? 0) >= 0 ? 'up' : 'down'}>
                      {fmtSignedPct(ev.retD20Pct, 1)}
                    </td>
                    <td className="down">
                      {ev.maxDiscount20Pct !== null
                        ? `${ev.maxDiscount20Pct.toFixed(1)}%${ev.troughDay20 ? ` (D${ev.troughDay20})` : ''}`
                        : '--'}
                    </td>
                    <td>
                      {ev.daysToFullFill !== null ? (
                        <span style={{ color: 'var(--r4-buy-color)', fontWeight: 600 }}>
                          {ev.daysToFullFill}日填满
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>120日未满</span>
                      )}
                    </td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <span className={`badge ${badge.cls}`}>{badge.label}</span>
                        <ArrowUpRight size={11} style={{ color: 'var(--text-muted)' }} />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
