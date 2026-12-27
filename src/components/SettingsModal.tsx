import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  RotateCcw,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { DEFAULT_PORTFOLIO, DEFAULT_STRATEGY_PARAMS } from '../config/defaults';
import type { CrossDeviceSyncPayload } from '../services/configSync';
import { getMarketCacheStats, type MarketCacheStats } from '../services/marketCache';
import type { PersistedBacktestRange } from '../services/storage';
import type { PortfolioConfig } from '../types/stock';
import { CrossDeviceSyncSection } from './CrossDeviceSyncSection';

export interface PortfolioSettingsModalProps {
  config: PortfolioConfig;
  backtestRange: PersistedBacktestRange | null;
  cacheBootSummary: string | null;
  onSave: (next: PortfolioConfig) => void;
  onApplySyncedPayload: (payload: CrossDeviceSyncPayload) => void;
  onClearMarketCache: () => Promise<void>;
  onInitializeApp: () => Promise<void>;
  onOpenQuickHoldings?: () => void;
  onClose: () => void;
}

export function PortfolioSettingsModal({
  config,
  backtestRange,
  cacheBootSummary,
  onSave,
  onApplySyncedPayload,
  onClearMarketCache,
  onInitializeApp,
  onOpenQuickHoldings,
  onClose,
}: PortfolioSettingsModalProps) {
  const [sharedCash, setSharedCash] = useState(config.sharedCash);
  const [cashFloor, setCashFloor] = useState(config.cashFloor);
  const [steps, setSteps] = useState<[number, number, number, number]>([
    Number((config.params.steps[0] * 100).toFixed(2)),
    Number((config.params.steps[1] * 100).toFixed(2)),
    Number((config.params.steps[2] * 100).toFixed(2)),
    Number((config.params.steps[3] * 100).toFixed(2)),
  ]);
  const [tpShallow, setTpShallow] = useState(Number((config.params.tpShallow * 100).toFixed(2)));
  const [tpDeep, setTpDeep] = useState(Number((config.params.tpDeep * 100).toFixed(2)));
  const [bearMult, setBearMult] = useState(config.params.bearMult);
  const [dyGateDeep, setDyGateDeep] = useState(Number((config.params.dyGateDeep * 100).toFixed(2)));
  const [dyR4Buy, setDyR4Buy] = useState(Number((config.params.dyR4Buy * 100).toFixed(2)));
  const [dyR4Sell, setDyR4Sell] = useState(Number((config.params.dyR4Sell * 100).toFixed(2)));
  const [importError, setImportError] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<MarketCacheStats | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [confirmInit, setConfirmInit] = useState(false);
  const [initializing, setInitializing] = useState(false);

  useEffect(() => {
    let active = true;
    void getMarketCacheStats().then((stats) => {
      if (active) setCacheStats(stats);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      await onClearMarketCache();
      const stats = await getMarketCacheStats();
      setCacheStats(stats);
    } finally {
      setClearingCache(false);
    }
  };

  const handleConfirmInitialize = async () => {
    setInitializing(true);
    try {
      await onInitializeApp();
    } finally {
      setInitializing(false);
      setConfirmInit(false);
    }
  };

  const handleApply = () => {
    onSave({
      ...config,
      sharedCash: Math.max(0, Number(sharedCash) || 0),
      cashFloor: Math.max(0, Number(cashFloor) || 0),
      params: {
        ...config.params,
        steps: [steps[0] / 100, steps[1] / 100, steps[2] / 100, steps[3] / 100],
        tpShallow: tpShallow / 100,
        tpDeep: tpDeep / 100,
        bearMult: Math.max(1, bearMult),
        dyGateDeep: dyGateDeep / 100,
        dyR4Buy: dyR4Buy / 100,
        dyR4Sell: dyR4Sell / 100,
      },
    });
    onClose();
  };

  const handleResetDefaults = () => {
    setSharedCash(DEFAULT_PORTFOLIO.sharedCash);
    setCashFloor(DEFAULT_PORTFOLIO.cashFloor);
    setSteps([4, 6.5, 9.5, 13]);
    setTpShallow(DEFAULT_STRATEGY_PARAMS.tpShallow * 100);
    setTpDeep(DEFAULT_STRATEGY_PARAMS.tpDeep * 100);
    setBearMult(DEFAULT_STRATEGY_PARAMS.bearMult);
    setDyGateDeep(DEFAULT_STRATEGY_PARAMS.dyGateDeep * 100);
    setDyR4Buy(DEFAULT_STRATEGY_PARAMS.dyR4Buy * 100);
    setDyR4Sell(DEFAULT_STRATEGY_PARAMS.dyR4Sell * 100);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `s5-pro-r4-portfolio-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File | null) => {
    if (!file) return;
    setImportError(null);
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt) as PortfolioConfig;
      if (!Array.isArray(parsed.stocks) || parsed.stocks.length === 0) {
        throw new Error('JSON 中缺少有效的 stocks 持仓列表');
      }
      onSave(parsed);
      onClose();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : '配置文件解析失败');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        id="settings-modal"
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="个人资金与策略规则设置"
      >
        <div className="panel-header">
          <h2 className="panel-title">
            个人资金与策略规则设置
            <span className="cfg-badge personal">个人</span>
            <span className="cfg-badge strategy">策略</span>
          </h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          {/* Zone 1: Personal Account Cash (Blue) */}
          <div id="settings-personal-zone" className="cfg-zone personal">
            <div className="cfg-zone-head">
              <span className="cfg-zone-title">
                <span className="cfg-dot personal" />
                个人资金配置（仅影响你的账户余额与仓位比例）
              </span>
              {onOpenQuickHoldings && (
                <button
                  id="btn-settings-open-qh"
                  type="button"
                  className="btn btn-sm"
                  style={{
                    height: 26,
                    padding: '0 9px',
                    fontSize: 11.5,
                    borderColor: 'var(--cfg-personal-border)',
                    color: 'var(--cfg-personal-color)',
                    background: 'var(--bg-surface)',
                  }}
                  onClick={() => {
                    onClose();
                    onOpenQuickHoldings();
                  }}
                >
                  <Wallet size={12} />
                  同屏对账持仓股数
                </button>
              )}
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="set-shared-cash">共享现金池总计（元）</label>
                <input
                  id="set-shared-cash"
                  type="number"
                  step={1000}
                  className="input"
                  value={sharedCash}
                  onChange={(e) => setSharedCash(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)', paddingBottom: 7 }}>
                  约 {(sharedCash / 10000).toFixed(2)} 万 · 场内现金+货基/国债ETF+活期
                </div>
              </div>
            </div>
          </div>

          {/* Zone 2: Strategy Rules & Thresholds (Amber) */}
          <div id="settings-strategy-zone" className="cfg-zone strategy">
            <div className="cfg-zone-head">
              <span className="cfg-zone-title">
                <span className="cfg-dot strategy" />
                策略规则配置（S5-Pro × R4-Reserve · 平时建议保持默认）
              </span>
            </div>

            <div className="field">
              <label htmlFor="set-cash-floor">现金保护红线（元 · 低于红线禁用「卖三留一」，改为全卖回血）</label>
              <input
                id="set-cash-floor"
                type="number"
                step={10000}
                className="input"
                value={cashFloor}
                onChange={(e) => setCashFloor(Number(e.target.value) || 0)}
              />
            </div>

            <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              S5-Pro 四阶宽漏斗步长（%）
            </div>
            <div className="form-grid settings-grid-4">
              {[0, 1, 2, 3].map((idx) => (
                <div className="field" key={idx}>
                  <label>L{idx + 1} 步长%</label>
                  <input
                    type="number"
                    step={0.5}
                    className="input"
                    value={steps[idx]}
                    onChange={(e) => {
                      const next = [...steps] as [number, number, number, number];
                      next[idx] = Number(e.target.value) || 0;
                      setSteps(next);
                    }}
                  />
                </div>
              ))}
            </div>

            <div className="form-grid settings-grid-3">
              <div className="field">
                <label>浅T止盈 (L1/L2 %)</label>
                <input
                  type="number"
                  step={0.5}
                  className="input"
                  value={tpShallow}
                  onChange={(e) => setTpShallow(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label>深T止盈 (L3/L4 %)</label>
                <input
                  type="number"
                  step={0.5}
                  className="input"
                  value={tpDeep}
                  onChange={(e) => setTpDeep(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label>MA60 熊市熔断倍数</label>
                <input
                  type="number"
                  step={0.1}
                  className="input"
                  value={bearMult}
                  onChange={(e) => setBearMult(Number(e.target.value) || 1)}
                />
              </div>
            </div>

            <div className="form-grid settings-grid-3">
              <div className="field">
                <label>L3/L4 股息率门控%</label>
                <input
                  type="number"
                  step={0.1}
                  className="input"
                  value={dyGateDeep}
                  onChange={(e) => setDyGateDeep(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label>R4 黄金坑加底仓%</label>
                <input
                  type="number"
                  step={0.1}
                  className="input"
                  value={dyR4Buy}
                  onChange={(e) => setDyR4Buy(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label>R4 过热减底仓%</label>
                <input
                  type="number"
                  step={0.1}
                  className="input"
                  value={dyR4Sell}
                  onChange={(e) => setDyR4Sell(Number(e.target.value) || 0)}
                />
              </div>
            </div>
          </div>

          {/* Cross-Device Lightweight Sync (QR Code & Token) */}
          <CrossDeviceSyncSection
            config={config}
            backtestRange={backtestRange}
            onApplySyncedPayload={(payload) => {
              onApplySyncedPayload(payload);
              setSharedCash(payload.config.sharedCash);
              setCashFloor(payload.config.cashFloor);
            }}
          />

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '9px 11px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 220px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                }}
              >
                <Database size={13} />
                本地行情缓存（IndexedDB）
              </div>
              <div
                id="market-cache-status"
                className="mono"
                style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}
              >
                {!cacheStats
                  ? '正在检测本地缓存...'
                  : !cacheStats.supported
                    ? '当前浏览器不支持 IndexedDB，每次打开将全量拉取'
                    : cacheStats.bundleCount > 0 || cacheStats.sectorIntradayCount > 0
                      ? `已缓存 ${cacheStats.bundleCount} 只股票${
                          cacheStats.extendedCount > 0 ? ` + ${cacheStats.extendedCount} 只5年回测库` : ''
                        }${
                          cacheStats.sectorIntradayCount > 0 ? ` + ${cacheStats.sectorIntradayCount} 个板块分时` : ''
                        } · 约 ${Math.max(1, cacheStats.approxKb)} KB${
                          cacheBootSummary ? ` · ${cacheBootSummary}` : ' · 同交易日二次打开秒开'
                        }`
                      : '暂无本地行情缓存（将在首次同步后自动写入）'}
              </div>
            </div>
            <button
              id="btn-clear-market-cache"
              type="button"
              className="btn btn-sm"
              disabled={clearingCache || initializing}
              onClick={() => void handleClearCache()}
            >
              <Trash2 size={12} />
              {clearingCache ? '全量重拉中...' : '清空缓存并重拉'}
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '9px 11px',
              borderRadius: 'var(--radius-sm)',
              background: confirmInit ? 'var(--buy-bg)' : 'var(--bg-subtle)',
              border: `1px solid ${confirmInit ? 'var(--buy-border)' : 'var(--border-hairline)'}`,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 220px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 600,
                  color: confirmInit ? 'var(--buy-color)' : 'var(--text-primary)',
                }}
              >
                <AlertTriangle size={13} />
                初始化应用（清除缓存与初始化数据）
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                {confirmInit
                  ? '将清空全部行情/静态缓存及本地记录，并将持仓、现金池与参数重置为默认初始值，确定继续？'
                  : '清除全部行情/PWA 缓存并重置持仓、成交台账、报警日志与策略参数为初始默认值（建议先导出备份）'}
              </div>
            </div>

            {confirmInit ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  id="btn-init-app-cancel"
                  type="button"
                  className="btn btn-sm"
                  disabled={initializing}
                  onClick={() => setConfirmInit(false)}
                >
                  取消
                </button>
                <button
                  id="btn-init-app-confirm"
                  type="button"
                  className="btn btn-sm btn-danger-solid"
                  disabled={initializing}
                  onClick={() => void handleConfirmInitialize()}
                >
                  <RotateCcw size={12} />
                  {initializing ? '初始化中...' : '确认初始化'}
                </button>
              </div>
            ) : (
              <button
                id="btn-init-app"
                type="button"
                className="btn btn-sm btn-danger"
                disabled={clearingCache || initializing}
                onClick={() => setConfirmInit(true)}
              >
                <RotateCcw size={12} />
                初始化
              </button>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 10,
              borderTop: '1px solid var(--border-hairline)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-sm" onClick={handleExportJson}>
                <Download size={13} />
                导出配置 JSON
              </button>
              <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={13} />
                导入同步
                <input
                  type="file"
                  accept="application/json"
                  style={{ display: 'none' }}
                  onChange={(e) => handleImportFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleResetDefaults}
              title="仅在当前表单回填默认参数，不清除持仓与缓存"
            >
              <RotateCcw size={13} />
              恢复默认参数
            </button>
          </div>
          {importError && <div className="diag-box r4-sell">{importError}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button id="btn-save-settings" type="button" className="btn btn-primary" onClick={handleApply}>
            保存生效
          </button>
        </div>
      </div>
    </div>
  );
}

export default PortfolioSettingsModal;
