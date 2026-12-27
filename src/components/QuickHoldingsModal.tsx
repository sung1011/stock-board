import { useEffect, useMemo, useState } from 'react';
import { Calculator, SlidersHorizontal, Sparkles, User, Wallet, X } from 'lucide-react';
import {
  buildLadderLevels,
  estimateTheoreticalTAvgCost,
  inferTierFromTShares,
  splitTotalSharesToTier,
} from '../engine/s5ProR4';
import type { PortfolioConfig, StockAnalysis, StockPosition } from '../types/stock';

export interface QuickHoldingsModalProps {
  config: PortfolioConfig;
  analyses: Record<string, StockAnalysis>;
  onSave: (next: PortfolioConfig) => void;
  onOpenStrategySettings: () => void;
  onClose: () => void;
}

export function QuickHoldingsModal({
  config,
  analyses,
  onSave,
  onOpenStrategySettings,
  onClose,
}: QuickHoldingsModalProps) {
  const [sharedCash, setSharedCash] = useState<number>(config.sharedCash);
  const [stocks, setStocks] = useState<StockPosition[]>(() => structuredClone(config.stocks));
  // Preserve raw text while typing total shares so Backspace/clearing never wipes out baseShares
  const [totalDrafts, setTotalDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const getStockContext = (pos: StockPosition) => {
    const analysis = analyses[pos.code];
    const price = analysis?.quote.price ?? 0;
    const high60d = analysis?.orderPlan.high60d ?? price;
    const stepMult = analysis?.orderPlan.stepMult ?? 1.0;
    const anchorHigh = pos.lockedHigh !== null && pos.lockedHigh > 0 ? pos.lockedHigh : high60d;
    const levels = anchorHigh > 0
      ? buildLadderLevels(anchorHigh, config.params.steps, stepMult)
      : ([0, 0, 0, 0] as [number, number, number, number]);
    const inference = inferTierFromTShares(pos.tShares, pos.unitShares, config.params.mults);
    const estCost =
      pos.tier > 0 && anchorHigh > 0
        ? estimateTheoreticalTAvgCost(pos.tier, levels, config.params.mults)
        : 0;
    return { analysis, price, high60d, anchorHigh, levels, inference, estCost };
  };

  const updateStock = (code: string, updater: (prev: StockPosition) => StockPosition) => {
    setStocks((prev) => prev.map((s) => (s.code === code ? updater(s) : s)));
  };

  const clearTotalDraft = (code: string) => {
    setTotalDrafts((prev) => {
      if (!(code in prev)) return prev;
      const next = { ...prev };
      delete next[code];
      return next;
    });
  };

  const handleTotalSharesInput = (code: string, rawStr: string) => {
    setTotalDrafts((prev) => ({ ...prev, [code]: rawStr }));
    const trimmed = rawStr.trim();
    if (trimmed === '') return;
    const parsed = Math.max(0, Math.round(Number(trimmed) || 0));

    updateStock(code, (prev) => {
      // Never silently reduce baseShares during keystrokes (e.g. Backspace 2800 -> 280 -> 28 -> 0)
      if (parsed < prev.baseShares) {
        return {
          ...prev,
          tShares: 0,
          tier: 0,
          tAvgCost: 0,
        };
      }
      const { tShares, inference } = splitTotalSharesToTier(
        parsed,
        prev.baseShares,
        prev.unitShares,
        config.params.mults,
      );
      const ctx = getStockContext({ ...prev, tShares, tier: inference.tier });
      let nextTAvgCost = prev.tAvgCost;
      if (inference.tier === 0) {
        nextTAvgCost = 0;
      } else if (nextTAvgCost <= 0 && ctx.estCost > 0) {
        nextTAvgCost = ctx.estCost;
      }
      return {
        ...prev,
        tShares,
        tier: inference.tier,
        tAvgCost: nextTAvgCost,
      };
    });
  };

  const handleBaseSharesChange = (code: string, rawBase: number) => {
    clearTotalDraft(code);
    const nextBase = Math.max(0, Math.round(rawBase || 0));
    updateStock(code, (prev) => {
      const inference = inferTierFromTShares(prev.tShares, prev.unitShares, config.params.mults);
      return {
        ...prev,
        baseShares: nextBase,
        tier: inference.tier,
      };
    });
  };

  const handleUnitSharesChange = (code: string, rawUnit: number) => {
    const nextUnit = Math.max(100, Math.round((rawUnit || 100) / 100) * 100);
    updateStock(code, (prev) => {
      const inference = inferTierFromTShares(prev.tShares, nextUnit, config.params.mults);
      const ctx = getStockContext({ ...prev, unitShares: nextUnit, tier: inference.tier });
      return {
        ...prev,
        unitShares: nextUnit,
        tier: inference.tier,
        tAvgCost:
          inference.tier === 0 ? 0 : prev.tAvgCost > 0 ? prev.tAvgCost : ctx.estCost,
      };
    });
  };

  const previewSummary = useMemo(() => {
    let stockValue = 0;
    const weights: Array<{ code: string; name: string; baseWeightPct: number }> = [];
    for (const s of stocks) {
      const px = analyses[s.code]?.quote.price ?? 0;
      stockValue += (s.baseShares + s.tShares) * px;
    }
    const totalEquity = Math.max(0, sharedCash) + stockValue;
    for (const s of stocks) {
      const px = analyses[s.code]?.quote.price ?? 0;
      weights.push({
        code: s.code,
        name: analyses[s.code]?.position.name ?? s.name,
        baseWeightPct: totalEquity > 0 ? ((s.baseShares * px) / totalEquity) * 100 : 0,
      });
    }
    return { totalEquity, weights };
  }, [stocks, sharedCash, analyses]);

  const keepAllowed = sharedCash >= config.cashFloor;

  const handleSave = () => {
    // If user explicitly left a smaller non-empty totalDraft (< baseShares), reconcile baseShares on Save
    const finalStocks = stocks.map((s) => {
      const rawDraft = totalDrafts[s.code];
      if (rawDraft !== undefined && rawDraft.trim() !== '') {
        const parsed = Math.max(0, Math.round(Number(rawDraft) || 0));
        if (parsed < s.baseShares) {
          return { ...s, baseShares: parsed, tShares: 0, tier: 0 as const, tAvgCost: 0 };
        }
      }
      return s;
    });

    onSave({
      ...config,
      sharedCash: Math.max(0, Number(sharedCash) || 0),
      stocks: finalStocks,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="quick-holdings-modal"
        className="modal-card qh-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="快速录入与对账当前持仓"
      >
        <div className="panel-header">
          <h2 className="panel-title">
            <Wallet size={15} style={{ color: 'var(--cfg-personal-color)' }} />
            快速录入 / 对账当前持仓
            <span className="cfg-badge personal">
              <span className="cfg-dot personal" />
              个人配置
            </span>
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              id="btn-qh-open-strategy"
              type="button"
              className="btn btn-sm"
              style={{
                borderColor: 'var(--cfg-strategy-border)',
                color: 'var(--cfg-strategy-color)',
                background: 'var(--cfg-strategy-bg)',
              }}
              onClick={() => {
                onClose();
                onOpenStrategySettings();
              }}
              title="查看或修改 S5-Pro × R4 策略规则参数"
            >
              <SlidersHorizontal size={12} />
              策略配置
            </button>
            <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          {/* Personal vs Strategy color key */}
          <div className="qh-legend-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="cfg-badge personal">
                  <User size={11} />
                  个人配置
                </span>
                <span>填你的现金与券商总股数，自动拆分底仓/T 仓并反推已买档位</span>
              </span>
            </div>
            <span className="cfg-badge strategy" title="固定步长、止盈与股息率阈值在策略配置中单独管理">
              <span className="cfg-dot strategy" />
              不改动策略规则
            </span>
          </div>

          {/* 1. Personal Shared Cash Pool */}
          <div className="cfg-zone personal">
            <div className="cfg-zone-head">
              <span className="cfg-zone-title">
                <span className="cfg-dot personal" />
                全账户共享现金池
              </span>
              <span className={`badge ${keepAllowed ? 'badge-r4-buy' : 'badge-r4-sell'}`}>
                {keepAllowed
                  ? `≥ ${(config.cashFloor / 10000).toFixed(0)} 万红线 · 允许卖三留一`
                  : `< ${(config.cashFloor / 10000).toFixed(0)} 万红线 · 全卖回血`}
              </span>
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="qh-shared-cash">共享现金池总计（元 · 场内现金+货基/国债ETF+活期）</label>
                <input
                  id="qh-shared-cash"
                  type="number"
                  step={1000}
                  min={0}
                  className="input"
                  value={sharedCash}
                  onChange={(e) => setSharedCash(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)', paddingBottom: 7 }}>
                  约 <strong>{(sharedCash / 10000).toFixed(2)} 万元</strong>（红线{' '}
                  {(config.cashFloor / 10000).toFixed(0)} 万可在策略配置中改）
                </div>
              </div>
            </div>
          </div>

          {/* 2. Per-Stock Total Shares -> Auto Tier Inference */}
          <div className="qh-stock-grid">
            {stocks.map((pos) => {
              const { analysis, price, high60d, inference, estCost } = getStockContext(pos);
              const totalShares = pos.baseShares + pos.tShares;
              const draftStr = totalDrafts[pos.code];
              const displayTotal = draftStr !== undefined ? draftStr : String(totalShares);
              const draftNum =
                draftStr !== undefined && draftStr.trim() !== ''
                  ? Math.max(0, Math.round(Number(draftStr) || 0))
                  : null;
              const isBelowBase = draftNum !== null && draftNum < pos.baseShares;
              const stockName = analysis?.position.name ?? pos.name;
              const mvWan = (((draftNum ?? totalShares) * price) / 10000).toFixed(2);

              return (
                <div key={pos.code} id={`qh-card-${pos.code}`} className="cfg-zone personal">
                  <div className="cfg-zone-head">
                    <span className="cfg-zone-title" style={{ color: 'var(--text-primary)' }}>
                      <span className="cfg-dot personal" />
                      {stockName}
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500 }}>
                        {pos.code}
                      </span>
                    </span>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      现价 {price > 0 ? price.toFixed(2) : '--'} · 市值 {mvWan}万
                    </span>
                  </div>

                  {/* Primary Broker Total Shares Input */}
                  <div className="qh-total-row">
                    <div className="field" style={{ flex: 1 }}>
                      <label htmlFor={`qh-total-${pos.code}`}>
                        券商当前总持仓（股 · 自动拆出 T 仓与档位）
                      </label>
                      <input
                        id={`qh-total-${pos.code}`}
                        type="number"
                        step={100}
                        min={0}
                        className="input qh-total-input"
                        value={displayTotal}
                        onChange={(e) => handleTotalSharesInput(pos.code, e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Live Auto-Inference Bar */}
                  <div id={`qh-infer-${pos.code}`} className="cfg-infer-bar mono">
                    {isBelowBase ? (
                      <>
                        <span>
                          <Calculator size={12} style={{ verticalAlign: '-2px', marginRight: 4, color: 'var(--cfg-personal-color)' }} />
                          低于设定底仓（{pos.baseShares} 股），保存将调低底仓
                        </span>
                        <button
                          type="button"
                          className="cfg-est-btn"
                          onClick={() => {
                            updateStock(pos.code, (prev) => ({
                              ...prev,
                              baseShares: draftNum,
                              tShares: 0,
                              tier: 0,
                              tAvgCost: 0,
                            }));
                            clearTotalDraft(pos.code);
                          }}
                        >
                          同步底仓为 {draftNum}
                        </button>
                      </>
                    ) : pos.tShares > 0 ? (
                      <>
                        <span>
                          <Calculator size={12} style={{ verticalAlign: '-2px', marginRight: 4, color: 'var(--cfg-personal-color)' }} />
                          底仓 {pos.baseShares} + T仓 <strong>{pos.tShares}</strong> 股（
                          {inference.grids.toFixed(1)} 格）
                        </span>
                        <span className="cfg-badge personal">
                          已推算 L{pos.tier}
                          {!inference.exact && ` · 标准${inference.expectedTShares}股`}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>
                          <Calculator size={12} style={{ verticalAlign: '-2px', marginRight: 4, color: 'var(--cfg-personal-color)' }} />
                          全部为底仓（{pos.baseShares} 股），T 仓空仓
                        </span>
                        <span className="badge badge-neutral">0 档 · 待买 L1</span>
                      </>
                    )}
                  </div>

                  {/* Core Base / Unit / Optional Base Cost */}
                  <div className="qh-subgrid-3">
                    <div className="field">
                      <label htmlFor={`qh-base-${pos.code}`}>核心底仓（股）</label>
                      <input
                        id={`qh-base-${pos.code}`}
                        type="number"
                        step={100}
                        min={0}
                        className="input"
                        value={pos.baseShares}
                        onChange={(e) => handleBaseSharesChange(pos.code, Number(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`qh-unit-${pos.code}`}>单格（股/格）</label>
                      <input
                        id={`qh-unit-${pos.code}`}
                        type="number"
                        step={100}
                        min={100}
                        className="input"
                        value={pos.unitShares}
                        onChange={(e) => handleUnitSharesChange(pos.code, Number(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`qh-basecost-${pos.code}`}>底仓均价（可选）</label>
                      <input
                        id={`qh-basecost-${pos.code}`}
                        type="number"
                        step={0.01}
                        min={0}
                        className="input"
                        value={pos.baseCostPrice ?? ''}
                        placeholder={price > 0 ? `${price.toFixed(2)}` : '元'}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          updateStock(pos.code, (prev) => ({
                            ...prev,
                            baseCostPrice: raw === '' ? null : Math.max(0.01, Number(raw) || 0),
                          }));
                        }}
                      />
                    </div>
                  </div>

                  {/* Auto-shown T-Position Reconciliation Box when T-shares > 0 */}
                  {(pos.tShares > 0 || pos.tier > 0) && (
                    <div className="qh-t-box">
                      <div className="form-grid">
                        <div className="field">
                          <label htmlFor={`qh-tier-${pos.code}`}>已买档位（自动反推）</label>
                          <select
                            id={`qh-tier-${pos.code}`}
                            className="input"
                            value={pos.tier}
                            onChange={(e) => {
                              const nextTier = Number(e.target.value) as 0 | 1 | 2 | 3 | 4;
                              updateStock(pos.code, (prev) => ({
                                ...prev,
                                tier: nextTier,
                              }));
                            }}
                          >
                            <option value={0}>0 · 空仓待买 L1</option>
                            <option value={1}>1 · 已成交 L1</option>
                            <option value={2}>2 · 已成交 L2</option>
                            <option value={3}>3 · 已成交 L3</option>
                            <option value={4}>4 · 已成交 L4</option>
                          </select>
                        </div>

                        <div className="field">
                          <label
                            htmlFor={`qh-tcost-${pos.code}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 4,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <span>T 仓均价</span>
                            {estCost > 0 && (
                              <button
                                id={`btn-qh-est-${pos.code}`}
                                type="button"
                                className="cfg-est-btn mono"
                                onClick={() =>
                                  updateStock(pos.code, (prev) => ({ ...prev, tAvgCost: estCost }))
                                }
                                title={`按 L1~L${pos.tier} 理论档位加权估算`}
                              >
                                <Sparkles size={10} style={{ verticalAlign: '-1px', marginRight: 2 }} />
                                估 {estCost.toFixed(2)}
                              </button>
                            )}
                          </label>
                          <input
                            id={`qh-tcost-${pos.code}`}
                            type="number"
                            step={0.01}
                            min={0}
                            className="input"
                            value={pos.tAvgCost || ''}
                            placeholder={estCost > 0 ? estCost.toFixed(2) : '0.00'}
                            onChange={(e) =>
                              updateStock(pos.code, (prev) => ({
                                ...prev,
                                tAvgCost: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                          />
                        </div>
                      </div>

                      <div className="field">
                        <label
                          htmlFor={`qh-anchor-${pos.code}`}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                        >
                          <span>锁定高点（空=自动60日高点 {high60d > 0 ? high60d.toFixed(2) : '--'}）</span>
                          <span className="cfg-badge strategy" style={{ padding: '0 6px', fontSize: 10 }}>
                            策略锚点
                          </span>
                        </label>
                        <input
                          id={`qh-anchor-${pos.code}`}
                          type="number"
                          step={0.01}
                          min={0}
                          className="input"
                          value={pos.lockedHigh ?? ''}
                          placeholder={`自动 ${high60d > 0 ? high60d.toFixed(2) : '--'}`}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            updateStock(pos.code, (prev) => ({
                              ...prev,
                              lockedHigh: raw === '' ? null : Math.max(0.01, Number(raw) || 0),
                            }));
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Footer Summary & Actions */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              paddingTop: 6,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              预计总资产 <strong>{(previewSummary.totalEquity / 10000).toFixed(2)} 万</strong>
              {previewSummary.weights.map((w) => (
                <span key={w.code} style={{ marginLeft: 10, color: 'var(--text-muted)' }}>
                  {w.name}底仓 {w.baseWeightPct.toFixed(1)}%
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn" onClick={onClose}>
                取消
              </button>
              <button
                id="btn-quick-holdings-save"
                type="button"
                className="btn btn-primary"
                onClick={handleSave}
              >
                保存并生效
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
