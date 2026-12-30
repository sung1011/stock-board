import { useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calculator,
  CalendarClock,
  Check,
  Lock,
  Pencil,
  RotateCcw,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { LOCK_CORE_HOLDINGS } from '../config/defaults';
import {
  buildCustomBuyLevelPatch,
  buildResetCustomLevelsPatch,
  buildTierPresetPatch,
  estimateTheoreticalTAvgCost,
  inferTierFromTShares,
  splitTotalSharesToTier,
} from '../engine/s7Ratchet';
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
  onQuickSetTier?: (code: string, targetTier: 0 | 1 | 2 | 3 | 4) => void;
  onQuickFillBuy: (code: string, tier?: 1 | 2 | 3 | 4) => void;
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
  onQuickSetTier,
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
  const [costDraftState, setCostDraftState] = useState<{ code: string; value: string } | null>(null);
  const [levelDraftState, setLevelDraftState] = useState<{
    code: string;
    idx: number;
    value: string;
  } | null>(null);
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
  const editingInlineCost = costDraftState !== null && costDraftState.code === position.code;
  const hasAnyCustomLevel = orderPlan.customLevelFlags.some(Boolean);

  const commitCustomLevel = (idx: number, rawValue: string) => {
    const trimmed = rawValue.trim();
    let priceOrNull: number | null = null;
    if (trimmed !== '') {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed > 0) {
        priceOrNull = parsed;
      } else {
        setLevelDraftState(null);
        return;
      }
    }
    const patch = buildCustomBuyLevelPatch(
      position,
      idx as 0 | 1 | 2 | 3,
      priceOrNull,
      orderPlan.autoLevels,
      mults,
    );
    onUpdatePosition(position.code, patch);
    setLevelDraftState(null);
  };

  const resetAllCustomLevels = () => {
    setLevelDraftState(null);
    const patch = buildResetCustomLevelsPatch(position, orderPlan.autoLevels, mults);
    onUpdatePosition(position.code, patch);
  };

  const applyTierSwitch = (targetTier: 0 | 1 | 2 | 3 | 4) => {
    setTotalDraftState(null);
    setCostDraftState(null);
    if (onQuickSetTier) {
      onQuickSetTier(position.code, targetTier);
      return;
    }
    const patch = buildTierPresetPatch(
      position,
      targetTier,
      orderPlan.levels,
      orderPlan.anchorHigh,
      mults,
    );
    onUpdatePosition(position.code, patch);
  };

  const commitInlineCost = () => {
    if (!editingInlineCost || !costDraftState) return;
    const parsed = Number(costDraftState.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      const nextTShares =
        position.tShares > 0
          ? position.tShares
          : Math.max(
              100,
              position.unitShares *
                mults.slice(0, Math.max(1, position.tier)).reduce((a, b) => a + b, 0),
            );
      onUpdatePosition(position.code, {
        tAvgCost: Math.round(parsed * 100) / 100,
        tShares: nextTShares,
      });
    }
    setCostDraftState(null);
  };

  return (
    <aside className="strategy-rail" aria-label="S7棘轮 挂单与持仓配置">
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
                  {orderPlan.customLevelFlags[orderPlan.nextBuy.tier - 1] && (
                    <span className="ladder-custom-tag">自定义</span>
                  )}
                </span>
                <span className="mono" style={{ color: 'var(--buy-color)' }}>
                  {orderPlan.dividendNotice?.type === 'pre_record' && orderPlan.nextBuy.tier === 1
                    ? '临近除息·停买L1'
                    : orderPlan.nextBuy.triggered
                      ? '已触及买点!'
                      : `距现价 -${(orderPlan.nextBuy.distancePct * 100).toFixed(2)}%`}
                </span>
              </div>
              <div className="order-action-price-row">
                <div>
                  <div className="order-action-price mono" style={{ color: 'var(--buy-color)' }}>
                    {orderPlan.nextBuy.price.toFixed(2)} <span className="order-action-unit">元</span>
                  </div>
                  <div className="order-action-sub mono">
                    配比 {mults[orderPlan.nextBuy.tier - 1] ?? 1} 格 · 参考 {orderPlan.nextBuy.shares}股 /{' '}
                    {(orderPlan.nextBuy.amount / 10000).toFixed(2)}万
                  </div>
                </div>
                <button
                  id="btn-quick-buy"
                  type="button"
                  className="btn btn-sm btn-buy"
                  onClick={() => onQuickFillBuy(position.code, orderPlan.nextBuy!.tier as 1 | 2 | 3 | 4)}
                >
                  记 L{orderPlan.nextBuy.tier} 已买
                </button>
              </div>
            </div>
          ) : (
            <div className="diag-box">
              已达当前允许最大层数 (L{position.tier} / 上限 L{orderPlan.maxTier})，暂不挂买单。
            </div>
          )}

          {/* Active Sell Order Box (hidden when flat after reset — shows only new buy points) */}
          {orderPlan.nextSell && (
            <div className="order-action-box sell-box">
              <div className="order-action-title">
                <span style={{ color: 'var(--sell-color)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <ArrowUpCircle size={14} />
                  止盈卖单 S (+{(orderPlan.nextSell.tpRate * 100).toFixed(0)}%)
                </span>
                <span className="mono" style={{ color: 'var(--sell-color)' }}>
                  {orderPlan.nextSell.triggered
                    ? '已触及卖点!'
                    : `距现价 +${(orderPlan.nextSell.distancePct * 100).toFixed(2)}%`}
                </span>
              </div>
              <div className="order-action-price-row">
                <div>
                  <div className="order-action-price mono" style={{ color: 'var(--sell-color)' }}>
                    {orderPlan.nextSell.price.toFixed(2)} <span className="order-action-unit">元</span>
                  </div>
                  <div className="order-action-sub mono">
                    {orderPlan.nextSell.modeLabel}
                    {orderPlan.nextSell.keepShares > 0 ? ' (卖75%留25%)' : ''}
                  </div>
                </div>
                <button
                  id="btn-quick-sell"
                  type="button"
                  className="btn btn-sm btn-sell"
                  onClick={() => onQuickFillSell(position.code)}
                >
                  记止盈复位
                </button>
              </div>

              {/* Inline T-Avg-Cost Editor so price-first users never need to scroll down */}
              <div className="order-action-foot">
                {editingInlineCost ? (
                  <form
                    className="inline-cost-editor"
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitInlineCost();
                    }}
                  >
                    <span className="inline-cost-label">T均价</span>
                    <input
                      id="inp-inline-tcost"
                      type="number"
                      step={0.01}
                      min={0.01}
                      autoFocus
                      className="input mono inline-cost-input"
                      value={costDraftState.value}
                      onChange={(e) => setCostDraftState({ code: position.code, value: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setCostDraftState(null);
                      }}
                    />
                    <button type="submit" className="btn btn-sm btn-sell" title="保存 T 仓均价">
                      <Check size={11} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setCostDraftState(null)}
                      title="取消"
                    >
                      <X size={11} />
                    </button>
                  </form>
                ) : (
                  <button
                    id="btn-inline-edit-tcost"
                    type="button"
                    className="inline-cost-chip mono"
                    onClick={() =>
                      setCostDraftState({
                        code: position.code,
                        value: position.tAvgCost > 0 ? position.tAvgCost.toFixed(2) : '',
                      })
                    }
                    title="点击直接修改 T 仓均价，实时重算 S 止盈价（无需填股数）"
                  >
                    <span>
                      T均价 <strong>{position.tAvgCost.toFixed(2)}</strong> 元
                    </span>
                    <Pencil size={10} />
                  </button>
                )}
                <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  当前 L{position.tier} 档
                </span>
              </div>
            </div>
          )}

          {/* Direct 5-Step Tier Switcher (0 = Flat, L1..L4) */}
          <div className="tier-stepper-block">
            <div className="tier-stepper-head">
              <span>当前已买档位（一键切换）</span>
              <span className="mono" style={{ color: 'var(--text-faint)' }}>
                历史成T 浅{stats.shallowTCount}/深{stats.deepTCount}
              </span>
            </div>
            <div className="tier-stepper mono" role="group" aria-label="快捷切换当前已买档位">
              {([0, 1, 2, 3, 4] as const).map((t) => {
                const isActive = position.tier === t;
                const isPassed = t > 0 && t < position.tier;
                const isBlocked = t > orderPlan.maxTier && t > position.tier;
                return (
                  <button
                    key={t}
                    id={`btn-tier-step-${t}`}
                    type="button"
                    className={`tier-step-btn ${isActive ? 'active' : ''} ${isPassed ? 'passed' : ''} ${
                      isBlocked ? 'gated' : ''
                    }`}
                    onClick={() => applyTierSwitch(t)}
                    title={
                      t === 0
                        ? '一键复位为空仓（清空 T 仓与锁定高点，重新追踪 L1）'
                        : `一键同步状态为已买至 L${t}（自动锁高点与估算 T 均价，无需填股数）`
                    }
                  >
                    {t === 0 ? '空仓' : `L${t}`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Interactive 4-Tier Ladder with Per-Tier Custom Buy Price Editing */}
          <div>
            <div className="ladder-header-row">
              <span>四阶买点（点击价格可自定义）</span>
              {hasAnyCustomLevel && (
                <button
                  id="btn-reset-custom-levels"
                  type="button"
                  className="ladder-reset-all-btn"
                  onClick={resetAllCustomLevels}
                  title="清空全部自定义买点，恢复 S7棘轮 公式价"
                >
                  <RotateCcw size={10} />
                  恢复策略价
                </button>
              )}
            </div>
            <div className="ladder-table mono">
              {orderPlan.levels.map((lv, idx) => {
                const lvNum = (idx + 1) as 1 | 2 | 3 | 4;
                const filled = idx < position.tier;
                const blocked = lvNum > orderPlan.maxTier;
                const isNext = idx === position.tier && !blocked;
                const isCustom = orderPlan.customLevelFlags[idx];
                const autoLv = orderPlan.autoLevels[idx];
                const mult = mults[idx] ?? [1, 1, 2, 3][idx];
                const diffPct = orderPlan.lastPrice > 0 ? ((lv - orderPlan.lastPrice) / orderPlan.lastPrice) * 100 : 0;
                const editingThisLevel =
                  levelDraftState !== null &&
                  levelDraftState.code === position.code &&
                  levelDraftState.idx === idx;

                return (
                  <div
                    key={lvNum}
                    className={`ladder-row ${isNext ? 'next-active' : ''} ${filled ? 'filled' : ''} ${
                      blocked ? 'blocked' : ''
                    } ${isCustom ? 'customized' : ''}`}
                  >
                    <strong className="ladder-tier-tag" style={{ color: isNext ? 'var(--buy-color)' : undefined }}>
                      L{lvNum}
                    </strong>

                    <div className="ladder-price-cell">
                      {editingThisLevel ? (
                        <form
                          className="ladder-price-editor"
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitCustomLevel(idx, levelDraftState.value);
                          }}
                        >
                          <input
                            id={`inp-custom-level-${lvNum}`}
                            type="number"
                            step={0.01}
                            min={0.01}
                            autoFocus
                            className="input mono ladder-price-input"
                            value={levelDraftState.value}
                            placeholder={autoLv.toFixed(2)}
                            onChange={(e) =>
                              setLevelDraftState({
                                code: position.code,
                                idx,
                                value: e.target.value,
                              })
                            }
                            onBlur={() => commitCustomLevel(idx, levelDraftState.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                setLevelDraftState(null);
                              }
                            }}
                          />
                        </form>
                      ) : (
                        <>
                          <button
                            id={`btn-edit-level-${lvNum}`}
                            type="button"
                            className={`ladder-price-btn ${isCustom ? 'custom' : ''}`}
                            onClick={() =>
                              setLevelDraftState({
                                code: position.code,
                                idx,
                                value: lv.toFixed(2),
                              })
                            }
                            title={
                              isCustom
                                ? `已自定义 L${lvNum} 买点（策略默认 ${autoLv.toFixed(2)}），点击修改或清空恢复默认`
                                : `点击自定义 L${lvNum} 买点价（当前策略自动价 ${autoLv.toFixed(2)}）`
                            }
                          >
                            <span>{lv.toFixed(2)}</span>
                            <Pencil size={9} className="ladder-price-pencil" />
                          </button>
                          {isCustom && (
                            <button
                              id={`btn-reset-level-${lvNum}`}
                              type="button"
                              className="ladder-price-reset"
                              onClick={() => commitCustomLevel(idx, '')}
                              title={`恢复策略默认价 ${autoLv.toFixed(2)}`}
                              aria-label={`恢复 L${lvNum} 策略默认价`}
                            >
                              <RotateCcw size={10} />
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    <span className="ladder-meta">
                      {mult}格 ·{' '}
                      {filled
                        ? '已买'
                        : blocked
                          ? '门控禁'
                          : `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%`}
                    </span>

                    <div className="ladder-action">
                      {filled ? (
                        <span className="ladder-filled-pill">
                          <Check size={10} />
                          已买
                        </span>
                      ) : blocked ? (
                        <span className="ladder-blocked-pill">DY&lt;4%</span>
                      ) : (
                        <button
                          id={`btn-ladder-buy-${lvNum}`}
                          type="button"
                          className={`btn btn-xs ${isNext ? 'btn-buy' : 'ladder-ghost-btn'}`}
                          onClick={() => onQuickFillBuy(position.code, lvNum)}
                          title={`按 L${lvNum} (${lv.toFixed(2)} 元) 快速记录买入成交`}
                        >
                          记已买
                        </button>
                      )}
                    </div>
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

      {/* 3A. Independent Personal Holdings Card (Blue — Style A) */}
      <div id="card-personal-holdings" className="panel cfg-card-personal">
        <div className="panel-header cfg-card-header-personal">
          <h2 className="panel-title">
            <span className="cfg-dot personal" />
            个人持仓 ({position.code})
            <span className="cfg-badge personal">个人</span>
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
                  background: 'var(--bg-surface)',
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

        <div id="sp-personal-zone" className="card-body" style={{ gap: 10 }}>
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
              <label htmlFor="inp-tier">已触发层数（切换时自动联动 T 仓均价与锁锚）</label>
              <select
                id="inp-tier"
                className="input"
                value={position.tier}
                onChange={(e) => applyTierSwitch(Number(e.target.value) as 0 | 1 | 2 | 3 | 4)}
              >
                <option value={0}>0 · 空仓待买 L1</option>
                <option value={1}>1 · 已成交 L1</option>
                <option value={2}>2 · 已成交 L2</option>
                <option value={3}>3 · 已成交 L3</option>
                <option value={4}>4 · 已成交 L4</option>
              </select>
            </div>
          </div>

          <div
            className="mono"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 11.5,
              color: 'var(--text-muted)',
              paddingTop: 6,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <span>底仓市值 {(orderPlan.baseMarketValue / 10000).toFixed(2)}万</span>
            <span>占总资产 {(orderPlan.baseWeightPct * 100).toFixed(1)}%</span>
          </div>
        </div>
      </div>

      {/* 3B. Independent Strategy Anchors & Dividend Card (Amber — Style A Expanded) */}
      <div id="card-strategy-anchors" className="panel cfg-card-strategy">
        <div className="panel-header cfg-card-header-strategy">
          <h2 className="panel-title">
            <span className="cfg-dot strategy" />
            策略锚点与红利 ({position.code})
            <span className="cfg-badge strategy">策略</span>
          </h2>
          <button
            id="btn-exdiv-adjust"
            type="button"
            className="btn btn-sm"
            style={{
              height: 26,
              padding: '0 8px',
              fontSize: 11.5,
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

        <div id="sp-strategy-zone" className="card-body" style={{ gap: 10 }}>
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
      </div>
    </aside>
  );
}
