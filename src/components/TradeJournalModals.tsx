import { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BookOpenCheck,
  CalendarClock,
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
import type { StockAnalysis, TradeJournalEntry } from '../types/stock';

export interface QuickTradeConfirmModalProps {
  mode: 'buy' | 'sell';
  analysis: StockAnalysis;
  sharedCash: number;
  onConfirmBuy: (draft: QuickBuyDraft) => void;
  onConfirmSell: (draft: QuickSellDraft) => void;
  onClose: () => void;
}

export function QuickTradeConfirmModal({
  mode,
  analysis,
  sharedCash,
  onConfirmBuy,
  onConfirmSell,
  onClose,
}: QuickTradeConfirmModalProps) {
  const { position, orderPlan } = analysis;
  const buy = orderPlan.nextBuy;
  const sell = orderPlan.nextSell;

  const initialPrice = mode === 'buy' ? (buy?.price ?? orderPlan.lastPrice) : (sell?.price ?? orderPlan.lastPrice);
  const initialShares = mode === 'buy' ? (buy?.shares ?? position.unitShares) : (sell?.sellShares ?? position.tShares);
  const initialKeepShares = mode === 'sell' ? (sell?.keepShares ?? 0) : 0;

  const [price, setPrice] = useState(initialPrice);
  const [shares, setShares] = useState(initialShares);
  const [keepShares, setKeepShares] = useState(initialKeepShares);
  const [feeTouched, setFeeTouched] = useState(false);
  const [manualFee, setManualFee] = useState(() =>
    estimateAShareTradeFee(mode === 'buy' ? 'BUY_S6' : 'SELL_S6', initialPrice * initialShares),
  );
  const [note, setNote] = useState('');

  const grossAmount = Math.max(0, price * shares);
  const autoFee = estimateAShareTradeFee(mode === 'buy' ? 'BUY_S6' : 'SELL_S6', grossAmount);
  const effectiveFee = feeTouched ? Math.max(0, manualFee) : autoFee;

  const preview = useMemo(() => {
    if (mode === 'buy') {
      const totalOutlay = grossAmount + effectiveFee;
      const newTShares = position.tShares + shares;
      const newAvg =
        newTShares > 0
          ? (position.tShares * position.tAvgCost + totalOutlay) / newTShares
          : 0;
      return {
        newCash: Math.max(0, sharedCash - totalOutlay),
        newTShares,
        newAvg,
        netPnl: null as number | null,
      };
    }
    const netProceeds = Math.max(0, grossAmount - effectiveFee);
    const validKeep = Math.max(0, Math.min(position.tShares - shares, keepShares));
    const netPnl =
      position.tAvgCost > 0
        ? netProceeds + validKeep * price - position.tShares * position.tAvgCost
        : null;
    return {
      newCash: sharedCash + netProceeds,
      newTShares: 0,
      newAvg: 0,
      netPnl,
    };
  }, [mode, grossAmount, effectiveFee, position, shares, keepShares, price, sharedCash]);

  const handleSubmit = () => {
    if (price <= 0 || shares <= 0) return;
    if (mode === 'buy') {
      onConfirmBuy({
        code: position.code,
        name: position.name,
        tier: buy?.tier ?? Math.min(4, position.tier + 1),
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
      <div
        id="quick-trade-confirm-modal"
        className="modal-card"
        style={{ maxWidth: 480 }}
        onClick={(e) => e.stopPropagation()}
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
              ? `实盘买入记账 · ${position.name} B-L${buy?.tier ?? position.tier + 1}`
              : `实盘止盈记账 · ${position.name} S 复位`}
          </h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div className="form-grid">
            <div className="field">
              <label htmlFor="inp-fill-price">实际成交价（元）</label>
              <input
                id="inp-fill-price"
                type="number"
                step={0.01}
                min={0.01}
                className="input mono"
                value={price}
                onChange={(e) => setPrice(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
            <div className="field">
              <label htmlFor="inp-fill-shares">{mode === 'buy' ? '成交股数（股）' : '卖出股数（股）'}</label>
              <input
                id="inp-fill-shares"
                type="number"
                step={100}
                min={100}
                className="input mono"
                value={shares}
                onChange={(e) => {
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
                <label htmlFor="inp-fill-keep">留存转底仓（股 · 卖三留一）</label>
                <input
                  id="inp-fill-keep"
                  type="number"
                  step={100}
                  min={0}
                  max={Math.max(0, position.tShares - shares)}
                  className="input mono"
                  value={keepShares}
                  onChange={(e) =>
                    setKeepShares(Math.max(0, Math.min(position.tShares - shares, Number(e.target.value) || 0)))
                  }
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="inp-fill-fee">
                佣金+印花税（元 · 默认万1.5{mode === 'sell' ? '+万5' : ''}）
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

          <div className="diag-box mono" style={{ fontSize: 12, lineHeight: 1.7 }}>
            <div>
              成交总额：<strong>{(grossAmount / 10000).toFixed(2)} 万</strong> · 税费{' '}
              <strong>{effectiveFee.toFixed(2)} 元</strong>
            </div>
            <div>
              共享现金池：{(sharedCash / 10000).toFixed(2)} 万 →{' '}
              <strong>{(preview.newCash / 10000).toFixed(2)} 万</strong>
            </div>
            {mode === 'buy' ? (
              <div>
                成交后 T 仓：<strong>{preview.newTShares} 股</strong> · 含费均价{' '}
                <strong>{preview.newAvg.toFixed(2)} 元</strong>
              </div>
            ) : (
              <div>
                本次做 T 净盈亏：
                <strong className={preview.netPnl !== null && preview.netPnl >= 0 ? 'up' : 'down'}>
                  {preview.netPnl !== null
                    ? `${preview.netPnl >= 0 ? '+' : ''}${preview.netPnl.toFixed(2)} 元`
                    : '--'}
                </strong>
                {keepShares > 0 && ` · 转底仓 +${keepShares} 股`}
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
            type="button"
            className={`btn ${mode === 'buy' ? 'btn-buy' : 'btn-sell'}`}
            onClick={handleSubmit}
          >
            确认记账（支持一键撤销）
          </button>
        </div>
      </div>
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
                          e.kind === 'BUY_S6'
                            ? 'badge-buy-soft'
                            : e.kind === 'SELL_S6'
                              ? 'badge-sell-soft'
                              : 'badge-r4-sell'
                        }`}
                      >
                        {e.kind === 'BUY_S6'
                          ? `买 B-L${e.tier ?? ''}`
                          : e.kind === 'SELL_S6'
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
