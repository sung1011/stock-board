import { useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calculator,
  CalendarClock,
  Lock,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { LOCK_CORE_HOLDINGS } from '../config/defaults';
import {
  estimateTheoreticalTAvgCost,
  inferTierFromTShares,
  splitTotalSharesToTier,
} from '../engine/s5ProR4';
import { CostZeroCard } from './CostZeroCard';
import type {
  PortfolioReserveSummary,
  StockAnalysis,
  StockPosition,
  TradeJournalEntry,
} from '../types/stock';

interface StrategyPanelProps {
  analysis: StockAnalysis;
  portfolioReserve: PortfolioReserveSummary;
  tradeJournal?: TradeJournalEntry[];
  mults?: [number, number, number, number];
  canRemove: boolean;
  onUpdatePosition: (code: string, patch: Partial<StockPosition>) => void;
  onQuickFillBuy: (code: string) => void;
  onQuickFillSell: (code: string) => void;
  onOpenExDivAdjust: (code: string) => void;
  onOpenExDivStats?: (code: string) => void;
  onOpenCostZeroModal?: () => void;
  onOpenQuickHoldings?: () => void;
  onRemoveStock: (code: string) => void;
}

export function StrategyPanel({
  analysis,
  portfolioReserve,
  tradeJournal = [],
  mults = [1, 1, 2, 3],
  canRemove,
  onUpdatePosition,
  onQuickFillBuy,
  onQuickFillSell,
  onOpenExDivAdjust,
  onOpenExDivStats,
  onOpenCostZeroModal,
  onOpenQuickHoldings,
  onRemoveStock,
}: StrategyPanelProps) {
  const { position, orderPlan, stats } = analysis;
  const [totalDraftState, setTotalDraftState] = useState<{ code: string; value: string } | null>(null);
  const dyPct = orderPlan.dy * 100;
  // Gauge scale 0% .. 7.0%
  const gaugePos = Math.max(2, Math.min(98, (dyPct / 7.0) * 100));
  const totalShares = position.baseShares + position.tShares;
  const activeTotalDraft =
    totalDraftState && totalDraftState.code === position.code ? totalDraftState.value : null;
  const displayTotalShares = activeTotalDraft !== null ? activeTotalDraft : String(totalShares);
  const draftTotalNum =
    activeTotalDraft !== null && activeTotalDraft.trim() !== ''
      ? Math.max(0, Math.round(Number(activeTotalDraft) || 0))
      : null;
  const isTotalBelowBase = draftTotalNum !== null && draftTotalNum < position.baseShares;
  const tierInfer = inferTierFromTShares(position.tShares, position.unitShares, mults);
  const estTCost =
    position.tier > 0
      ? estimateTheoreticalTAvgCost(position.tier, orderPlan.levels, mults)
      : 0;

  return (
    <aside className="strategy-rail" aria-label="S5-Pro 挂单与持仓配置">
      {/* 1. Today's 09:15-09:25 Order Sheet & Ladder */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">今日 B/S 挂单指令</h2>
          <span className="badge badge-neutral mono">锚点 {orderPlan.anchorHigh.toFixed(2)}</span>
        </div>

        <div className="card-body">
          {/* Regime Flags */}
          <div className="status-grid-2">
            <div className="stat-tile">
              <div className="stat-tile-label">MA60 熊市熔断</div>
              <div className="stat-tile-val">
                {orderPlan.isBearMa60 ? (
                  <span className="up">开启 · 步长×{orderPlan.stepMult}</span>
                ) : (
                  <span className="down">关闭 · 步长×1.0</span>
                )}
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">DY≥4% 估值门控</div>
              <div className="stat-tile-val">
                {orderPlan.maxTier === 4 ? (
                  <span className="down">允许 L1 ~ L4</span>
                ) : (
                  <span style={{ color: 'var(--r4-sell-color)' }}>高估 · 仅 L1~L2</span>
                )}
              </div>
            </div>
          </div>

          {/* Rule #4 Ex-Dividend Discipline Alert + One-Click Adjust Helper */}
          {orderPlan.dividendNotice && (
            <div className="diag-box r4-sell">
              <div>
                <strong>[除息纪律]</strong> {orderPlan.dividendNotice.message}
              </div>
              <div style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenExDivAdjust(position.code)}
                >
                  <CalendarClock size={12} />
                  除息一键扣减挂单价
                </button>
              </div>
            </div>
          )}

          {/* Active Buy Order Box */}
          {orderPlan.nextBuy ? (
            <div className="order-action-box buy-box">
              <div className="order-action-title">
                <span style={{ color: 'var(--buy-color)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ArrowDownCircle size={14} />
                  限价买单 B-L{orderPlan.nextBuy.tier}
                </span>
                <span className="mono" style={{ color: 'var(--buy-color)' }}>
                  {orderPlan.dividendNotice?.type === 'pre_record' && orderPlan.nextBuy.tier === 1
                    ? '临近除息·停买L1'
                    : orderPlan.nextBuy.triggered
                      ? '已触及买点!'
                      : `距现价 -${(orderPlan.nextBuy.distancePct * 100).toFixed(2)}%`}
                </span>
              </div>
              <div className="order-action-detail mono">
                <strong>{orderPlan.nextBuy.price.toFixed(2)} 元</strong> × {orderPlan.nextBuy.shares} 股 · 需{' '}
                {(orderPlan.nextBuy.amount / 10000).toFixed(2)} 万
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginTop: 2,
                }}
              >
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  来源：{orderPlan.nextBuy.cashTierLabel}
                </span>
                <button
                  id="btn-quick-buy"
                  type="button"
                  className="btn btn-sm btn-buy"
                  onClick={() => onQuickFillBuy(position.code)}
                >
                  记一笔 L{orderPlan.nextBuy.tier} 成交
                </button>
              </div>
            </div>
          ) : (
            <div className="diag-box">
              已达当前允许最大层数 (L{position.tier} / 上限 L{orderPlan.maxTier})，暂不挂买单。
            </div>
          )}

          {/* Active Sell Order Box */}
          {orderPlan.nextSell ? (
            <div className="order-action-box sell-box">
              <div className="order-action-title">
                <span style={{ color: 'var(--sell-color)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ArrowUpCircle size={14} />
                  止盈卖单 S (+{(orderPlan.nextSell.tpRate * 100).toFixed(1)}%)
                </span>
                <span className="mono" style={{ color: 'var(--sell-color)' }}>
                  {orderPlan.nextSell.triggered
                    ? '已触及卖点!'
                    : `距现价 +${(orderPlan.nextSell.distancePct * 100).toFixed(2)}%`}
                </span>
              </div>
              <div className="order-action-detail mono">
                <strong>{orderPlan.nextSell.price.toFixed(2)} 元</strong> × {orderPlan.nextSell.sellShares} 股（
                {orderPlan.nextSell.modeLabel}
                {orderPlan.nextSell.keepShares > 0 ? `，留 ${orderPlan.nextSell.keepShares} 股转底仓` : ''}）
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginTop: 2,
                }}
              >
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  T仓均价 {position.tAvgCost.toFixed(2)} · {position.tShares} 股
                </span>
                <button
                  id="btn-quick-sell"
                  type="button"
                  className="btn btn-sm btn-sell"
                  onClick={() => onQuickFillSell(position.code)}
                >
                  记一笔止盈复位
                </button>
              </div>
            </div>
          ) : (
            <div id="strategy-sell-preview" className="diag-box" style={{ color: 'var(--text-muted)' }}>
              {orderPlan.previewSellPrice !== null && orderPlan.nextBuy ? (
                <>
                  当前机动 T 仓空仓，无需挂实盘卖单；若 B-L1 ({orderPlan.nextBuy.price.toFixed(2)}) 成交，预估{' '}
                  <strong className="mono" style={{ color: 'var(--sell-color)' }}>
                    +{(orderPlan.previewSellTpRate * 100).toFixed(0)}% 止盈价 {orderPlan.previewSellPrice.toFixed(2)} 元
                  </strong>
                  。
                </>
              ) : (
                '当前机动 T 仓空仓，无需挂止盈卖单。'
              )}
            </div>
          )}

          {/* Full 4-Tier Ladder Preview */}
          <div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted)',
                fontWeight: 600,
                marginBottom: 6,
                display: 'flex',
                justifyContent: 'space-between',
              }}
            >
              <span>四阶宽漏斗档位预览</span>
              <span className="mono">历史成T 浅{stats.shallowTCount}/深{stats.deepTCount}</span>
            </div>
            <div className="ladder-table mono">
              {orderPlan.levels.map((lv, idx) => {
                const lvNum = idx + 1;
                const filled = idx < position.tier;
                const blocked = lvNum > orderPlan.maxTier;
                const isNext = idx === position.tier && !blocked;
                const mult = [1, 1, 2, 3][idx];
                const sh = position.unitShares * mult;
                const diffPct = orderPlan.lastPrice > 0 ? ((lv - orderPlan.lastPrice) / orderPlan.lastPrice) * 100 : 0;

                return (
                  <div
                    key={lvNum}
                    className={`ladder-row ${isNext ? 'next-active' : ''} ${filled ? 'filled' : ''} ${blocked ? 'blocked' : ''}`}
                  >
                    <strong style={{ color: isNext ? 'var(--buy-color)' : undefined }}>L{lvNum}</strong>
                    <span style={{ fontWeight: 600 }}>{lv.toFixed(2)}</span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {sh}股 ({mult}格)
                    </span>
                    <span style={{ color: blocked ? 'var(--text-faint)' : diffPct >= 0 ? 'var(--buy-color)' : 'var(--text-secondary)' }}>
                      {filled ? '已买' : blocked ? '禁用' : `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 2. R4-Reserve Dividend Yield Cycle & R3 Reference */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">R4-Reserve 股息率周期 · R3</h2>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {onOpenExDivStats && (
              <button
                id="btn-open-exdiv-stats"
                type="button"
                className="btn btn-sm"
                onClick={() => onOpenExDivStats(position.code)}
                title="查看该股近 10 年除息后填权/贴权规律统计与铁律 4 建议"
              >
                <CalendarClock size={12} />
                填权统计
              </button>
            )}
            <span className="badge badge-r4-buy mono">
              {orderPlan.usingExpectedDiv ? '预期' : '干净DY'} {dyPct.toFixed(2)}%
            </span>
          </div>
        </div>
        <div className="card-body">
          <div className="dy-gauge">
            <div className="dy-track">
              <div className="dy-marker" style={{ left: `${gaugePos}%` }} title={`当前 DY ${dyPct.toFixed(2)}%`} />
            </div>
            <div className="dy-ticks mono">
              <span>0%</span>
              <span style={{ color: 'var(--r4-sell-color)' }}>3.2% 减仓</span>
              <span>4.0% 门控</span>
              <span style={{ color: 'var(--r4-buy-color)' }}>5.0% 黄金坑</span>
              <span>7%</span>
            </div>
          </div>

          {(orderPlan.r4SellPrice !== null || orderPlan.r4BuyPrice !== null) && (
            <div id="r4-price-anchors" className="r4-price-anchors mono">
              <div className="r4-anchor-chip sell">
                <span className="r4-anchor-label">R4 减仓价 (DY&lt;3.2%)</span>
                <span className="r4-anchor-val" style={{ color: 'var(--r4-sell-color)' }}>
                  {orderPlan.r4SellPrice !== null ? (
                    <>
                      {orderPlan.r4SellPrice.toFixed(2)} 元
                      {orderPlan.lastPrice > 0 && (
                        <span style={{ fontWeight: 500, fontSize: 11, marginLeft: 4 }}>
                          {orderPlan.r4SellPrice > orderPlan.lastPrice
                            ? `+${(((orderPlan.r4SellPrice - orderPlan.lastPrice) / orderPlan.lastPrice) * 100).toFixed(1)}%`
                            : '已触发'}
                        </span>
                      )}
                    </>
                  ) : (
                    '--'
                  )}
                </span>
              </div>
              <div className="r4-anchor-chip buy">
                <span className="r4-anchor-label">R4 黄金坑价 (DY≥5.0%)</span>
                <span className="r4-anchor-val" style={{ color: 'var(--r4-buy-color)' }}>
                  {orderPlan.r4BuyPrice !== null ? (
                    <>
                      {orderPlan.r4BuyPrice.toFixed(2)} 元
                      {orderPlan.lastPrice > 0 && (
                        <span style={{ fontWeight: 500, fontSize: 11, marginLeft: 4 }}>
                          {orderPlan.r4BuyPrice < orderPlan.lastPrice
                            ? `${(((orderPlan.r4BuyPrice - orderPlan.lastPrice) / orderPlan.lastPrice) * 100).toFixed(1)}%`
                            : '已触发'}
                        </span>
                      )}
                    </>
                  ) : (
                    '--'
                  )}
                </span>
              </div>
            </div>
          )}

          {/* R4-Reserve Rescue Bullet Audit */}
          <div
            id="r4-reserve-audit"
            className={`diag-box ${portfolioReserve.totalReservedCash > 0 ? 'r4-sell' : ''}`}
            style={{ fontSize: 11.5 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontWeight: 600 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}>
                <Shield size={13} />
                在途救命子弹预留
              </span>
              <span className="mono" style={{ whiteSpace: 'nowrap' }}>
                R4富余 <strong>{(portfolioReserve.availableR4Cash / 10000).toFixed(2)}万</strong>
              </span>
            </div>
            <div className="mono" style={{ color: 'var(--text-secondary)', marginTop: 3 }}>
              {portfolioReserve.details.length > 0
                ? `预留 ${(portfolioReserve.totalReservedCash / 10000).toFixed(2)}万 · ${portfolioReserve.details
                    .map((d) => `${d.name}(${d.labels}需${(d.amount / 10000).toFixed(2)}万)`)
                    .join('，')}`
                : '预留 0.00万 · 无在途套牢 T 仓，共享现金池可全额参与 R4 评估'}
            </div>
          </div>

          <div
            className={`diag-box ${
              orderPlan.r4Zone === 'golden_pit'
                ? 'r4-buy'
                : orderPlan.r4Zone === 'overheated'
                  ? 'r4-sell'
                  : ''
            }`}
          >
            <strong>[R4-Reserve]</strong> {orderPlan.r4Summary}
          </div>

          <div className="diag-box">
            <strong>[R3 双滤网参考]</strong> {orderPlan.r3Summary}
          </div>

          <div className="diag-box" style={{ fontSize: 11.5 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 600, marginBottom: 4 }}>
              <ShieldAlert size={13} />
              14:55 尾盘确认均线（早盘严禁挂止损）
            </div>
            <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
              <span>MA20 {orderPlan.ma20Display?.toFixed(2) ?? '--'}</span>
              <span>MA60 {orderPlan.ma60Display?.toFixed(2) ?? '--'}</span>
              <span>MA120 {orderPlan.ma120Display?.toFixed(2) ?? '--'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2.5. Dividend + Swing-T Cost-to-Zero Progress Anchor */}
      <CostZeroCard
        analysis={analysis}
        tradeJournal={tradeJournal}
        onUpdatePosition={onUpdatePosition}
        onOpenFullModal={() => onOpenCostZeroModal?.()}
      />

      {/* 3. Color-Separated Personal Holdings (Blue) & Strategy Anchors (Amber) */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">
            持仓与锚点 ({position.code})
            <span className="cfg-badge personal">个人</span>
            <span className="cfg-badge strategy">策略</span>
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {onOpenQuickHoldings && (
              <button
                id="btn-strategy-open-qh"
                type="button"
                className="btn btn-sm"
                style={{
                  borderColor: 'var(--cfg-personal-border)',
                  color: 'var(--cfg-personal-color)',
                  background: 'var(--cfg-personal-bg)',
                }}
                onClick={onOpenQuickHoldings}
                title="一屏同步输入共享现金池与平安、招行持仓总股数"
              >
                <Wallet size={12} />
                同屏对账
              </button>
            )}
            {LOCK_CORE_HOLDINGS ? (
              <span
                id="badge-holding-locked"
                className="badge badge-neutral"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 7px' }}
                title="当前已锁定中国平安与招商银行两只核心持仓，暂不开启增删变更"
              >
                <Lock size={11} />
                已锁定
              </span>
            ) : (
              <button
                id="btn-remove-stock"
                type="button"
                className="btn btn-sm"
                disabled={!canRemove}
                onClick={() => onRemoveStock(position.code)}
                title={canRemove ? '移出持仓' : '至少保留 1 只股票'}
              >
                <Trash2 size={13} />
                移除
              </button>
            )}
          </div>
        </div>

        <div className="card-body" style={{ gap: 10 }}>
          {/* Zone A: Personal Account Holdings (Blue) */}
          <div id="sp-personal-zone" className="cfg-zone personal">
            <div className="cfg-zone-head">
              <span className="cfg-zone-title">
                <span className="cfg-dot personal" />
                个人持仓配置
              </span>
              <span className="cfg-zone-hint">改总股数自动拆 T 仓并推算档位</span>
            </div>

            {/* Broker Total Shares -> Auto split & tier inference */}
            <div className="field">
              <label htmlFor="inp-total-shares">券商当前总持仓（股 · 自动扣底仓算已买档位）</label>
              <input
                id="inp-total-shares"
                type="number"
                step={100}
                min={0}
                className="input qh-total-input"
                value={displayTotalShares}
                onChange={(e) => {
                  const rawStr = e.target.value;
                  setTotalDraftState({ code: position.code, value: rawStr });
                  const trimmed = rawStr.trim();
                  if (trimmed === '') return;
                  const parsed = Math.max(0, Math.round(Number(trimmed) || 0));
                  if (parsed < position.baseShares) {
                    onUpdatePosition(position.code, { tShares: 0, tier: 0, tAvgCost: 0 });
                    return;
                  }
                  const { tShares, inference } = splitTotalSharesToTier(
                    parsed,
                    position.baseShares,
                    position.unitShares,
                    mults,
                  );
                  const nextEst =
                    inference.tier > 0
                      ? estimateTheoreticalTAvgCost(inference.tier, orderPlan.levels, mults)
                      : 0;
                  onUpdatePosition(position.code, {
                    tShares,
                    tier: inference.tier,
                    tAvgCost:
                      inference.tier === 0
                        ? 0
                        : position.tAvgCost > 0
                          ? position.tAvgCost
                          : nextEst,
                  });
                }}
              />
            </div>

            <div id="sp-tier-infer" className="cfg-infer-bar mono">
              {isTotalBelowBase ? (
                <>
                  <span>
                    <Calculator size={11} style={{ verticalAlign: '-1px', marginRight: 4, color: 'var(--cfg-personal-color)' }} />
                    低于底仓（{position.baseShares} 股）
                  </span>
                  <button
                    type="button"
                    className="cfg-est-btn"
                    onClick={() => {
                      onUpdatePosition(position.code, {
                        baseShares: draftTotalNum,
                        tShares: 0,
                        tier: 0,
                        tAvgCost: 0,
                      });
                      setTotalDraftState(null);
                    }}
                  >
                    同步底仓为 {draftTotalNum}
                  </button>
                </>
              ) : position.tShares > 0 ? (
                <>
                  <span>
                    <Calculator size={11} style={{ verticalAlign: '-1px', marginRight: 4, color: 'var(--cfg-personal-color)' }} />
                    T仓 <strong>{position.tShares}</strong> 股（{tierInfer.grids.toFixed(1)}格）
                  </span>
                  <span className="cfg-badge personal">
                    推算 L{tierInfer.tier}
                    {!tierInfer.exact && `·标${tierInfer.expectedTShares}`}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    <Calculator size={11} style={{ verticalAlign: '-1px', marginRight: 4, color: 'var(--cfg-personal-color)' }} />
                    T 仓空仓（全为底仓）
                  </span>
                  <span className="badge badge-neutral">0 档待买 L1</span>
                </>
              )}
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="inp-base-shares">核心底仓（股）</label>
                <input
                  id="inp-base-shares"
                  type="number"
                  step={100}
                  min={0}
                  className="input"
                  value={position.baseShares}
                  onChange={(e) => {
                    setTotalDraftState(null);
                    onUpdatePosition(position.code, { baseShares: Math.max(0, Number(e.target.value) || 0) });
                  }}
                />
              </div>

              <div className="field">
                <label htmlFor="inp-unit-shares">标准单格（股/格）</label>
                <input
                  id="inp-unit-shares"
                  type="number"
                  step={100}
                  min={100}
                  className="input"
                  value={position.unitShares}
                  onChange={(e) => {
                    const nextUnit = Math.max(100, Number(e.target.value) || 100);
                    const inf = inferTierFromTShares(position.tShares, nextUnit, mults);
                    onUpdatePosition(position.code, {
                      unitShares: nextUnit,
                      tier: inf.tier,
                    });
                  }}
                />
              </div>

              <div className="field">
                <label htmlFor="inp-t-shares">机动 T 仓（股 · 自动推档）</label>
                <input
                  id="inp-t-shares"
                  type="number"
                  step={100}
                  min={0}
                  className="input"
                  value={position.tShares}
                  onChange={(e) => {
                    setTotalDraftState(null);
                    const nextT = Math.max(0, Number(e.target.value) || 0);
                    const inf = inferTierFromTShares(nextT, position.unitShares, mults);
                    const nextEst =
                      inf.tier > 0
                        ? estimateTheoreticalTAvgCost(inf.tier, orderPlan.levels, mults)
                        : 0;
                    onUpdatePosition(position.code, {
                      tShares: nextT,
                      tier: inf.tier,
                      tAvgCost:
                        inf.tier === 0 ? 0 : position.tAvgCost > 0 ? position.tAvgCost : nextEst,
                    });
                  }}
                />
              </div>

              <div className="field">
                <label
                  htmlFor="inp-t-cost"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span>T 仓均价</span>
                  {estTCost > 0 && (
                    <button
                      id="btn-sp-est-tcost"
                      type="button"
                      className="cfg-est-btn mono"
                      onClick={() => onUpdatePosition(position.code, { tAvgCost: estTCost })}
                      title={`按 L1~L${position.tier} 理论档位加权估算`}
                    >
                      <Sparkles size={10} style={{ verticalAlign: '-1px', marginRight: 2 }} />
                      估 {estTCost.toFixed(2)}
                    </button>
                  )}
                </label>
                <input
                  id="inp-t-cost"
                  type="number"
                  step={0.01}
                  min={0}
                  className="input"
                  value={position.tAvgCost || ''}
                  placeholder={estTCost > 0 ? estTCost.toFixed(2) : '0.00'}
                  onChange={(e) =>
                    onUpdatePosition(position.code, { tAvgCost: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </div>

              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label htmlFor="inp-tier">已触发层数（由 T 仓自动反推，亦可手动微调）</label>
                <select
                  id="inp-tier"
                  className="input"
                  value={position.tier}
                  onChange={(e) =>
                    onUpdatePosition(position.code, {
                      tier: Number(e.target.value) as 0 | 1 | 2 | 3 | 4,
                    })
                  }
                >
                  <option value={0}>0 · 空仓待买 L1</option>
                  <option value={1}>1 · 已成交 L1</option>
                  <option value={2}>2 · 已成交 L2</option>
                  <option value={3}>3 · 已成交 L3</option>
                  <option value={4}>4 · 已成交 L4</option>
                </select>
              </div>
            </div>
          </div>

          {/* Zone B: Strategy Anchors & Dividend Safeguards (Amber) */}
          <div id="sp-strategy-zone" className="cfg-zone strategy">
            <div className="cfg-zone-head">
              <span className="cfg-zone-title">
                <span className="cfg-dot strategy" />
                策略锚点与红利参数
              </span>
              <button
                id="btn-exdiv-adjust"
                type="button"
                className="btn btn-sm"
                style={{
                  height: 24,
                  padding: '0 8px',
                  fontSize: 11,
                  borderColor: 'var(--cfg-strategy-border)',
                  color: 'var(--cfg-strategy-color)',
                  background: 'var(--bg-surface)',
                }}
                onClick={() => onOpenExDivAdjust(position.code)}
                title="规则四：除息日按每股派息一键下调锁定高点与 T 仓成本"
              >
                <CalendarClock size={12} />
                除息调价
              </button>
            </div>

            <div className="form-grid">
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label htmlFor="inp-locked-high">锁定高点（空=自动60日高点，L1成交后焊死）</label>
                <input
                  id="inp-locked-high"
                  type="number"
                  step={0.01}
                  min={0}
                  className="input"
                  value={position.lockedHigh ?? ''}
                  placeholder={`自动 ${orderPlan.high60d.toFixed(2)}`}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    onUpdatePosition(position.code, {
                      lockedHigh: val === '' ? null : Math.max(0.01, Number(val) || 0),
                    });
                  }}
                />
              </div>

              <div className="field">
                <label htmlFor="inp-divs-per-year">每年派息次数（防重叠）</label>
                <select
                  id="inp-divs-per-year"
                  className="input"
                  value={position.divsPerYear ?? 'auto'}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdatePosition(position.code, {
                      divsPerYear: val === 'auto' ? null : Number(val),
                    });
                  }}
                >
                  <option value="2">2 次/年（中报+年报）</option>
                  <option value="1">1 次/年（仅年报）</option>
                  <option value="4">4 次/年（季度派息）</option>
                  <option value="auto">自动（365日滚动）</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="inp-expected-div">预期年派息（元/股·防砍息）</label>
                <input
                  id="inp-expected-div"
                  type="number"
                  step={0.05}
                  min={0}
                  className="input"
                  value={position.expectedAnnualDiv ?? ''}
                  placeholder={`干净 ${orderPlan.divTtm.toFixed(3)}`}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    onUpdatePosition(position.code, {
                      expectedAnnualDiv: val === '' ? null : Math.max(0.001, Number(val) || 0),
                    });
                  }}
                />
              </div>
            </div>
          </div>

          <div
            className="mono"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 11.5,
              color: 'var(--text-muted)',
              paddingTop: 4,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <span>底仓市值 {(orderPlan.baseMarketValue / 10000).toFixed(2)}万</span>
            <span>占总资产 {(orderPlan.baseWeightPct * 100).toFixed(1)}%</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
