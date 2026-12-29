import { useMemo, useState } from 'react';
import { PencilLine, Snowflake, Sparkles } from 'lucide-react';
import { computeStockCostToZero } from '../engine/costToZero';
import type { StockAnalysis, StockPosition, TradeJournalEntry } from '../types/stock';

interface CostZeroCardProps {
  analysis: StockAnalysis;
  tradeJournal: TradeJournalEntry[];
  onUpdatePosition: (code: string, patch: Partial<StockPosition>) => void;
  onOpenFullModal: () => void;
}

function fmtRmbShort(v: number): string {
  if (Math.abs(v) >= 10000) return `${(v / 10000).toFixed(2)}万`;
  return `${Math.round(v).toLocaleString('zh-CN')}元`;
}

export function CostZeroCard({
  analysis,
  tradeJournal,
  onUpdatePosition,
  onOpenFullModal,
}: CostZeroCardProps) {
  const [editing, setEditing] = useState(false);

  const stat = useMemo(
    () =>
      computeStockCostToZero(analysis, tradeJournal, {
        annualTBoostPct: 2.5,
        divGrowthPct: 0,
      }),
    [analysis, tradeJournal],
  );

  const { position } = analysis;
  const divSharePct =
    stat.grossInitialCostRmb > 0
      ? Math.max(0, Math.min(100, (stat.totalDivReceivedRmb / stat.grossInitialCostRmb) * 100))
      : 0;
  const tSharePct =
    stat.grossInitialCostRmb > 0
      ? Math.max(
          0,
          Math.min(100 - divSharePct, (Math.max(0, stat.totalTPnlRmb) / stat.grossInitialCostRmb) * 100),
        )
      : 0;

  return (
    <div id="cost-zero-card" className="panel">
      <div className="panel-header">
        <h2 className="panel-title">
          <Snowflake size={14} style={{ color: 'var(--sell-color)' }} />
          含息含 T 成本归零
        </h2>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <button
            id="btn-toggle-cost-edit"
            type="button"
            className="btn btn-sm"
            onClick={() => setEditing((v) => !v)}
            title="填写你的真实底仓买入均价、启用前历史分红与历史做 T 盈亏"
          >
            <PencilLine size={11} />
            {editing ? '收起' : '校准'}
          </button>
          <button
            id="btn-open-cost-zero-modal"
            type="button"
            className="btn btn-sm"
            onClick={onOpenFullModal}
            title="打开全组合含息含 T 成本归零逐年曲线与参数推演"
          >
            <Sparkles size={11} />
            全景
          </button>
        </div>
      </div>

      <div className="card-body" style={{ gap: 10 }}>
        {/* Main Effective Cost vs Live Price Anchor */}
        <div className="cz-hero-row">
          <div className="cz-cost-main">
            <span className="cz-label">
              含息含T净成本
              {!stat.hasCustomBaseCost && (
                <span style={{ marginLeft: 4, opacity: 0.75 }}>(按现价起算)</span>
              )}
            </span>
            <div className="cz-price-line mono">
              <strong
                id="cz-effective-cost"
                style={{
                  color:
                    stat.effectiveCostPerShare <= 0
                      ? 'var(--r4-buy-color)'
                      : 'var(--text-primary)',
                }}
              >
                {stat.effectiveCostPerShare <= 0
                  ? `${stat.effectiveCostPerShare.toFixed(2)} 元`
                  : `${stat.effectiveCostPerShare.toFixed(2)} 元`}
              </strong>
              <span className="cz-orig-cost">初始 {stat.baseCostPriceUsed.toFixed(2)}</span>
            </div>
          </div>

          <div className="cz-cushion-box">
            <span
              className={`badge ${
                stat.milestone === 'zero_achieved' || stat.milestone === 'iron_wall'
                  ? 'badge-r4-buy'
                  : stat.milestone === 'half_price' || stat.milestone === 'cushion_built'
                    ? 'badge-sell-soft'
                    : 'badge-neutral'
              }`}
            >
              {stat.milestoneLabel}
            </span>
            <span
              className="mono"
              style={{
                fontSize: 11,
                fontWeight: 600,
                color:
                  stat.safetyCushionPct >= 0 ? 'var(--r4-buy-color)' : 'var(--r4-sell-color)',
              }}
            >
              {stat.effectiveCostPerShare <= 0
                ? '零成本永动机'
                : stat.safetyCushionPct >= 0
                  ? `安全垫 +${stat.safetyCushionPct.toFixed(1)}%`
                  : `距净成本 ${stat.safetyCushionPct.toFixed(1)}%`}
            </span>
          </div>
        </div>

        {/* Two-Tone Milestone Progress Bar (Teal = Dividends, Blue = S6棘轮 T P&L) */}
        <div className="cz-progress-wrap">
          <div className="cz-progress-head mono">
            <span>
              归零进度{' '}
              <strong id="cz-progress-pct">
                {stat.rawRecoveryPct >= 100
                  ? `${stat.rawRecoveryPct.toFixed(1)}% (已超额回本)`
                  : `${stat.progressPct.toFixed(1)}%`}
              </strong>
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              剩余本金 {stat.remainingNetCostRmb <= 0 ? '0 元' : fmtRmbShort(stat.remainingNetCostRmb)}
            </span>
          </div>

          <div
            id="cost-zero-progress-bar"
            className="cz-track"
            role="progressbar"
            aria-valuenow={Math.round(stat.progressPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="含息含T成本归零进度"
          >
            <div className="cz-fill-div" style={{ width: `${divSharePct}%` }} />
            <div
              className="cz-fill-t"
              style={{ left: `${divSharePct}%`, width: `${tSharePct}%` }}
            />
            <span className="cz-tick" style={{ left: '25%' }} />
            <span className="cz-tick" style={{ left: '50%' }} />
            <span className="cz-tick" style={{ left: '75%' }} />
          </div>

          <div className="cz-ticks-labels mono">
            <span>0%</span>
            <span>25% 筑垫</span>
            <span>50% 半价</span>
            <span>75% 铁壁</span>
            <span>100% 归零</span>
          </div>
        </div>

        {/* Breakdown & Countdown Footer */}
        <div className="cz-meta-strip mono">
          <span>
            <i className="cz-dot div" />
            分红 -{stat.divReductionPerShare.toFixed(2)}元 ({fmtRmbShort(stat.totalDivReceivedRmb)})
          </span>
          <span>
            <i className="cz-dot t" />
            做T {stat.tReductionPerShare >= 0 ? '-' : '+'}
            {Math.abs(stat.tReductionPerShare).toFixed(2)}元 ({fmtRmbShort(stat.totalTPnlRmb)})
          </span>
        </div>

        <div className="cz-countdown-box mono">
          {stat.remainingNetCostRmb <= 0 ? (
            <strong style={{ color: 'var(--r4-buy-color)' }}>
              已彻底归零！每年躺收预计免税分红 {fmtRmbShort(stat.annualDivIncomeRmb)}
            </strong>
          ) : (
            <>
              <div>
                纯吃息归零：
                <strong>
                  {stat.yearsPureDiv !== null
                    ? `约 ${stat.yearsPureDiv.toFixed(1)} 年 (${stat.targetYearPureDiv}年)`
                    : '需派息数据'}
                </strong>
              </div>
              <div>
                含 S6棘轮 做T (2.5%/年)：
                <strong style={{ color: 'var(--sell-color)' }}>
                  {stat.yearsWithT !== null
                    ? `约 ${stat.yearsWithT.toFixed(1)} 年 (${stat.targetYearWithT}年)`
                    : '--'}
                </strong>
                {stat.yearsSavedByT !== null && stat.yearsSavedByT > 0.2 && (
                  <span style={{ color: 'var(--r4-buy-color)', marginLeft: 4 }}>
                    提前 {stat.yearsSavedByT.toFixed(1)} 年
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Inline Cost-Basis Calibration Drawer */}
        {editing && (
          <div id="cz-inline-editor" className="cz-editor-box">
            <div className="field">
              <label htmlFor="inp-cz-base-cost">底仓买入均价（元/股）</label>
              <input
                id="inp-cz-base-cost"
                type="number"
                step={0.1}
                min={0}
                className="input mono"
                value={position.baseCostPrice ?? ''}
                placeholder={`默认现价 ${stat.livePrice.toFixed(2)}`}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  onUpdatePosition(position.code, {
                    baseCostPrice: val === '' ? null : Math.max(0.01, Number(val) || 0),
                  });
                }}
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="inp-cz-prior-div">启用前已领分红（元）</label>
                <input
                  id="inp-cz-prior-div"
                  type="number"
                  step={500}
                  min={0}
                  className="input mono"
                  value={position.priorDivReceived ?? 0}
                  onChange={(e) =>
                    onUpdatePosition(position.code, {
                      priorDivReceived: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>

              <div className="field">
                <label htmlFor="inp-cz-prior-t">启用前做T盈亏（元）</label>
                <input
                  id="inp-cz-prior-t"
                  type="number"
                  step={500}
                  className="input mono"
                  value={position.priorTPnl ?? 0}
                  onChange={(e) =>
                    onUpdatePosition(position.code, {
                      priorTPnl: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
            </div>

            <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              实盘台账中每次记账「止盈复位」与「除息调价」会自动叠加（当前台账已累计分红{' '}
              {fmtRmbShort(stat.journalDivReceivedRmb)}、做T {fmtRmbShort(stat.journalTPnlRmb)}）。
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
