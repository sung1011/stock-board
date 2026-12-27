import { Plus, Radio } from 'lucide-react';
import { MAX_HOLDINGS } from '../config/defaults';
import type { AlertSeverity, StockAnalysis, StockPosition } from '../types/stock';

interface HoldingsRailProps {
  positions: StockPosition[];
  analyses: Record<string, StockAnalysis>;
  selectedCode: string;
  onSelect: (code: string) => void;
  onOpenAdd: () => void;
}

function getAlertBadgeClass(sev: AlertSeverity): string {
  switch (sev) {
    case 'trigger_buy':
      return 'badge-buy-solid';
    case 'trigger_sell':
      return 'badge-sell-solid';
    case 'near_buy':
      return 'badge-buy-soft';
    case 'near_sell':
      return 'badge-sell-soft';
    case 'r4_buy':
      return 'badge-r4-buy';
    case 'r4_sell':
      return 'badge-r4-sell';
    case 'bear_breaker':
      return 'badge-r4-sell';
    default:
      return 'badge-neutral';
  }
}

export function HoldingsRail({
  positions,
  analyses,
  selectedCode,
  onSelect,
  onOpenAdd,
}: HoldingsRailProps) {
  const triggeredCount = positions.filter((p) => {
    const sev = analyses[p.code]?.orderPlan.alertSeverity;
    return sev === 'trigger_buy' || sev === 'trigger_sell' || sev === 'near_buy' || sev === 'near_sell';
  }).length;

  return (
    <aside className="holdings-rail" aria-label="持仓多股看板">
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">
            <Radio size={14} />
            持仓信号看板
            <span className="badge badge-neutral mono">
              {positions.length}/{MAX_HOLDINGS}
            </span>
          </h2>
          {triggeredCount > 0 ? (
            <span className="badge badge-buy-solid">{triggeredCount} 信号</span>
          ) : (
            <button
              id="btn-rail-add"
              type="button"
              className="btn btn-sm"
              disabled={positions.length >= MAX_HOLDINGS}
              onClick={onOpenAdd}
              title="添加持仓股票"
            >
              <Plus size={13} />
              加股
            </button>
          )}
        </div>

        <div className="holdings-list">
          {positions.map((pos) => {
            const analysis = analyses[pos.code];
            const isSelected = pos.code === selectedCode;
            const q = analysis?.quote;
            const plan = analysis?.orderPlan;

            const chgClass = !q ? 'flat' : q.changePct > 0 ? 'up' : q.changePct < 0 ? 'down' : 'flat';

            // Progress bar: how close live price is to next buy level (within 10% band)
            let proximityPct = 0;
            let barColor = 'var(--border-strong)';
            if (plan?.nextSell && plan.nextSell.distancePct <= 0.08) {
              proximityPct = Math.max(8, Math.min(100, (1 - Math.max(0, plan.nextSell.distancePct) / 0.08) * 100));
              barColor = 'var(--sell-color)';
            } else if (plan?.nextBuy) {
              proximityPct = Math.max(8, Math.min(100, (1 - Math.max(0, plan.nextBuy.distancePct) / 0.1) * 100));
              barColor = plan.nextBuy.triggered || plan.nextBuy.distancePct <= 0.015 ? 'var(--buy-color)' : 'var(--text-muted)';
            }

            return (
              <button
                key={pos.code}
                id={`holding-card-${pos.code}`}
                type="button"
                className={`holding-row ${isSelected ? 'active' : ''}`}
                onClick={() => onSelect(pos.code)}
              >
                <div className="holding-top">
                  <div>
                    <span className="holding-name">{analysis?.position.name ?? pos.name}</span>
                    <span className="holding-code mono">{pos.code}</span>
                  </div>
                  <div className={`holding-price mono ${chgClass}`}>
                    {q ? q.price.toFixed(2) : '--'}
                  </div>
                </div>

                <div className="holding-mid mono">
                  <span>
                    {pos.tier > 0 ? `T仓 L${pos.tier}` : 'T仓空'} · 息{' '}
                    {plan ? `${(plan.dy * 100).toFixed(2)}%` : '--'}
                  </span>
                  <span className={chgClass}>
                    {q ? `${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(2)}%` : '加载中'}
                  </span>
                </div>

                {plan && (
                  <>
                    <div className="holding-alert-row">
                      <span className={`badge ${getAlertBadgeClass(plan.alertSeverity)} mono`}>
                        {plan.alertLabel}
                      </span>
                      {plan.r4Zone === 'golden_pit' && (
                        <span className="badge badge-r4-buy">R4 黄金坑</span>
                      )}
                      {plan.r4Zone === 'overheated' && (
                        <span className="badge badge-r4-sell">R4 过热</span>
                      )}
                      {plan.isBearMa60 && <span className="badge badge-r4-sell">熔断×1.5</span>}
                    </div>

                    <div className="ladder-mini-bar" title="距最近 B/S 触发点位进度">
                      <div
                        className="ladder-mini-fill"
                        style={{ width: `${proximityPct}%`, backgroundColor: barColor }}
                      />
                    </div>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Signal Summary Card */}
      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">S5-Pro × R4 纪律速查</h3>
        </div>
        <div className="card-body" style={{ fontSize: 12, color: 'var(--text-secondary)', gap: 7 }}>
          <div>
            <strong>四阶宽漏斗：</strong>4.0% / 6.5% / 9.5% / 13.0%（1-1-2-3 配比）
          </div>
          <div>
            <strong>双档止盈：</strong>L1/L2 +4.0% 全卖；L3/L4 +5.0% 卖三留一（现金&lt;红线全卖）
          </div>
          <div>
            <strong>估值门控：</strong>DY &lt; 4.0% 禁 L3/L4；破向下 MA60 步长 ×1.5
          </div>
          <div>
            <strong>R4 调底仓：</strong>DY ≥ 5.0% 推至 40%；DY &lt; 3.2% 减至 15%
          </div>
        </div>
      </div>
    </aside>
  );
}
