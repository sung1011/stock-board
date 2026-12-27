import { useEffect, useMemo, useState } from 'react';
import { Calculator, SlidersHorizontal, Sparkles, User, Wallet, X } from 'lucide-react';
import {
  type CashPoolInputMode,
  type HoldingValuationItem,
  computeFromBrokerCash,
  computeFromBrokerTotal,
  computeHoldingValuations,
  decomposeSharedCashToBrokerCash,
  deriveBrokerTotalFromSharedCash,
  round2,
  suggestCashFloor,
} from '../engine/cashPoolInput';
import {
  buildLadderLevels,
  estimateTheoreticalTAvgCost,
  inferTierFromTShares,
  splitTotalSharesToTier,
} from '../engine/s5ProR4';
import { loadCashPoolInputPrefs, saveCashPoolInputPrefs } from '../services/storage';
import type { PortfolioConfig, StockAnalysis, StockPosition } from '../types/stock';

export interface QuickHoldingsModalProps {
  config: PortfolioConfig;
  analyses: Record<string, StockAnalysis>;
  onSave: (next: PortfolioConfig) => void;
  onOpenStrategySettings: () => void;
  onClose: () => void;
}

function parseInputMoney(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = Number(trimmed);
  return Number.isFinite(n) ? Math.max(0, round2(n)) : 0;
}

function moneyToInputStr(amount: number, emptyWhenZero = false): string {
  const clean = Math.max(0, round2(amount));
  if (emptyWhenZero && clean === 0) return '';
  return String(clean);
}

function formatWan(amount: number): string {
  return `${(amount / 10000).toFixed(2)} 万`;
}

function formatYuan(amount: number): string {
  const clean = round2(amount);
  const isWhole = Math.abs(clean - Math.round(clean)) < 1e-6;
  return clean.toLocaleString('zh-CN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function resolvePrice(analysis: StockAnalysis | undefined): number {
  if (!analysis) return 0;
  if (analysis.quote.price > 0) return analysis.quote.price;
  if (analysis.orderPlan.lastPrice > 0) return analysis.orderPlan.lastPrice;
  return 0;
}

export function QuickHoldingsModal({
  config,
  analyses,
  onSave,
  onOpenStrategySettings,
  onClose,
}: QuickHoldingsModalProps) {
  const [stocks, setStocks] = useState<StockPosition[]>(() => structuredClone(config.stocks));
  // Preserve raw text while typing total shares so Backspace/clearing never wipes out baseShares
  const [totalDrafts, setTotalDrafts] = useState<Record<string, string>>({});

  const initialBootstrap = useMemo(() => {
    const prefs = loadCashPoolInputPrefs();
    const initItems: HoldingValuationItem[] = config.stocks.map((s) => ({
      code: s.code,
      name: analyses[s.code]?.position.name ?? s.name,
      baseShares: s.baseShares,
      tShares: s.tShares,
      price: resolvePrice(analyses[s.code]),
    }));
    const initValuations = computeHoldingValuations(initItems);
    const decomposed = decomposeSharedCashToBrokerCash(
      config.sharedCash,
      prefs.mmfCash,
      prefs.offExchangeCash,
    );
    const initOffExchange =
      prefs.mode === 'broker_cash'
        ? decomposed.offExchangeCash
        : Math.min(
            prefs.offExchangeCash,
            round2(config.sharedCash + initValuations.boardStockValue + prefs.otherStockValue),
          );
    const initMmf = prefs.mode === 'broker_cash' ? decomposed.mmfCash : prefs.mmfCash;
    return {
      mode: prefs.mode,
      otherStockValue: prefs.otherStockValue,
      mmfCash: initMmf,
      offExchangeCash: initOffExchange,
      availableCash: decomposed.availableCash,
    };
    // Intentionally capture initial mount snapshot only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [cashMode, setCashMode] = useState<CashPoolInputMode>(initialBootstrap.mode);
  // Null means "not manually edited yet" -> smoothly tracks live quotes arriving after mount
  const [brokerTotalOverrideStr, setBrokerTotalOverrideStr] = useState<string | null>(null);
  const [otherStockStr, setOtherStockStr] = useState(() =>
    moneyToInputStr(initialBootstrap.otherStockValue, true),
  );
  const [availableCashStr, setAvailableCashStr] = useState(() =>
    moneyToInputStr(initialBootstrap.availableCash),
  );
  const [mmfCashStr, setMmfCashStr] = useState(() => moneyToInputStr(initialBootstrap.mmfCash, true));
  const [offExchangeStr, setOffExchangeStr] = useState(() =>
    moneyToInputStr(initialBootstrap.offExchangeCash, true),
  );
  const [directCashStr, setDirectCashStr] = useState(() => moneyToInputStr(config.sharedCash));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const getStockContext = (pos: StockPosition) => {
    const analysis = analyses[pos.code];
    const price = resolvePrice(analysis);
    const high60d = analysis?.orderPlan.high60d ?? price;
    const stepMult = analysis?.orderPlan.stepMult ?? 1.0;
    const anchorHigh = pos.lockedHigh !== null && pos.lockedHigh > 0 ? pos.lockedHigh : high60d;
    const levels =
      anchorHigh > 0
        ? buildLadderLevels(anchorHigh, config.params.steps, stepMult)
        : ([0, 0, 0, 0] as [number, number, number, number]);
    const inference = inferTierFromTShares(pos.tShares, pos.unitShares, config.params.mults);
    const estCost =
      pos.tier > 0 && anchorHigh > 0
        ? estimateTheoreticalTAvgCost(pos.tier, levels, config.params.mults)
        : 0;
    return { analysis, price, high60d, anchorHigh, levels, inference, estCost };
  };

  // Effective holdings reflecting any in-progress totalDrafts (< baseShares) for live valuation
  const holdingItems: HoldingValuationItem[] = useMemo(
    () =>
      stocks.map((s) => {
        const rawDraft = totalDrafts[s.code];
        let effBase = s.baseShares;
        let effT = s.tShares;
        if (rawDraft !== undefined && rawDraft.trim() !== '') {
          const parsed = Math.max(0, Math.round(Number(rawDraft) || 0));
          if (parsed < s.baseShares) {
            effBase = parsed;
            effT = 0;
          }
        }
        return {
          code: s.code,
          name: analyses[s.code]?.position.name ?? s.name,
          baseShares: effBase,
          tShares: effT,
          price: resolvePrice(analyses[s.code]),
        };
      }),
    [stocks, totalDrafts, analyses],
  );

  const holdingSummary = useMemo(() => computeHoldingValuations(holdingItems), [holdingItems]);

  const otherStockVal = parseInputMoney(otherStockStr);
  const availableCashVal = parseInputMoney(availableCashStr);
  const mmfCashVal = parseInputMoney(mmfCashStr);
  const offExchangeVal = parseInputMoney(offExchangeStr);
  const directCashVal = parseInputMoney(directCashStr);

  const derivedInitialBrokerTotalStr = moneyToInputStr(
    deriveBrokerTotalFromSharedCash(
      config.sharedCash,
      holdingSummary.boardStockValue,
      otherStockVal,
      offExchangeVal,
    ),
  );
  const brokerTotalStr = brokerTotalOverrideStr ?? derivedInitialBrokerTotalStr;
  const brokerTotalVal = parseInputMoney(brokerTotalStr);

  const brokerTotalCalc = useMemo(
    () =>
      computeFromBrokerTotal(
        brokerTotalVal,
        holdingItems,
        otherStockVal,
        offExchangeVal,
        config.sharedCash,
      ),
    [brokerTotalVal, holdingItems, otherStockVal, offExchangeVal, config.sharedCash],
  );

  const brokerCashCalc = useMemo(
    () =>
      computeFromBrokerCash(
        availableCashVal,
        mmfCashVal,
        offExchangeVal,
        holdingSummary.boardStockValue,
      ),
    [availableCashVal, mmfCashVal, offExchangeVal, holdingSummary.boardStockValue],
  );

  const effectiveSharedCash =
    cashMode === 'broker_total'
      ? brokerTotalCalc.derivedCash
      : cashMode === 'broker_cash'
        ? brokerCashCalc.derivedCash
        : directCashVal;

  const lockBrokerTotalIfUnedited = () => {
    setBrokerTotalOverrideStr((prev) => prev ?? derivedInitialBrokerTotalStr);
  };

  const handleSwitchCashMode = (nextMode: CashPoolInputMode) => {
    if (nextMode === cashMode) return;
    const currentCash = effectiveSharedCash;

    if (nextMode === 'direct') {
      setDirectCashStr(moneyToInputStr(currentCash));
    } else if (nextMode === 'broker_cash') {
      const parts = decomposeSharedCashToBrokerCash(currentCash, mmfCashVal, offExchangeVal);
      setAvailableCashStr(moneyToInputStr(parts.availableCash));
      setMmfCashStr(moneyToInputStr(parts.mmfCash, true));
      setOffExchangeStr(moneyToInputStr(parts.offExchangeCash, true));
    } else {
      const cappedOffEx = Math.min(
        offExchangeVal,
        round2(currentCash + holdingSummary.boardStockValue + otherStockVal),
      );
      if (cappedOffEx !== offExchangeVal) {
        setOffExchangeStr(moneyToInputStr(cappedOffEx, true));
      }
      const nextTotal = deriveBrokerTotalFromSharedCash(
        currentCash,
        holdingSummary.boardStockValue,
        otherStockVal,
        cappedOffEx,
      );
      setBrokerTotalOverrideStr(moneyToInputStr(nextTotal));
    }
    setCashMode(nextMode);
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
    lockBrokerTotalIfUnedited();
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
    lockBrokerTotalIfUnedited();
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
        tAvgCost: inference.tier === 0 ? 0 : prev.tAvgCost > 0 ? prev.tAvgCost : ctx.estCost,
      };
    });
  };

  const previewSummary = useMemo(() => {
    const totalEquity = round2(Math.max(0, effectiveSharedCash) + holdingSummary.boardStockValue);
    const weights = holdingSummary.items.map((item) => ({
      code: item.code,
      name: item.name,
      baseWeightPct: totalEquity > 0 ? ((item.baseShares * item.price) / totalEquity) * 100 : 0,
    }));
    return { totalEquity, weights };
  }, [holdingSummary, effectiveSharedCash]);

  const keepAllowed = effectiveSharedCash >= config.cashFloor;
  const suggestedFloor = useMemo(() => suggestCashFloor(effectiveSharedCash), [effectiveSharedCash]);
  const showFloorHint =
    suggestedFloor !== null &&
    effectiveSharedCash > 0 &&
    effectiveSharedCash < config.cashFloor &&
    suggestedFloor < config.cashFloor;

  const commitSave = () => {
    saveCashPoolInputPrefs({
      mode: cashMode,
      otherStockValue: otherStockVal,
      mmfCash: mmfCashVal,
      offExchangeCash: offExchangeVal,
    });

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
      sharedCash: Math.max(0, round2(effectiveSharedCash)),
      stocks: finalStocks,
    });
  };

  const handleSave = () => {
    commitSave();
    onClose();
  };

  const handleSaveAndAdjustFloor = () => {
    commitSave();
    onClose();
    onOpenStrategySettings();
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
            个人持仓与资金配置
            <span className="cfg-badge personal">
              <span className="cfg-dot personal" />
              仅个人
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
                  仅个人数据
                </span>
                <span>直接照抄券商总资产 / 可用资金与总股数，自动算出现金池并反推已买档位</span>
              </span>
            </div>
            <span className="cfg-badge strategy" title="固定步长、止盈、红线与股息率阈值在策略配置中单独管理">
              <span className="cfg-dot strategy" />
              绝不改动策略规则
            </span>
          </div>

          {/* 1. Personal Shared Cash Pool (Broker-App 3-Mode Input) */}
          <div className="cfg-zone personal">
            <div className="cfg-zone-head">
              <span className="cfg-zone-title">
                <span className="cfg-dot personal" />
                全账户共享现金池
              </span>
              <span className={`badge ${keepAllowed ? 'badge-r4-buy' : 'badge-r4-sell'}`}>
                {keepAllowed
                  ? `≥ ${(config.cashFloor / 10000).toFixed(1).replace(/\.0$/, '')} 万红线 · 允许卖三留一`
                  : `< ${(config.cashFloor / 10000).toFixed(1).replace(/\.0$/, '')} 万红线 · 全卖回血`}
              </span>
            </div>

            <div className="segmented cash-mode-tabs" role="tablist" aria-label="现金池录入方式">
              <button
                id="tab-cash-broker-total"
                type="button"
                role="tab"
                aria-selected={cashMode === 'broker_total'}
                className={`seg-btn ${cashMode === 'broker_total' ? 'active' : ''}`}
                onClick={() => handleSwitchCashMode('broker_total')}
              >
                券商总资产
              </button>
              <button
                id="tab-cash-broker-cash"
                type="button"
                role="tab"
                aria-selected={cashMode === 'broker_cash'}
                className={`seg-btn ${cashMode === 'broker_cash' ? 'active' : ''}`}
                onClick={() => handleSwitchCashMode('broker_cash')}
              >
                券商可用资金
              </button>
              <button
                id="tab-cash-direct"
                type="button"
                role="tab"
                aria-selected={cashMode === 'direct'}
                className={`seg-btn ${cashMode === 'direct' ? 'active' : ''}`}
                onClick={() => handleSwitchCashMode('direct')}
              >
                直接填现金池
              </button>
            </div>

            {cashMode === 'broker_total' && (
              <div className="cash-mode-body">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="qh-broker-total">券商 App「总资产」（元）</label>
                    <span className="mono field-wan-hint">≈ {formatWan(brokerTotalVal)}</span>
                  </div>
                  <input
                    id="qh-broker-total"
                    type="number"
                    step="any"
                    min={0}
                    className="input qh-total-input"
                    placeholder="直接照抄券商资产页顶部总资产"
                    value={brokerTotalStr}
                    onChange={(e) => setBrokerTotalOverrideStr(e.target.value)}
                  />
                  <div className="field-helper">
                    专户最省事（仅买本看板股票 + 现金/货基/逆回购）：自动扣减下方已填持仓市值，场内货基与挂单冻结资金一次全包。
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <div className="field-label-row">
                      <label htmlFor="qh-other-stock-val">同账户其他股票市值（元·选填）</label>
                      {otherStockVal > 0 && (
                        <span className="mono field-wan-hint">-{formatWan(otherStockVal)}</span>
                      )}
                    </div>
                    <input
                      id="qh-other-stock-val"
                      type="number"
                      step="any"
                      min={0}
                      className="input"
                      placeholder="0（仅买平安/招行留空）"
                      value={otherStockStr}
                      onChange={(e) => {
                        lockBrokerTotalIfUnedited();
                        setOtherStockStr(e.target.value);
                      }}
                    />
                  </div>
                  <div className="field">
                    <div className="field-label-row">
                      <label htmlFor="qh-off-exchange-total">场外活期备用金（元·选填）</label>
                      {offExchangeVal > 0 && (
                        <span className="mono field-wan-hint">+{formatWan(offExchangeVal)}</span>
                      )}
                    </div>
                    <input
                      id="qh-off-exchange-total"
                      type="number"
                      step="any"
                      min={0}
                      className="input"
                      placeholder="0（银行卡留给L4的钱）"
                      value={offExchangeStr}
                      onChange={(e) => {
                        lockBrokerTotalIfUnedited();
                        setOffExchangeStr(e.target.value);
                      }}
                    />
                  </div>
                </div>

                <div id="cash-derived-summary" className="cash-formula-box">
                  <div className="cash-formula-main">
                    <span className="cash-formula-label">
                      <Calculator size={13} />
                      自动算得 · 共享现金池
                    </span>
                    <span className="mono cash-formula-val">
                      {formatWan(effectiveSharedCash)}
                      <span className="cash-formula-yuan">（{formatYuan(effectiveSharedCash)} 元）</span>
                    </span>
                  </div>
                  <div className="mono cash-formula-detail">
                    总资产 {formatWan(brokerTotalVal)} − 下方持仓 {formatWan(brokerTotalCalc.boardStockValue)}
                    （{brokerTotalCalc.items.map((i) => `${i.name} ${i.totalShares}股`).join(' + ')}）
                    {otherStockVal > 0 ? ` − 其他股 ${formatWan(otherStockVal)}` : ''}
                    {offExchangeVal > 0 ? ` + 场外 ${formatWan(offExchangeVal)}` : ''}
                  </div>
                </div>

                {brokerTotalCalc.hasMissingQuote && (
                  <div className="diag-box r4-sell">
                    行情尚未加载完成，暂无法按最新价扣减持仓市值（当前保留原现金池{' '}
                    <span className="mono">{formatWan(config.sharedCash)}</span>
                    ）。请稍候行情刷新，或切换至「券商可用资金」录入。
                  </div>
                )}

                {!brokerTotalCalc.hasMissingQuote && brokerTotalCalc.deficit > 0 && (
                  <div id="cash-deficit-warning" className="diag-box r4-sell">
                    输入的总资产比扣除的持仓市值少了{' '}
                    <strong className="mono">{formatWan(brokerTotalCalc.deficit)}</strong>
                    ，现金池已按 0 元计。请先核对下方各股持仓股数、其他股票市值，或确认单位为「元」。
                  </div>
                )}
              </div>
            )}

            {cashMode === 'broker_cash' && (
              <div className="cash-mode-body">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="qh-broker-available">券商 App「可用资金」（元 · 第1梯队）</label>
                    <span className="mono field-wan-hint">≈ {formatWan(availableCashVal)}</span>
                  </div>
                  <input
                    id="qh-broker-available"
                    type="number"
                    step="any"
                    min={0}
                    className="input qh-total-input"
                    placeholder="直接照抄券商资产页「可用资金」"
                    value={availableCashStr}
                    onChange={(e) => setAvailableCashStr(e.target.value)}
                  />
                  <div className="field-helper">
                    适合同账户还混持其他股票：完全不受其他股票干扰，建议在收盘后或未挂买单时读取最准。
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <div className="field-label-row">
                      <label htmlFor="qh-mmf-cash">场内货基 / 逆回购（元 · 第2梯队）</label>
                      {mmfCashVal > 0 && (
                        <span className="mono field-wan-hint">+{formatWan(mmfCashVal)}</span>
                      )}
                    </div>
                    <input
                      id="qh-mmf-cash"
                      type="number"
                      step="any"
                      min={0}
                      className="input"
                      placeholder="0（如华宝添益/银华日利）"
                      value={mmfCashStr}
                      onChange={(e) => setMmfCashStr(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <div className="field-label-row">
                      <label htmlFor="qh-off-exchange-cash">场外活期备用金（元 · 第3梯队）</label>
                      {offExchangeVal > 0 && (
                        <span className="mono field-wan-hint">+{formatWan(offExchangeVal)}</span>
                      )}
                    </div>
                    <input
                      id="qh-off-exchange-cash"
                      type="number"
                      step="any"
                      min={0}
                      className="input"
                      placeholder="0（银行卡/活期留给L4）"
                      value={offExchangeStr}
                      onChange={(e) => setOffExchangeStr(e.target.value)}
                    />
                  </div>
                </div>

                <div id="cash-derived-summary" className="cash-formula-box">
                  <div className="cash-formula-main">
                    <span className="cash-formula-label">
                      <Calculator size={13} />
                      自动汇总 · 共享现金池
                    </span>
                    <span className="mono cash-formula-val">
                      {formatWan(effectiveSharedCash)}
                      <span className="cash-formula-yuan">（{formatYuan(effectiveSharedCash)} 元）</span>
                    </span>
                  </div>
                  <div className="mono cash-formula-detail">
                    可用 {formatWan(availableCashVal)}
                    {mmfCashVal > 0 ? ` + 货基/逆回购 ${formatWan(mmfCashVal)}` : ''}
                    {offExchangeVal > 0 ? ` + 场外 ${formatWan(offExchangeVal)}` : ''}
                    {' · '}估算组合总资产 {formatWan(previewSummary.totalEquity)}
                  </div>
                </div>
              </div>
            )}

            {cashMode === 'direct' && (
              <div className="cash-mode-body">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="qh-shared-cash">共享现金池总计（元 · 场内现金+货基/国债ETF+活期，不含持股）</label>
                    <span className="mono field-wan-hint">≈ {formatWan(directCashVal)}</span>
                  </div>
                  <input
                    id="qh-shared-cash"
                    type="number"
                    step="any"
                    min={0}
                    className="input qh-total-input"
                    value={directCashStr}
                    onChange={(e) => setDirectCashStr(e.target.value)}
                  />
                  <div className="field-helper">
                    多只持仓共用的纯现金与准现金余额；系统会自动叠加下方持仓市值算出「账户总资产」。
                  </div>
                </div>
              </div>
            )}

            {showFloorHint && suggestedFloor !== null && (
              <div id="qh-cash-floor-hint" className="cash-floor-hint">
                <span>
                  当前现金池（<strong className="mono">{formatWan(effectiveSharedCash)}</strong>）低于{' '}
                  <strong className="mono">{formatWan(config.cashFloor)}</strong> 红线，L3/L4 将暂停卖三留一。
                </span>
                <button
                  id="btn-qh-save-adjust-floor"
                  type="button"
                  className="btn btn-sm"
                  onClick={handleSaveAndAdjustFloor}
                >
                  <Sparkles size={12} />
                  保存并去调红线（建议 {formatWan(suggestedFloor)}）
                </button>
              </div>
            )}
          </div>

          {/* 2. Per-Stock Total Shares -> Auto Tier Inference */}
          <div className="qh-stock-grid">
            {stocks.map((pos) => {
              const { analysis, price, inference, estCost } = getStockContext(pos);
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
                          <Calculator
                            size={12}
                            style={{ verticalAlign: '-2px', marginRight: 4, color: 'var(--cfg-personal-color)' }}
                          />
                          低于设定底仓（{pos.baseShares} 股），保存将调低底仓
                        </span>
                        <button
                          type="button"
                          className="cfg-est-btn"
                          onClick={() => {
                            lockBrokerTotalIfUnedited();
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
                          <Calculator
                            size={12}
                            style={{ verticalAlign: '-2px', marginRight: 4, color: 'var(--cfg-personal-color)' }}
                          />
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
                          <Calculator
                            size={12}
                            style={{ verticalAlign: '-2px', marginRight: 4, color: 'var(--cfg-personal-color)' }}
                          />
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

export default QuickHoldingsModal;
