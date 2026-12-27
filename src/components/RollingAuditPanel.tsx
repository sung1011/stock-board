import { useMemo, useState } from 'react';
import { ArrowUpRight, Flame, ShieldAlert, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import type {
  RollingAuditSummary,
  RollingWindowSample,
  RollingWindowYears,
} from '../engine/rollingAudit';

interface RollingAuditPanelProps {
  audit: RollingAuditSummary | null;
  windowYears: RollingWindowYears;
  stepTradingDays: number;
  isBackfilling: boolean;
  availableBarCount: number;
  earliestBarDate: string;
  latestBarDate: string;
  onWindowYearsChange: (y: RollingWindowYears) => void;
  onStepChange: (step: number) => void;
  onDrillDownOpening: (entryDate: string, endDate: string) => void;
}

type SortKey = 'date' | 'worst' | 'best' | 'dd' | 'alpha';

function fmtSigned(v: number | null, suffix = '%'): string {
  if (v === null || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}${suffix}`;
}

function fmtWan(rmb: number): string {
  return `${(rmb / 10000).toFixed(2)}万`;
}

interface RollingBarChartProps {
  samples: RollingWindowSample[];
  medianCagr: number;
  onSelectSample: (s: RollingWindowSample) => void;
}

function RollingCagrChart({ samples, medianCagr, onSelectSample }: RollingBarChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 204;
  const padL = 46;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { minV, maxV, zeroY, medY, bhPath, yTicks } = useMemo(() => {
    let lo = 0;
    let hi = 0;
    for (const s of samples) {
      lo = Math.min(lo, s.cagrPct, s.bhCagrPct);
      hi = Math.max(hi, s.cagrPct, s.bhCagrPct);
    }
    const span = Math.max(6, hi - lo);
    const minVal = lo - span * 0.1;
    const maxVal = hi + span * 0.1;
    const range = maxVal - minVal;
    const toY = (v: number) => padT + ((maxVal - v) / range) * plotH;
    const slotW = plotW / Math.max(1, samples.length);

    const bhSegs = samples.map((s, i) => {
      const cx = padL + i * slotW + slotW / 2;
      return `${i === 0 ? 'M' : 'L'}${cx.toFixed(1)},${toY(s.bhCagrPct).toFixed(1)}`;
    });

    return {
      minV: minVal,
      maxV: maxVal,
      zeroY: toY(0),
      medY: toY(medianCagr),
      bhPath: bhSegs.join(' '),
      yTicks: [maxVal, (maxVal + minVal) / 2, minVal],
    };
  }, [samples, medianCagr, plotH, plotW]);

  if (samples.length === 0) return null;

  const range = Math.max(0.01, maxV - minV);
  const toY = (v: number) => padT + ((maxV - v) / range) * plotH;
  const slotW = plotW / samples.length;
  const barW = Math.max(2, Math.min(14, slotW * 0.72));
  const activeIdx = hoverIdx !== null ? Math.min(samples.length - 1, Math.max(0, hoverIdx)) : samples.length - 1;
  const active = samples[activeIdx];
  const midSample = samples[Math.floor((samples.length - 1) / 2)];

  return (
    <div className="bt-equity-wrap">
      <div className="bt-equity-legend mono">
        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
          {active.entryDate} → {active.endDate}
        </span>
        <span className="legend-item">
          <span className="legend-dot" style={{ background: 'var(--up-color)' }} />
          策略年化{' '}
          <strong className={active.cagrPct >= 0 ? 'up' : 'down'}>{fmtSigned(active.cagrPct)}</strong>
        </span>
        <span className="legend-item">
          <span className="sector-legend-dash" />
          死拿年化{' '}
          <strong className={active.bhCagrPct >= 0 ? 'up' : 'down'}>{fmtSigned(active.bhCagrPct)}</strong>
        </span>
        <span className="legend-item">
          回撤 <strong className="down">{active.maxDrawdownPct.toFixed(1)}%</strong>
        </span>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-faint)' }}>
          点击任意柱子下钻详情
        </span>
      </div>

      <svg
        id="rolling-cagr-svg"
        className="bt-equity-svg"
        viewBox={`0 0 ${width} ${height}`}
        style={{ cursor: 'pointer' }}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const idx = Math.floor(((relX - padL) / plotW) * samples.length);
          setHoverIdx(Math.min(samples.length - 1, Math.max(0, idx)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
        onClick={() => onSelectSample(active)}
      >
        {/* Gridlines */}
        {yTicks.map((t, i) => {
          const y = toY(t);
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
                {t >= 0 ? '+' : ''}
                {t.toFixed(0)}%
              </text>
            </g>
          );
        })}

        {/* Zero line */}
        <line
          x1={padL}
          y1={zeroY.toFixed(1)}
          x2={width - padR}
          y2={zeroY.toFixed(1)}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />

        {/* Median CAGR reference line */}
        <line
          x1={padL}
          y1={medY.toFixed(1)}
          x2={width - padR}
          y2={medY.toFixed(1)}
          stroke="var(--r4-buy-color)"
          strokeWidth="1"
          strokeDasharray="4 3"
          opacity="0.75"
        />

        {/* Strategy CAGR bars for each historical opening */}
        {samples.map((s, i) => {
          const x = padL + i * slotW + (slotW - barW) / 2;
          const yVal = toY(s.cagrPct);
          const yTop = Math.min(zeroY, yVal);
          const h = Math.max(1.5, Math.abs(yVal - zeroY));
          const isHovered = i === activeIdx && hoverIdx !== null;
          return (
            <rect
              key={s.entryDate}
              x={x.toFixed(1)}
              y={yTop.toFixed(1)}
              width={barW.toFixed(1)}
              height={h.toFixed(1)}
              rx="1"
              fill={s.cagrPct >= 0 ? 'var(--up-color)' : 'var(--down-color)'}
              opacity={isHovered ? 1 : 0.72}
            />
          );
        })}

        {/* Buy & Hold benchmark CAGR dashed line */}
        <path
          d={bhPath}
          fill="none"
          stroke="var(--text-muted)"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />

        {/* Active hover guide */}
        {hoverIdx !== null && (
          <line
            x1={(padL + activeIdx * slotW + slotW / 2).toFixed(1)}
            y1={padT}
            x2={(padL + activeIdx * slotW + slotW / 2).toFixed(1)}
            y2={padT + plotH}
            stroke="var(--text-primary)"
            strokeWidth="1"
            strokeDasharray="2 2"
            opacity="0.45"
          />
        )}

        {/* X-axis opening dates */}
        <text x={padL} y={height - 6} fontSize="10" fill="var(--text-muted)" className="mono">
          {samples[0].entryDate}
        </text>
        {midSample && (
          <text
            x={padL + plotW / 2}
            y={height - 6}
            textAnchor="middle"
            fontSize="10"
            fill="var(--text-muted)"
            className="mono"
          >
            {midSample.entryDate}
          </text>
        )}
        <text
          x={width - padR}
          y={height - 6}
          textAnchor="end"
          fontSize="10"
          fill="var(--text-muted)"
          className="mono"
        >
          {samples[samples.length - 1].entryDate}
        </text>
      </svg>
    </div>
  );
}

export function RollingAuditPanel({
  audit,
  windowYears,
  stepTradingDays,
  isBackfilling,
  availableBarCount,
  earliestBarDate,
  latestBarDate,
  onWindowYearsChange,
  onStepChange,
  onDrillDownOpening,
}: RollingAuditPanelProps) {
  const [sortKey, setSortKey] = useState<SortKey>('date');

  const sortedSamples = useMemo(() => {
    if (!audit) return [];
    const copy = [...audit.samples];
    switch (sortKey) {
      case 'date':
        return copy.reverse();
      case 'worst':
        return copy.sort((a, b) => a.cagrPct - b.cagrPct);
      case 'best':
        return copy.sort((a, b) => b.cagrPct - a.cagrPct);
      case 'dd':
        return copy.sort((a, b) => a.maxDrawdownPct - b.maxDrawdownPct);
      case 'alpha':
        return copy.sort((a, b) => b.alphaReturnPct - a.alphaReturnPct);
    }
  }, [audit, sortKey]);

  const horizons: RollingWindowYears[] = [1, 2, 3, 5];
  const steps: Array<{ value: number; label: string }> = [
    { value: 10, label: '半月(10日)' },
    { value: 20, label: '月度(20日)' },
    { value: 60, label: '季度(60日)' },
  ];

  return (
    <div id="rolling-audit-panel" className="rolling-audit-stack">
      {/* Window Horizon & Rolling Step Controls */}
      <div className="rolling-controls-bar">
        <div className="rolling-control-group">
          <span className="rolling-control-label">持有周期</span>
          <div className="segmented" role="tablist" aria-label="滚动持有周期">
            {horizons.map((y) => (
              <button
                key={y}
                id={`btn-rolling-y-${y}`}
                type="button"
                className={`seg-btn ${windowYears === y ? 'active' : ''}`}
                onClick={() => onWindowYearsChange(y)}
              >
                {y}年期
              </button>
            ))}
          </div>
        </div>

        <div className="rolling-control-group">
          <span className="rolling-control-label">开局步长</span>
          <div className="segmented" role="tablist" aria-label="滚动开局步长">
            {steps.map((st) => (
              <button
                key={st.value}
                type="button"
                className={`seg-btn ${stepTradingDays === st.value ? 'active' : ''}`}
                onClick={() => onStepChange(st.value)}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rolling-coverage-pill mono">
          {earliestBarDate && latestBarDate
            ? `样本库 ${earliestBarDate} ~ ${latestBarDate}（${availableBarCount} 交易日）`
            : '正在准备历史样本...'}
          {isBackfilling && ' · 正在补拉10年历史...'}
        </div>
      </div>

      {!audit ? (
        <div className="diag-box" style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
          {isBackfilling
            ? `正在拉取更早历史日线以生成 ${windowYears} 年期多开局体检，请稍候...`
            : `当前可用日线跨度（${earliestBarDate} ~ ${latestBarDate}）不足以组成完整的 ${windowYears} 年期滚动窗口，可切换为「1年期」或「2年期」。`}
        </div>
      ) : (
        <>
          {/* 1. Aggregate Scorecard (6 KPI Cards) */}
          <div id="rolling-kpi-grid" className="bt-kpi-grid">
            <div className="bt-kpi-card">
              <div className="bt-kpi-label">
                {audit.windowCount} 个 {audit.windowYears}年期开局胜率
              </div>
              <div id="rolling-win-rate" className="bt-kpi-val mono up">
                {audit.positiveRatePct.toFixed(1)}%
                <span style={{ fontSize: 12, fontWeight: 600, marginLeft: 4 }}>正收益</span>
              </div>
              <div className="bt-kpi-sub mono">
                跑赢死拿 <strong>{audit.beatBhRatePct.toFixed(1)}%</strong> · 夏普胜率{' '}
                {audit.beatBhSharpeRatePct.toFixed(0)}%
              </div>
            </div>

            <div className="bt-kpi-card">
              <div className="bt-kpi-label">中位年化 (CAGR)</div>
              <div
                id="rolling-median-cagr"
                className={`bt-kpi-val mono ${audit.medianCagrPct >= 0 ? 'up' : 'down'}`}
              >
                {fmtSigned(audit.medianCagrPct)}
              </div>
              <div className="bt-kpi-sub mono">
                死拿中位 {fmtSigned(audit.bhMedianCagrPct)} · P10~P90{' '}
                {audit.p10CagrPct.toFixed(1)}% ~ {audit.p90CagrPct.toFixed(1)}%
              </div>
            </div>

            <div className="bt-kpi-card">
              <div className="bt-kpi-label">平均最大回撤</div>
              <div className="bt-kpi-val mono down">{audit.meanMaxDdPct.toFixed(2)}%</div>
              <div className="bt-kpi-sub mono">
                死拿均回撤 {audit.bhMeanMaxDdPct.toFixed(2)}% · 平均少跌{' '}
                <strong className={audit.avgDdSavedPct >= 0 ? 'up' : 'down'}>
                  {audit.avgDdSavedPct >= 0 ? '+' : ''}
                  {audit.avgDdSavedPct.toFixed(2)}%
                </strong>
              </div>
            </div>

            <div className="bt-kpi-card">
              <div className="bt-kpi-label">中位夏普比率 (Rf=2%)</div>
              <div className="bt-kpi-val mono">
                {audit.medianSharpe !== null ? audit.medianSharpe.toFixed(2) : '--'}
              </div>
              <div className="bt-kpi-sub mono">
                同期死拿中位夏普 {audit.bhMedianSharpe !== null ? audit.bhMedianSharpe.toFixed(2) : '--'}
              </div>
            </div>

            <div className="bt-kpi-card">
              <div className="bt-kpi-label">现金池峰值占用压力</div>
              <div className="bt-kpi-val mono" style={{ fontSize: 16 }}>
                最大 {fmtWan(audit.peakCashUsedMax)}
              </div>
              <div className="bt-kpi-sub mono">
                90%分位 {fmtWan(audit.peakCashUsedP90)} · 最极低余 {fmtWan(audit.minCashWorst)} · 触红线{' '}
                {audit.cashFloorHitRatePct.toFixed(0)}%
              </div>
            </div>

            <div className="bt-kpi-card">
              <div className="bt-kpi-label">最差地狱 vs 最佳开局</div>
              <div className="bt-kpi-val mono" style={{ fontSize: 15 }}>
                <span className={audit.worstOpening.cagrPct >= 0 ? 'up' : 'down'}>
                  {fmtSigned(audit.worstOpening.cagrPct)}
                </span>
                <span style={{ color: 'var(--text-faint)', margin: '0 4px' }}>~</span>
                <span className={audit.bestOpening.cagrPct >= 0 ? 'up' : 'down'}>
                  {fmtSigned(audit.bestOpening.cagrPct)}
                </span>
              </div>
              <div className="bt-kpi-sub mono">
                最差开局 {audit.worstOpening.entryDate} · 最佳 {audit.bestOpening.entryDate}
              </div>
            </div>
          </div>

          {/* 2. Interactive Historical Opening CAGR Distribution Chart */}
          <RollingCagrChart
            samples={audit.samples}
            medianCagr={audit.medianCagrPct}
            onSelectSample={(s) => onDrillDownOpening(s.entryDate, s.endDate)}
          />

          {/* 3. Funnel Tier Trigger Frequencies (L1~L4) */}
          <div className="rolling-funnel-card">
            <div className="rolling-section-head">
              <strong>四阶宽漏斗历史触发频次（全 {audit.windowCount} 个开局）</strong>
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                衡量 L1~L4 实际触达率与防半山腰打穿能力
              </span>
            </div>
            <div className="rolling-tier-grid mono">
              {[0, 1, 2, 3].map((k) => {
                const rate = audit.tierHitRatePct[k];
                const avgBuys = audit.tierAvgBuysPerWindow[k];
                const windowsHit = audit.tierHitWindows[k];
                return (
                  <div key={k} className="rolling-tier-item">
                    <div className="rolling-tier-top">
                      <strong>L{k + 1} 档</strong>
                      <span>
                        {rate.toFixed(0)}% 开局触发（{windowsHit}/{audit.windowCount}）
                      </span>
                    </div>
                    <div className="rolling-tier-track">
                      <div
                        className={`rolling-tier-fill tier-${k + 1}`}
                        style={{ width: `${Math.min(100, Math.max(rate > 0 ? 4 : 0, rate))}%` }}
                      />
                    </div>
                    <div className="rolling-tier-sub">
                      平均每开局成交 {avgBuys.toFixed(1)} 次
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Extreme Benchmark Cards with 1-Click Drill-Down */}
          <div className="rolling-extremes-grid">
            {[
              {
                id: 'btn-drill-worst',
                title: '最差地狱开局',
                icon: <Flame size={13} style={{ color: 'var(--down-color)' }} />,
                sample: audit.worstOpening,
                accentClass: 'down',
                headline: `年化 ${fmtSigned(audit.worstOpening.cagrPct)}`,
                sub: `总收益 ${fmtSigned(audit.worstOpening.totalReturnPct)} · 死拿 ${fmtSigned(audit.worstOpening.bhTotalReturnPct)} · 回撤 ${audit.worstOpening.maxDrawdownPct.toFixed(1)}%`,
              },
              {
                id: 'btn-drill-dd',
                title: '最大回撤开局',
                icon: <ShieldAlert size={13} style={{ color: 'var(--r4-sell-color)' }} />,
                sample: audit.deepestDdOpening,
                accentClass: 'down',
                headline: `回撤 ${audit.deepestDdOpening.maxDrawdownPct.toFixed(2)}%`,
                sub: `同期死拿回撤 ${audit.deepestDdOpening.bhMaxDrawdownPct.toFixed(2)}% · 最高触达 L${audit.deepestDdOpening.maxTierReached}`,
              },
              {
                id: 'btn-drill-alpha',
                title: '最大超额开局（胜死拿）',
                icon: <Sparkles size={13} style={{ color: 'var(--r4-buy-color)' }} />,
                sample: audit.bestAlphaOpening,
                accentClass: 'up',
                headline: `超额 ${fmtSigned(audit.bestAlphaOpening.alphaReturnPct)}`,
                sub: `策略 ${fmtSigned(audit.bestAlphaOpening.totalReturnPct)} vs 死拿 ${fmtSigned(audit.bestAlphaOpening.bhTotalReturnPct)}`,
              },
              {
                id: 'btn-drill-best',
                title: '最佳顺风开局',
                icon: <TrendingUp size={13} style={{ color: 'var(--up-color)' }} />,
                sample: audit.bestOpening,
                accentClass: 'up',
                headline: `年化 ${fmtSigned(audit.bestOpening.cagrPct)}`,
                sub: `总收益 ${fmtSigned(audit.bestOpening.totalReturnPct)} · 死拿 ${fmtSigned(audit.bestOpening.bhTotalReturnPct)}`,
              },
            ].map((card) => (
              <button
                key={card.id}
                id={card.id}
                type="button"
                className="rolling-extreme-card"
                onClick={() => onDrillDownOpening(card.sample.entryDate, card.sample.endDate)}
              >
                <div className="rolling-extreme-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
                    {card.icon}
                    {card.title}
                  </span>
                  <span className="rolling-drill-link">
                    查看明细 <ArrowUpRight size={12} />
                  </span>
                </div>
                <div className="rolling-extreme-main mono">
                  <span className={card.accentClass} style={{ fontWeight: 700, fontSize: 15 }}>
                    {card.headline}
                  </span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {card.sample.entryDate} → {card.sample.endDate}
                  </span>
                </div>
                <div className="rolling-extreme-sub mono">{card.sub}</div>
              </button>
            ))}
          </div>

          {/* 5. Full Sortable Openings Ledger */}
          <div className="bt-trades-section">
            <div className="bt-trades-header">
              <strong style={{ fontSize: 13 }}>
                全部 {audit.windowCount} 个滚动开局成绩单（点击任意行查看单区间明细）
              </strong>
              <div className="bt-filter-tabs">
                {(
                  [
                    ['date', '按时间'],
                    ['worst', '最差优先'],
                    ['best', '最佳优先'],
                    ['dd', '回撤最深'],
                    ['alpha', '超额最大'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={`seg-btn ${sortKey === k ? 'active' : ''}`}
                    onClick={() => setSortKey(k)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bt-table-wrap">
              <table className="signal-table bt-trade-table">
                <thead>
                  <tr>
                    <th style={{ width: 175 }}>开局 → 结束</th>
                    <th style={{ width: 92 }}>开局价/息</th>
                    <th style={{ width: 82 }}>策略年化</th>
                    <th style={{ width: 82 }}>死拿年化</th>
                    <th style={{ width: 82 }}>超额总收益</th>
                    <th style={{ width: 84 }}>最大回撤</th>
                    <th style={{ width: 62 }}>夏普</th>
                    <th style={{ width: 84 }}>最高档/买次</th>
                    <th style={{ width: 88 }}>峰值用现</th>
                  </tr>
                </thead>
                <tbody className="mono">
                  {sortedSamples.map((s) => (
                    <tr
                      key={s.entryDate}
                      className="clickable-row"
                      onClick={() => onDrillDownOpening(s.entryDate, s.endDate)}
                      title="点击下钻查看该开局完整净值曲线与逐笔交易"
                    >
                      <td>
                        {s.entryDate} → {s.endDate}
                      </td>
                      <td>
                        {s.entryRawPrice.toFixed(2)} / {s.entryDyPct.toFixed(1)}%
                      </td>
                      <td className={s.cagrPct >= 0 ? 'up' : 'down'} style={{ fontWeight: 600 }}>
                        {fmtSigned(s.cagrPct)}
                      </td>
                      <td className={s.bhCagrPct >= 0 ? 'up' : 'down'}>{fmtSigned(s.bhCagrPct)}</td>
                      <td className={s.alphaReturnPct >= 0 ? 'up' : 'down'} style={{ fontWeight: 600 }}>
                        {fmtSigned(s.alphaReturnPct)}
                      </td>
                      <td className="down">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                          <TrendingDown size={11} />
                          {s.maxDrawdownPct.toFixed(1)}%
                        </span>
                      </td>
                      <td>{s.sharpe !== null ? s.sharpe.toFixed(2) : '--'}</td>
                      <td>
                        L{s.maxTierReached} / {s.buyCount}次
                      </td>
                      <td>{fmtWan(s.maxCashUsed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
