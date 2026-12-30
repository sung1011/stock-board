import { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BookOpenCheck,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  estimateAShareTradeFee,
  summarizeTradeJournal,
  type ExDivAdjustDraft,
  type QuickBuyDraft,
  type QuickSellDraft,
} from '../engine/tradeJournal';
import type { StockAnalysis, StrategyParams, TradeJournalEntry } from '../types/stock';

export interface QuickTradeConfirmModalProps {
  mode: 'buy' | 'sell';
  analysis: StockAnalysis;
  params: StrategyParams;
  sharedCash: number;
  initialTier?: 1 | 2 | 3 | 4;
  onConfirmBuy: (draft: QuickBuyDraft) => void;
  onConfirmSell: (draft: QuickSellDraft) => void;
  onClose: () => void;
}

export function QuickTradeConfirmModal({
  mode,
  analysis,
  params,
  sharedCash,
  initialTier,
  onConfirmBuy,
  onConfirmSell,
  onClose,
}: QuickTradeConfirmModalProps) {
  const { position, orderPlan } = analysis;
  const buy = orderPlan.nextBuy;
  const sell = orderPlan.nextSell;

  const defaultBuyTier = (initialTier ?? buy?.tier ?? Math.min(4, position.tier + 1)) as
    | 1
    | 2
    | 3
    | 4;
  const [selectedTier, setSelectedTier] = useState<1 | 2 | 3 | 4>(defaultBuyTier);

  const levelPrice = orderPlan.levels[selectedTier - 1] ?? orderPlan.lastPrice;
  const initialPrice =
    mode === 'buy'
      ? (orderPlan.levels[defaultBuyTier - 1] ?? buy?.price ?? orderPlan.lastPrice)
      : (sell?.price ?? orderPlan.lastPrice);
  const initialShares =
    mode === 'buy'
      ? Math.max(100, position.unitShares * (params.mults[defaultBuyTier - 1] ?? 1))
      : Math.max(100, sell?.sellShares ?? position.tShares);
  const initialKeepShares = mode === 'sell' ? (sell?.keepShares ?? 0) : 0;

  const [price, setPrice] = useState(initialPrice);
  const [shares, setShares] = useState(initialShares);
  const [sharesTouched, setSharesTouched] = useState(false);
  const [keepShares, setKeepShares] = useState(initialKeepShares);
  const [feeTouched, setFeeTouched] = useState(false);
  const [manualFee, setManualFee] = useState(() =>
    estimateAShareTradeFee(mode === 'buy' ? 'BUY_S7' : 'SELL_S7', initialPrice * initialShares),
  );
  const [note, setNote] = useState('');
  const [showDetails, setShowDetails] = useState(false);

  const handleSelectBuyTier = (tier: 1 | 2 | 3 | 4) => {
    setSelectedTier(tier);
    const nextPx = orderPlan.levels[tier - 1] ?? orderPlan.lastPrice;
    setPrice(nextPx);
    if (!sharesTouched) {
      setShares(Math.max(100, position.unitShares * (params.mults[tier - 1] ?? 1)));
    }
  };

  const handleToggleSellMode = (keepQuarter: boolean) => {
    const totalT = Math.max(100, position.tShares);
    if (!keepQuarter || totalT < 200) {
      setShares(totalT);
      setKeepShares(0);
      return;
    }
    const candidateSell = Math.floor((totalT * 0.75) / 100) * 100;
    const sellSh = candidateSell >= 100 && candidateSell < totalT ? candidateSell : totalT;
    setShares(sellSh);
    setKeepShares(Math.max(0, totalT - sellSh));
  };

  const grossAmount = Math.max(0, price * shares);
  const autoFee = estimateAShareTradeFee(mode === 'buy' ? 'BUY_S7' : 'SELL_S7', grossAmount);
  const effectiveFee = feeTouched ? Math.max(0, manualFee) : autoFee;

  const preview = useMemo(() => {
    if (mode === 'buy') {
      const totalOutlay = grossAmount + effectiveFee;
      const newTShares = position.tShares + shares;
      const newAvg =
        newTShares > 0
          ? Math.round(((position.tShares * position.tAvgCost + totalOutlay) / newTShares) * 100) /
            100
          : 0;
      const nextTier = Math.min(4, Math.max(position.tier, selectedTier)) as 1 | 2 | 3 | 4;
      const nextTpRate = nextTier <= 2 ? params.tpShallow : params.tpDeep;
      const nextSellPrice = newAvg > 0 ? Math.round(newAvg * (1 + nextTpRate) * 100) / 100 : null;
      const nextBuyIdx: number = nextTier;
      const nextBuyPrice =
        nextBuyIdx < orderPlan.maxTier ? orderPlan.levels[nextBuyIdx] : undefined;
      const nextBuyAfter =
        nextBuyPrice !== undefined
          ? { tier: nextBuyIdx + 1, price: nextBuyPrice }
          : null;
      return {
        newCash: Math.max(0, sharedCash - totalOutlay),
        newTShares,
        newAvg,
        nextTier,
        nextTpRate,
        nextSellPrice,
        nextBuyAfter,
        returnPct: null as number | null,
        netPnl: null as number | null,
      };
    }
    const netProceeds = Math.max(0, grossAmount - effectiveFee);
    const validKeep = Math.max(0, Math.min(position.tShares - shares, keepShares));
    const netPnl =
      position.tAvgCost > 0
        ? netProceeds + validKeep * price - position.tShares * position.tAvgCost
        : null;
    const returnPct =
      position.tAvgCost > 0 ? ((price - position.tAvgCost) / position.tAvgCost) * 100 : null;
    return {
      newCash: sharedCash + netProceeds,
      newTShares: 0,
      newAvg: 0,
      nextTier: 0 as const,
      nextTpRate: params.tpShallow,
      nextSellPrice: null as number | null,
      nextBuyAfter: null,
      returnPct,
      netPnl,
    };
  }, [
    mode,
    grossAmount,
    effectiveFee,
    position,
    shares,
    keepShares,
    price,
    sharedCash,
    selectedTier,
    params,
    orderPlan,
  ]);

  const handleSubmit = () => {
    if (price <= 0 || shares <= 0) return;
    if (mode === 'buy') {
      onConfirmBuy({
        code: position.code,
        name: position.name,
        tier: selectedTier,
        price,
        shares,
        fee: effectiveFee,
        anchorHigh: orderPlan.anchorHigh,
        note,
      });
    } else {
      onConfirmSell({
        code: position.code,
        name: position.name,
        price,
        sellShares: shares,
        keepShares,
        fee: effectiveFee,
        modeLabel: keepShares > 0 ? '卖三留一' : '100%全卖复位',
        note,
      });
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        id="quick-trade-confirm-modal"
        className="modal-card"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'buy' ? '确认买入记账' : '确认卖出止盈记账'}
      >
        <div className="panel-header">
          <h2 className="panel-title">
            {mode === 'buy' ? (
              <ArrowDownCircle size={15} style={{ color: 'var(--buy-color)' }} />
            ) : (
              <ArrowUpCircle size={15} style={{ color: 'var(--sell-color)' }} />
            )}
            {mode === 'buy'
              ? `记一笔买入 · ${position.name} B-L${selectedTier}`
              : `记一笔止盈 · ${position.name} S 复位`}
          </h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          {/* Buy Mode: Direct 4-Tier Selector */}
          {mode === 'buy' && (
            <div className="field">
              <label>选择买入档位（自动按 1-1-2-3 配比填价，无需填股数）</label>
              <div className="modal-tier-pills mono" role="group" aria-label="选择买入档位">
                {([1, 2, 3, 4] as const).map((t) => {
                  const isSelected = selectedTier === t;
                  const alreadyFilled = t <= position.tier;
                  const isGated = t > orderPlan.maxTier;
                  return (
                    <button
                      key={t}
                      id={`btn-modal-tier-${t}`}
                      type="button"
                      className={`modal-tier-pill ${isSelected ? 'active' : ''} ${
                        alreadyFilled ? 'filled' : ''
                      }`}
                      onClick={() => handleSelectBuyTier(t)}
                    >
                      <span>L{t}</span>
                      <span className="modal-tier-sub">
                        {orderPlan.levels[t - 1]?.toFixed(2)}
                        {alreadyFilled ? '·已买' : isGated ? '·禁' : `·${params.mults[t - 1]}格`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sell Mode: 1-Click Full Sell vs Keep-1/4 Toggle */}
          {mode === 'sell' && position.tShares >= 200 && (
            <div className="field">
              <label>卖出方式</label>
              <div className="modal-tier-pills" role="group" aria-label="卖出方式">
                <button
                  type="button"
                  className={`modal-tier-pill ${keepShares === 0 ? 'active sell' : ''}`}
                  onClick={() => handleToggleSellMode(false)}
                >
                  <span>100% 全卖复位</span>
                  <span className="modal-tier-sub">清空 T 仓归零</span>
                </button>
                <button
                  type="button"
                  className={`modal-tier-pill ${keepShares > 0 ? 'active sell' : ''}`}
                  onClick={() => handleToggleSellMode(true)}
                >
                  <span>卖三留一</span>
                  <span className="modal-tier-sub">卖 75% · 留 25% 转底仓</span>
                </button>
              </div>
            </div>
          )}

          {/* Primary Price Input + 1-Click Quick Price Chips */}
          <div className="field">
            <div className="quick-price-head">
              <label htmlFor="inp-fill-price">
                {mode === 'buy' ? '实际买入成交价（元）' : '实际卖出成交价（元）'}
              </label>
              <div className="quick-price-chips mono">
                <button
                  type="button"
                  className="quick-price-chip"
                  onClick={() =>
                    setPrice(mode === 'buy' ? levelPrice : (sell?.price ?? orderPlan.lastPrice))
                  }
                >
                  {mode === 'buy' ? `L${selectedTier}价` : '止盈价'}{' '}
                  {(mode === 'buy' ? levelPrice : (sell?.price ?? orderPlan.lastPrice)).toFixed(2)}
                </button>
                <button
                  type="button"
                  className="quick-price-chip"
                  onClick={() => setPrice(orderPlan.lastPrice)}
                >
                  现价 {orderPlan.lastPrice.toFixed(2)}
                </button>
              </div>
            </div>
            <input
              id="inp-fill-price"
              type="number"
              step={0.01}
              min={0.01}
              autoFocus
              className="input mono quick-price-input"
              value={price || ''}
              onChange={(e) => setPrice(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>

          {/* Price-First Live Preview */}
          <div className="diag-box mono" style={{ fontSize: 12, lineHeight: 1.75 }}>
            {mode === 'buy' ? (
              <>
                <div>
                  成交后状态：<strong>L{preview.nextTier} 档</strong> · 新 T 均价{' '}
                  <strong>{preview.newAvg.toFixed(2)} 元</strong>
                </div>
                {preview.nextSellPrice !== null && (
                  <div>
                    新止盈卖点 S (+{(preview.nextTpRate * 100).toFixed(0)}%)：
                    <strong style={{ color: 'var(--sell-color)' }}>
                      {preview.nextSellPrice.toFixed(2)} 元
                    </strong>
                  </div>
                )}
                <div style={{ color: 'var(--text-secondary)' }}>
                  下一买点：
                  {preview.nextBuyAfter ? (
                    <strong style={{ color: 'var(--buy-color)' }}>
                      B-L{preview.nextBuyAfter.tier} {preview.nextBuyAfter.price.toFixed(2)} 元
                    </strong>
                  ) : (
                    `已达 L${orderPlan.maxTier} 上限`
                  )}
                </div>
              </>
            ) : (
              <>
                <div>
                  成交后状态：<strong>复位为空仓 (0 档)</strong> · 解锁高点重新追踪 L1
                </div>
                {preview.returnPct !== null && (
                  <div>
                    本轮做 T 收益率：
                    <strong className={preview.returnPct >= 0 ? 'up' : 'down'}>
                      {preview.returnPct >= 0 ? '+' : ''}
                      {preview.returnPct.toFixed(2)}%
                    </strong>
                    <span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>
                      (T均价 {position.tAvgCost.toFixed(2)} → {price.toFixed(2)})
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Collapsible Optional Shares / Fees / Cash / Note Details */}
          <div>
            <button
              id="btn-toggle-trade-details"
              type="button"
              className="modal-details-toggle mono"
              onClick={() => setShowDetails((v) => !v)}
              aria-expanded={showDetails}
            >
              <span>
                {mode === 'buy'
                  ? `股数与税费（可选 · 默认 ${shares}股/${params.mults[selectedTier - 1] ?? 1}格 · 费 ${effectiveFee.toFixed(1)}元）`
                  : `股数与税费（可选 · 卖 ${shares}股${keepShares > 0 ? ` 留${keepShares}股` : ''} · 费 ${effectiveFee.toFixed(1)}元）`}
              </span>
              {showDetails ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            {showDetails && (
              <div className="modal-details-panel">
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="inp-fill-shares">
                      {mode === 'buy' ? '成交股数（股）' : '卖出股数（股）'}
                    </label>
                    <input
                      id="inp-fill-shares"
                      type="number"
                      step={100}
                      min={100}
                      className="input mono"
                      value={shares}
                      onChange={(e) => {
                        setSharesTouched(true);
                        const next = Math.max(100, Number(e.target.value) || 100);
                        setShares(next);
                        if (mode === 'sell') {
                          setKeepShares(Math.max(0, position.tShares - next));
                        }
                      }}
                    />
                  </div>

                  {mode === 'sell' && (
                    <div className="field">
                      <label htmlFor="inp-fill-keep">留存转底仓（股）</label>
                      <input
                        id="inp-fill-keep"
                        type="number"
                        step={100}
                        min={0}
                        max={Math.max(0, position.tShares - shares)}
                        className="input mono"
                        value={keepShares}
                        onChange={(e) =>
                          setKeepShares(
                            Math.max(
                              0,
                              Math.min(position.tShares - shares, Number(e.target.value) || 0),
                            ),
                          )
                        }
                      />
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="inp-fill-fee">
                      佣金+印花税（默认万1.5{mode === 'sell' ? '+万5' : ''}）
                    </label>
                    <input
                      id="inp-fill-fee"
                      type="number"
                      step={0.5}
                      min={0}
                      className="input mono"
                      value={effectiveFee}
                      onChange={(e) => {
                        setFeeTouched(true);
                        setManualFee(Math.max(0, Number(e.target.value) || 0));
                      }}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="inp-fill-note">备注（可选）</label>
                  <input
                    id="inp-fill-note"
                    type="text"
                    className="input"
                    placeholder={mode === 'buy' ? '例如：09:20 限价挂单成交' : '例如：触发止盈线复位'}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>

                <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.6 }}>
                  <div>
                    成交额 {(grossAmount / 10000).toFixed(2)} 万 · 共享现金池{' '}
                    {(sharedCash / 10000).toFixed(2)} 万 → {(preview.newCash / 10000).toFixed(2)} 万
                  </div>
                  {mode === 'sell' && preview.netPnl !== null && (
                    <div>
                      参考做 T 净盈亏：
                      <strong className={preview.netPnl >= 0 ? 'up' : 'down'}>
                        {preview.netPnl >= 0 ? '+' : ''}
                        {preview.netPnl.toFixed(2)} 元
                      </strong>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            id="btn-confirm-trade-fill"
            type="submit"
            className={`btn ${mode === 'buy' ? 'btn-buy' : 'btn-sell'}`}
            disabled={price <= 0}
          >
            {mode === 'buy' ? `确认 L${selectedTier} 已买（Enter）` : '确认止盈复位（Enter）'}
          </button>
        </div>
      </form>
    </div>
  );
}

export interface ExDivAdjustModalProps {
  analysis: StockAnalysis;
  sharedCash: number;
  onConfirm: (draft: ExDivAdjustDraft) => void;
  onClose: () => void;
}

export function ExDivAdjustModal({
  analysis,
  sharedCash,
  onConfirm,
  onClose,
}: ExDivAdjustModalProps) {
  const { position, orderPlan, dividends } = analysis;
  const latestDiv = orderPlan.dividendNotice
    ? { exDate: orderPlan.dividendNotice.exDate, cashPerShare: orderPlan.dividendNotice.cashPerShare }
    : dividends.length > 0
      ? [...dividends].sort((a, b) => b.exDate.localeCompare(a.exDate))[0]
      : { exDate: orderPlan.lastDate, cashPerShare: 1.0 };

  const [exDate, setExDate] = useState(latestDiv.exDate);
  const [cashPerShare, setCashPerShare] = useState(latestDiv.cashPerShare);
  const [creditDividendCash, setCreditDividendCash] = useState(true);
  const totalShares = position.baseShares + position.tShares;
  const [customDivCash, setCustomDivCash] = useState<number | null>(null);

  const grossDivCash = Math.round(totalShares * cashPerShare * 100) / 100;
  const effectiveDivCash = customDivCash !== null ? Math.max(0, customDivCash) : grossDivCash;

  const baseAnchor = position.lockedHigh !== null && position.lockedHigh > 0 ? position.lockedHigh : orderPlan.anchorHigh;
  const nextLockedHigh = Math.max(0.01, Math.round((baseAnchor - cashPerShare) * 100) / 100);
  const nextTAvgCost =
    position.tShares > 0 && position.tAvgCost > 0
      ? Math.max(0.01, Math.round((position.tAvgCost - cashPerShare) * 100) / 100)
      : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="ex-div-adjust-modal"
        className="modal-card"
        style={{ maxWidth: 490 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="除息日一键调价助手"
      >
        <div className="panel-header">
          <h2 className="panel-title">
            <CalendarClock size={15} style={{ color: 'var(--r4-sell-color)' }} />
            除息一键调价 · {position.name} ({position.code})
          </h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            按策略铁律 #4：除息日将所有未成交挂单（通过锁定高点）及已持 T 仓成本均价等额减去每股派息，避免除息跳空误触发买入或虚高止盈位。
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="inp-exdiv-date">除息日期</label>
              <input
                id="inp-exdiv-date"
                type="date"
                className="input mono"
                value={exDate}
                onChange={(e) => setExDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="inp-exdiv-dps">每股派息（元/股）</label>
              <input
                id="inp-exdiv-dps"
                type="number"
                step={0.01}
                min={0.001}
                className="input mono"
                value={cashPerShare}
                onChange={(e) => {
                  setCashPerShare(Math.max(0, Number(e.target.value) || 0));
                  setCustomDivCash(null);
                }}
              />
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 12.5,
              color: 'var(--text-primary)',
              cursor: 'pointer',
            }}
          >
            <input
              id="chk-exdiv-credit"
              type="checkbox"
              checked={creditDividendCash}
              onChange={(e) => setCreditDividendCash(e.target.checked)}
            />
            同时将实到分红现金计入共享现金池（总持股 {totalShares} 股）
          </label>

          {creditDividendCash && (
            <div className="field">
              <label htmlFor="inp-exdiv-cash">分红到账现金（元 · 底仓持股&gt;1年免税，短线T仓可手动扣减20%税）</label>
              <input
                id="inp-exdiv-cash"
                type="number"
                step={10}
                min={0}
                className="input mono"
                value={effectiveDivCash}
                onChange={(e) => setCustomDivCash(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          )}

          <div className="diag-box r4-sell mono" style={{ fontSize: 12, lineHeight: 1.75 }}>
            <div>
              锁定高点：{baseAnchor.toFixed(2)} → <strong>{nextLockedHigh.toFixed(2)} 元</strong>（L1~L4 自动同步下移）
            </div>
            {nextTAvgCost !== null && (
              <div>
                T 仓均价：{position.tAvgCost.toFixed(2)} → <strong>{nextTAvgCost.toFixed(2)} 元</strong>
              </div>
            )}
            {creditDividendCash && (
              <div>
                共享现金池：{(sharedCash / 10000).toFixed(2)} 万 →{' '}
                <strong>{((sharedCash + effectiveDivCash) / 10000).toFixed(2)} 万</strong>（+
                {effectiveDivCash.toFixed(0)} 元）
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            id="btn-confirm-exdiv"
            type="button"
            className="btn btn-primary"
            disabled={cashPerShare <= 0}
            onClick={() => {
              onConfirm({
                code: position.code,
                name: position.name,
                exDate,
                cashPerShare,
                anchorHigh: orderPlan.anchorHigh,
                creditDividendCash,
                dividendCashAmount: effectiveDivCash,
              });
              onClose();
            }}
          >
            一键除息调价（可撤销）
          </button>
        </div>
      </div>
    </div>
  );
}

export interface TradeJournalModalProps {
  journal: TradeJournalEntry[];
  onUndoLatest: (entryId: string) => void;
  onClearJournal: () => void;
  onClose: () => void;
}

export function TradeJournalModal({
  journal,
  onUndoLatest,
  onClearJournal,
  onClose,
}: TradeJournalModalProps) {
  const summary = useMemo(() => summarizeTradeJournal(journal), [journal]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="trade-journal-modal"
        className="modal-card"
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="实盘成交台账"
      >
        <div className="panel-header">
          <h2 className="panel-title">
            <BookOpenCheck size={15} />
            实盘成交与除息台账（共 {summary.totalEntries} 笔）
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {journal.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onClearJournal}
                title="仅清空台账记录，不改动当前持仓与现金池"
              >
                <Trash2 size={12} />
                清空记录
              </button>
            )}
            <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div className="journal-kpi-grid mono">
            <div className="stat-tile">
              <div className="stat-tile-label">累计实盘做T净盈亏</div>
              <div className={`stat-tile-val ${summary.realizedTPnl >= 0 ? 'up' : 'down'}`}>
                {summary.realizedTPnl >= 0 ? '+' : ''}
                {summary.realizedTPnl.toFixed(2)} 元
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">累计实录分红入账</div>
              <div className="stat-tile-val" style={{ color: 'var(--r4-buy-color)' }}>
                +{summary.totalDivCredited.toFixed(0)} 元
              </div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">卖三留一转底仓</div>
              <div className="stat-tile-val">+{summary.keptBaseShares} 股</div>
            </div>
            <div className="stat-tile">
              <div className="stat-tile-label">累计税费 · 买/卖/除息</div>
              <div className="stat-tile-val">
                {summary.totalFees.toFixed(1)} 元 · {summary.buyCount}/{summary.sellCount}/{summary.exDivCount}
              </div>
            </div>
          </div>

          {journal.length === 0 ? (
            <div className="diag-box" style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
              暂无实盘成交记录。在右侧面板点击「记一笔 L1 成交」「记一笔止盈复位」或「除息调价」后，每笔记录都会保存在此并支持一键撤销。
            </div>
          ) : (
            <div className="journal-list">
              {journal.map((e, idx) => (
                <div key={e.id} className="journal-row">
                  <div className="journal-row-main">
                    <div className="journal-row-head">
                      <span
                        className={`badge ${
                          e.kind === 'BUY_S7'
                            ? 'badge-buy-soft'
                            : e.kind === 'SELL_S7'
                              ? 'badge-sell-soft'
                              : 'badge-r4-sell'
                        }`}
                      >
                        {e.kind === 'BUY_S7'
                          ? `买 B-L${e.tier ?? ''}`
                          : e.kind === 'SELL_S7'
                            ? e.keepShares > 0
                              ? '卖三留一'
                              : '止盈全卖'
                            : '除息调价'}
                      </span>
                      <strong style={{ fontSize: 13 }}>{e.name}</strong>
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {e.code}
                      </span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-faint)', marginLeft: 'auto' }}>
                        {e.timestamp}
                      </span>
                    </div>
                    <div className="journal-row-note">{e.note}</div>
                    <div className="journal-row-meta mono">
                      {e.kind === 'EX_DIV_ADJUST' ? (
                        <>
                          <span>派息 {e.price.toFixed(3)} 元/股</span>
                          {e.realizedPnl !== null && (
                            <span style={{ color: 'var(--r4-buy-color)' }}>
                              现金池 +{e.realizedPnl.toFixed(0)} 元
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <span>
                            {e.price.toFixed(2)} 元 × {e.shares} 股
                          </span>
                          <span>税费 {e.fee.toFixed(2)} 元</span>
                          {e.realizedPnl !== null && (
                            <span className={e.realizedPnl >= 0 ? 'up' : 'down'}>
                              净盈亏 {e.realizedPnl >= 0 ? '+' : ''}
                              {e.realizedPnl.toFixed(2)} 元
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {idx === 0 && (
                    <button
                      id="btn-undo-latest-journal"
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onUndoLatest(e.id)}
                      title="撤销最新一笔操作并恢复操作前现金池与持仓"
                    >
                      <RotateCcw size={12} />
                      撤销
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
