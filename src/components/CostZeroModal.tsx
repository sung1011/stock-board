import { useEffect, useMemo, useState } from 'react';
import { Snowflake, X } from 'lucide-react';
import {
  buildPortfolioCostToZeroReport,
  type CostZeroYearPoint,
} from '../engine/costToZero';
import type {
  StockAnalysis,
  StockPosition,
  TradeJournalEntry,
} from '../types/stock';

interface CostZeroModalProps {
  analyses: StockAnalysis[];
  tradeJournal: TradeJournalEntry[];
  initialFocusCode?: string;
  onUpdatePosition: (code: string, patch: Partial<StockPosition>) => void;
  onClose: () => void;
}

function fmtWan(rmb: number, signed = false): string {
  const wan = rmb / 10000;
  const prefix = signed && wan > 0 ? '+' : '';
  return `${prefix}${wan.toFixed(2)}万`;
}

interface CostZeroCurveSvgProps {
  curve: CostZeroYearPoint[];
  isPortfolio: boolean;
  unitLabel: string;
  targetYearPureDiv: number | null;
  targetYearWithT: number | null;
}

function CostZeroCurveSvg({
  curve,
  isPortfolio,
  unitLabel,
  targetYearPureDiv,
  targetYearWithT,
}: CostZeroCurveSvgProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 216;
  const padL = 54;
  const padR = 18;
  const padT = 18;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const n = curve.length;
  const maxIdx = Math.max(1, n - 1);

  const getVal = (pt: CostZeroYearPoint, kind: 'pure' | 'withT') => {
    const raw = kind === 'pure' ? pt.pureDivNetCostRmb : pt.withTNetCostRmb;
    const ps = kind === 'pure' ? pt.pureDivPerShare : pt.withTPerShare;
    return isPortfolio ? raw / 10000 : ps;
  };

  const metrics = useMemo(() => {
    let hi = 1;
    let lo = 0;
    for (const pt of curve) {
      const p = isPortfolio ? pt.pureDivNetCostRmb / 10000 : pt.pureDivPerShare;
      const t = isPortfolio ? pt.withTNetCostRmb / 10000 : pt.withTPerShare;
      hi = Math.max(hi, p, t);
      lo = Math.min(lo, p, t);
    }
    // Clamp deep negative tail so the 0-line stays prominent visually
    lo = Math.max(lo, -hi * 0.38);
    const maxV = hi * 1.1;
    const minV = Math.min(-hi * 0.08, lo * 1.1);
    const range = Math.max(0.1, maxV - minV);

    const toX = (i: number) => padL + (i / maxIdx) * plotW;
    const toY = (v: number) =>
      padT + ((maxV - Math.max(minV, Math.min(maxV, v))) / range) * plotH;

    const purePts = curve
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(isPortfolio ? pt.pureDivNetCostRmb / 10000 : pt.pureDivPerShare).toFixed(1)}`)
      .join(' ');
    const withTPts = curve
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(isPortfolio ? pt.withTNetCostRmb / 10000 : pt.withTPerShare).toFixed(1)}`)
      .join(' ');

    return {
      minV,
      maxV,
      range,
      zeroY: toY(0),
      purePts,
      withTPts,
      yTicks: [maxV, maxV / 2, 0],
    };
  }, [curve, isPortfolio, maxIdx, plotW, plotH]);

  const toX = (i: number) => padL + (i / maxIdx) * plotW;
  const toY = (v: number) =>
    padT +
    ((metrics.maxV - Math.max(metrics.minV, Math.min(metrics.maxV, v))) / metrics.range) *
      plotH;

  const activeIdx =
    hoverIdx !== null ? Math.min(n - 1, Math.max(0, hoverIdx)) : Math.min(10, n - 1);
  const activePt = curve[activeIdx];
  const activeX = toX(activeIdx);
  const activePure = getVal(activePt, 'pure');
  const activeWithT = getVal(activePt, 'withT');

  return (
    <div className="bt-equity-wrap">
      <div className="bt-equity-legend mono">
        <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
          {activePt.calendarYear} 年（第 {activePt.yearOffset} 年）
        </span>
        <span>
          <span className="sector-legend-dash" style={{ marginRight: 5 }} />
          纯吃息净成本:{' '}
          <strong style={{ color: activePure <= 0 ? 'var(--r4-buy-color)' : 'var(--text-primary)' }}>
            {activePure <= 0 ? `已归零 (${activePure.toFixed(2)}${unitLabel})` : `${activePure.toFixed(2)}${unitLabel}`}
          </strong>
        </span>
        <span>
          <span className="legend-dot" style={{ background: 'var(--sell-color)', height: 3, marginRight: 5 }} />
          含息+做T 净成本:{' '}
          <strong style={{ color: activeWithT <= 0 ? 'var(--r4-buy-color)' : 'var(--sell-color)' }}>
            {activeWithT <= 0 ? `已归零 (${activeWithT.toFixed(2)}${unitLabel})` : `${activeWithT.toFixed(2)}${unitLabel}`}
          </strong>
        </span>
      </div>

      <svg
        id="cost-zero-curve-svg"
        className="bt-equity-svg"
        style={{ height }}
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const ratio = Math.min(1, Math.max(0, (relX - padL) / plotW));
          setHoverIdx(Math.round(ratio * maxIdx));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Shaded zero-cost freedom zone below 0 */}
        <rect
          x={padL}
          y={metrics.zeroY.toFixed(1)}
          width={plotW}
          height={Math.max(0, height - padB - metrics.zeroY)}
          fill="var(--r4-buy-bg)"
          opacity="0.75"
        />

        {metrics.yTicks.map((tick, i) => {
          const y = toY(tick);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y.toFixed(1)}
                x2={width - padR}
                y2={y.toFixed(1)}
                stroke={tick === 0 ? 'var(--r4-buy-color)' : 'var(--border-hairline)'}
                strokeWidth={tick === 0 ? 1.4 : 1}
                strokeDasharray={tick === 0 ? '5 3' : undefined}
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill={tick === 0 ? 'var(--r4-buy-color)' : 'var(--text-muted)'}
                fontWeight={tick === 0 ? '700' : '400'}
                className="mono"
              >
                {tick.toFixed(tick === 0 ? 0 : 1)}
                {unitLabel}
              </text>
            </g>
          );
        })}

        <text
          x={padL + 8}
          y={height - padB - 6}
          textAnchor="start"
          fontSize="10"
          fontWeight="700"
          fill="var(--r4-buy-color)"
        >
          0 元归零线（以下为永久零成本收息区）
        </text>

        {/* Pure Dividend Curve */}
        <path
          d={metrics.purePts}
          fill="none"
          stroke="var(--text-muted)"
          strokeWidth="1.6"
          strokeDasharray="4 3"
        />

        {/* Dividend + Swing-T Curve */}
        <path
          d={metrics.withTPts}
          fill="none"
          stroke="var(--sell-color)"
          strokeWidth="2.3"
          strokeLinejoin="round"
        />

        {/* Zero-crossing year milestone pills */}
        {targetYearWithT !== null &&
          targetYearWithT >= curve[0].calendarYear &&
          targetYearWithT <= curve[n - 1].calendarYear && (
            <g>
              <circle
                cx={toX(targetYearWithT - curve[0].calendarYear).toFixed(1)}
                cy={metrics.zeroY.toFixed(1)}
                r="4.5"
                fill="var(--sell-color)"
                stroke="var(--bg-surface)"
                strokeWidth="1.5"
              />
              <text
                x={toX(targetYearWithT - curve[0].calendarYear).toFixed(1)}
                y={(metrics.zeroY + 14).toFixed(1)}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="var(--sell-color)"
                className="mono"
              >
                {targetYearWithT} 含T归零
              </text>
            </g>
          )}

        {targetYearPureDiv !== null &&
          targetYearPureDiv !== targetYearWithT &&
          targetYearPureDiv >= curve[0].calendarYear &&
          targetYearPureDiv <= curve[n - 1].calendarYear && (
            <g>
              <circle
                cx={toX(targetYearPureDiv - curve[0].calendarYear).toFixed(1)}
                cy={metrics.zeroY.toFixed(1)}
                r="4"
                fill="var(--text-muted)"
                stroke="var(--bg-surface)"
                strokeWidth="1.4"
              />
              <text
                x={toX(targetYearPureDiv - curve[0].calendarYear).toFixed(1)}
                y={(metrics.zeroY + 14).toFixed(1)}
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                fill="var(--text-muted)"
                className="mono"
              >
                {targetYearPureDiv} 纯吃息
              </text>
            </g>
          )}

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
        <circle cx={activeX.toFixed(1)} cy={toY(activePure).toFixed(1)} r="3.2" fill="var(--text-muted)" />
        <circle cx={activeX.toFixed(1)} cy={toY(activeWithT).toFixed(1)} r="4" fill="var(--sell-color)" />

        {/* X-axis year ticks */}
        {[0, Math.round(maxIdx * 0.25), Math.round(maxIdx * 0.5), Math.round(maxIdx * 0.75), maxIdx].map(
          (idx) => (
            <text
              key={`yr-${idx}`}
              x={toX(idx).toFixed(1)}
              y={height - 6}
              textAnchor="middle"
              fontSize="10"
              fill="var(--text-muted)"
              className="mono"
            >
              {curve[idx].calendarYear}
            </text>
          ),
        )}
      </svg>
    </div>
  );
}

export function CostZeroModal({
  analyses,
  tradeJournal,
  initialFocusCode,
  onUpdatePosition,
  onClose,
}: CostZeroModalProps) {
  const [annualTBoostPct, setAnnualTBoostPct] = useState(2.5);
  const [divGrowthPct, setDivGrowthPct] = useState(0);
  const [focusScope, setFocusScope] = useState<'portfolio' | string>(
    analyses.length >= 2 ? 'portfolio' : (initialFocusCode ?? analyses[0]?.position.code ?? 'portfolio'),
  );

  const report = useMemo(
    () =>
      buildPortfolioCostToZeroReport(analyses, tradeJournal, {
        annualTBoostPct,
        divGrowthPct,
        maxYears: 20,
      }),
    [analyses, tradeJournal, annualTBoostPct, divGrowthPct],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const focusedStock =
    focusScope === 'portfolio'
      ? null
      : (report.items.find((i) => i.code === focusScope) ?? null);

  const activeCurve = focusedStock ? focusedStock.curve : report.curve;
  const activePureYear = focusedStock ? focusedStock.targetYearPureDiv : report.targetYearPureDiv;
  const activeWithTYear = focusedStock ? focusedStock.targetYearWithT : report.targetYearWithT;

  const portDivPct =
    report.grossInitialCostRmb > 0
      ? Math.max(0, Math.min(100, (report.totalDivReceivedRmb / report.grossInitialCostRmb) * 100))
      : 0;
  const portTPct =
    report.grossInitialCostRmb > 0
      ? Math.max(
          0,
          Math.min(100 - portDivPct, (Math.max(0, report.totalTPnlRmb) / report.grossInitialCostRmb) * 100),
        )
      : 0;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="cost-zero-modal"
        className="modal-card bt-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="含息含 T 成本归零全景推演"
      >
        <div className="panel-header">
          <div className="bt-header-main">
            <h2 className="panel-title">
              <Snowflake size={15} style={{ color: 'var(--sell-color)' }} />
              含息含 T 成本归零 · 全景心态锚
            </h2>
            <span className="badge badge-r4-buy mono">{report.milestoneLabel}</span>
          </div>
          <button type="button" className="btn btn-icon btn-sm" aria-label="关闭" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body bt-modal-body">
          {/* 1. Full Portfolio Master Progress Bar */}
          <div className="cz-modal-hero">
            <div className="cz-progress-head mono">
              <span style={{ fontSize: 13 }}>
                全组合成本归零总进度：
                <strong id="cz-modal-progress">
                  {report.rawRecoveryPct >= 100
                    ? `${report.rawRecoveryPct.toFixed(1)}% (全组合零成本)`
                    : `${report.progressPct.toFixed(1)}%`}
                </strong>
              </span>
              <span style={{ color: 'var(--text-muted)' }}>
                累计已收回 {fmtWan(report.totalRecoveredRmb)} / 初始底仓 {fmtWan(report.grossInitialCostRmb)}
              </span>
            </div>

            <div className="cz-track lg">
              <div className="cz-fill-div" style={{ width: `${portDivPct}%` }} />
              <div className="cz-fill-t" style={{ left: `${portDivPct}%`, width: `${portTPct}%` }} />
              <span className="cz-tick" style={{ left: '25%' }} />
              <span className="cz-tick" style={{ left: '50%' }} />
              <span className="cz-tick" style={{ left: '75%' }} />
            </div>

            <div className="cz-ticks-labels mono">
              <span>0% 起点</span>
              <span>25% 筑底安全垫</span>
              <span>50% 半价持仓</span>
              <span>75% 铁血防线</span>
              <span>100% 永动收息股</span>
            </div>
          </div>

          {/* 2. 4-Card Summary Scorecard */}
          <div className="journal-kpi-grid">
            <div className="bt-kpi-card">
              <span className="bt-kpi-label">剩余净风险本金</span>
              <span className="bt-kpi-val mono">
                {report.remainingNetCostRmb <= 0 ? '0.00万' : fmtWan(report.remainingNetCostRmb)}
              </span>
              <span className="bt-kpi-sub mono">
                当前市值 {fmtWan(report.totalMarketValueRmb)} · 安全垫 {report.safetyCushionPct >= 0 ? '+' : ''}
                {report.safetyCushionPct.toFixed(1)}%
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">已领分红 + 已落袋做T</span>
              <span className="bt-kpi-val mono" style={{ color: 'var(--r4-buy-color)' }}>
                +{fmtWan(report.totalRecoveredRmb)}
              </span>
              <span className="bt-kpi-sub mono">
                分红 {fmtWan(report.totalDivReceivedRmb)} · 做T {fmtWan(report.totalTPnlRmb, true)}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">纯吃息预计归零</span>
              <span className="bt-kpi-val mono">
                {report.yearsPureDiv !== null ? `${report.yearsPureDiv.toFixed(1)} 年` : '--'}
              </span>
              <span className="bt-kpi-sub mono">
                {report.targetYearPureDiv ? `约 ${report.targetYearPureDiv} 年 · ` : ''}年收息{' '}
                {fmtWan(report.totalAnnualDivRmb)}
              </span>
            </div>

            <div className="bt-kpi-card">
              <span className="bt-kpi-label">含 S6棘轮 做T 加速归零</span>
              <span className="bt-kpi-val mono" style={{ color: 'var(--sell-color)' }}>
                {report.yearsWithT !== null ? `${report.yearsWithT.toFixed(1)} 年` : '--'}
              </span>
              <span className="bt-kpi-sub mono">
                {report.targetYearWithT ? `约 ${report.targetYearWithT} 年` : '--'}
                {report.yearsSavedByT !== null && report.yearsSavedByT > 0.1
                  ? ` · 提前 ${report.yearsSavedByT.toFixed(1)} 年`
                  : ''}
              </span>
            </div>
          </div>

          {/* 3. Projection Sliders & Curve Scope Switcher */}
          <div className="sandbox-controls-card">
            <div className="sandbox-sliders-grid">
              <label className="sandbox-slider-field">
                <div className="sandbox-slider-head">
                  <span>预期 S6棘轮 年化做T 增厚率</span>
                  <strong className="mono" style={{ color: 'var(--sell-color)' }}>
                    +{annualTBoostPct.toFixed(1)}% / 年
                  </strong>
                </div>
                <input
                  id="slider-cz-tboost"
                  type="range"
                  min={0}
                  max={6}
                  step={0.5}
                  value={annualTBoostPct}
                  onChange={(e) => setAnnualTBoostPct(Number(e.target.value))}
                />
              </label>

              <label className="sandbox-slider-field">
                <div className="sandbox-slider-head">
                  <span>预期年股息增长率（保守默认 0%）</span>
                  <strong className={`mono ${divGrowthPct > 0 ? 'up' : divGrowthPct < 0 ? 'down' : 'flat'}`}>
                    {divGrowthPct > 0 ? `+${divGrowthPct}%` : `${divGrowthPct}%`} / 年
                  </strong>
                </div>
                <input
                  id="slider-cz-divgrowth"
                  type="range"
                  min={-4}
                  max={8}
                  step={1}
                  value={divGrowthPct}
                  onChange={(e) => setDivGrowthPct(Number(e.target.value))}
                />
              </label>
            </div>

            <div className="sandbox-presets-row">
              <span className="rolling-control-label">曲线视角</span>
              <div className="sandbox-preset-pills">
                <button
                  type="button"
                  className={`sandbox-preset-btn ${focusScope === 'portfolio' ? 'active' : ''}`}
                  onClick={() => setFocusScope('portfolio')}
                >
                  全组合汇总 (万元)
                </button>
                {report.items.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    className={`sandbox-preset-btn ${focusScope === item.code ? 'active' : ''}`}
                    onClick={() => setFocusScope(item.code)}
                  >
                    {item.name} (元/股)
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4. Multi-Year Amortization SVG Chart */}
          <CostZeroCurveSvg
            curve={activeCurve}
            isPortfolio={focusedStock === null}
            unitLabel={focusedStock ? '元' : '万'}
            targetYearPureDiv={activePureYear}
            targetYearWithT={activeWithTYear}
          />

          {/* 5. Per-Stock Inline Calibration Table */}
          <div>
            <div className="bt-log-header">
              <strong style={{ fontSize: 12.5 }}>各持仓底仓成本校准与归零台账（修改即时保存）</strong>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                实盘台账中的分红与做T盈亏会自动累加，无需重复录入
              </span>
            </div>
            <div className="bt-table-wrap" style={{ maxHeight: 280 }}>
              <table id="cost-zero-table" className="bt-table">
                <thead>
                  <tr>
                    <th>标的</th>
                    <th>底仓均价(元)</th>
                    <th>启用前分红(元)</th>
                    <th>启用前做T(元)</th>
                    <th>含息含T净成本</th>
                    <th>归零进度</th>
                    <th>纯吃息 / 含T 归零</th>
                  </tr>
                </thead>
                <tbody className="mono">
                  {report.items.map((item) => {
                    const pos = analyses.find((a) => a.position.code === item.code)?.position;
                    return (
                      <tr key={item.code}>
                        <td>
                          <strong>{item.name}</strong>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            {item.totalShares}股 · 现价 {item.livePrice.toFixed(2)}
                          </div>
                        </td>
                        <td>
                          <input
                            type="number"
                            step={0.1}
                            min={0}
                            className="input cz-tbl-input"
                            value={pos?.baseCostPrice ?? ''}
                            placeholder={item.livePrice.toFixed(2)}
                            onChange={(e) => {
                              const v = e.target.value.trim();
                              onUpdatePosition(item.code, {
                                baseCostPrice: v === '' ? null : Math.max(0.01, Number(v) || 0),
                              });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step={500}
                            min={0}
                            className="input cz-tbl-input"
                            value={pos?.priorDivReceived ?? 0}
                            onChange={(e) =>
                              onUpdatePosition(item.code, {
                                priorDivReceived: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step={500}
                            className="input cz-tbl-input"
                            value={pos?.priorTPnl ?? 0}
                            onChange={(e) =>
                              onUpdatePosition(item.code, {
                                priorTPnl: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </td>
                        <td>
                          <strong
                            style={{
                              color:
                                item.effectiveCostPerShare <= 0
                                  ? 'var(--r4-buy-color)'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {item.effectiveCostPerShare.toFixed(2)}
                          </strong>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            安全垫 {item.safetyCushionPct >= 0 ? '+' : ''}
                            {item.safetyCushionPct.toFixed(1)}%
                          </div>
                        </td>
                        <td>
                          <strong>{item.progressPct.toFixed(1)}%</strong>
                          <div className="rolling-tier-track" style={{ marginTop: 4, width: 72 }}>
                            <div
                              className="rolling-tier-fill tier-2"
                              style={{ width: `${item.progressPct}%` }}
                            />
                          </div>
                        </td>
                        <td>
                          <div>
                            {item.yearsPureDiv !== null ? `${item.yearsPureDiv.toFixed(1)}年` : '--'} /{' '}
                            <strong style={{ color: 'var(--sell-color)' }}>
                              {item.yearsWithT !== null ? `${item.yearsWithT.toFixed(1)}年` : '--'}
                            </strong>
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--r4-buy-color)' }}>
                            {item.targetYearWithT ? `约 ${item.targetYearWithT} 归零` : '--'}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            口径：含息含T净成本 = (初始底仓成本 + T仓成本 - 累计实领分红 - 累计做T净盈亏) ÷ 总持股数
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
