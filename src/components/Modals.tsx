import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { DEFAULT_PORTFOLIO, DEFAULT_STRATEGY_PARAMS, MAX_HOLDINGS, MIN_HOLDINGS } from '../config/defaults';
import { APP_RELEASES, LATEST_RELEASE, isReleaseNew } from '../config/releases';
import {
  getBrowserNotifyStatus,
  playAlertSound,
  requestBrowserNotifyPermission,
  type BrowserNotifyStatus,
} from '../services/alerts';
import { getMarketCacheStats, type MarketCacheStats } from '../services/marketCache';
import { POPULAR_DIVIDEND_STOCKS, inferMarket, searchAStocks } from '../services/marketData';
import type {
  AlertRecord,
  AlertSettings,
  PortfolioConfig,
  SearchCandidate,
  StockAnalysis,
  StockPosition,
} from '../types/stock';

interface AddStockModalProps {
  existingCodes: string[];
  onAdd: (candidate: { code: string; market: 'sh' | 'sz' | 'bj'; name: string }) => Promise<void>;
  onClose: () => void;
}

export function AddStockModal({ existingCodes, onAdd, onClose }: AddStockModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchCandidate[]>(POPULAR_DIVIDEND_STOCKS);
  const [searching, setSearching] = useState(false);
  const [addingCode, setAddingCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const list = await searchAStocks(query);
      if (active) {
        setResults(list);
        setSearching(false);
      }
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleSelect = async (c: { code: string; market: 'sh' | 'sz' | 'bj'; name: string }) => {
    setError(null);
    setAddingCode(c.code);
    try {
      await onAdd(c);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '添加股票失败，请检查代码');
    } finally {
      setAddingCode(null);
    }
  };

  const directSixDigits = /^\d{6}$/.test(query.trim()) ? query.trim() : null;
  const isFull = existingCodes.length >= MAX_HOLDINGS;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="添加持仓股票">
        <div className="panel-header">
          <h2 className="panel-title">
            添加持仓股票（{existingCodes.length}/{MAX_HOLDINGS}）
          </h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              id="inp-stock-search"
              type="text"
              className="input input-sans"
              style={{ paddingLeft: 32, height: 38 }}
              placeholder="输入 6 位 A 股代码或简称（如 600900 / 长江电力 / 中国神华）"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {error && <div className="diag-box r4-sell">{error}</div>}

          {directSixDigits && !results.some((r) => r.code === directSixDigits) && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isFull || existingCodes.includes(directSixDigits) || addingCode !== null}
              onClick={() =>
                handleSelect({
                  code: directSixDigits,
                  market: inferMarket(directSixDigits),
                  name: directSixDigits,
                })
              }
            >
              直接添加代码 {inferMarket(directSixDigits).toUpperCase()} {directSixDigits}
            </button>
          )}

          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {query.trim() ? (searching ? '正在搜索 A 股...' : `搜索结果 (${results.length})`) : '常见高股息 / 蓝筹 A 股快选'}
          </div>

          <div className="search-results">
            {results.map((item) => {
              const exists = existingCodes.includes(item.code);
              return (
                <button
                  key={`${item.market}${item.code}`}
                  type="button"
                  className="search-item"
                  disabled={exists || isFull || addingCode !== null}
                  onClick={() => handleSelect(item)}
                >
                  <div>
                    <span style={{ fontWeight: 600 }}>{item.name}</span>
                    <span className="mono" style={{ marginLeft: 8, color: 'var(--text-muted)', fontSize: 12 }}>
                      {item.market.toUpperCase()} {item.code}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{item.category}</span>
                    {exists ? (
                      <span className="badge badge-neutral">已持仓</span>
                    ) : addingCode === item.code ? (
                      <span className="badge badge-buy-soft">拉取中...</span>
                    ) : (
                      <span className="badge badge-buy-soft">+ 添加</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface RemoveStockModalProps {
  positions: StockPosition[];
  analyses: Record<string, StockAnalysis>;
  onRemove: (code: string) => void;
  onClose: () => void;
}

export function RemoveStockModal({ positions, analyses, onRemove, onClose }: RemoveStockModalProps) {
  const canRemove = positions.length > MIN_HOLDINGS;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="移出持仓股票"
      >
        <div className="panel-header">
          <h2 className="panel-title">
            减股 / 移出持仓（当前 {positions.length}/{MAX_HOLDINGS}）
          </h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {canRemove
              ? '点击下方「移除」可将该股从监控列表中移出（至少保留 1 只持仓股）。'
              : '当前仅剩 1 只持仓股，无法继续移出；如需替换，请先通过「加股」添加新股票。'}
          </div>

          <div className="search-results">
            {positions.map((pos) => {
              const analysis = analyses[pos.code];
              const q = analysis?.quote;
              const name = analysis?.position.name ?? pos.name;
              const chgClass = !q ? 'flat' : q.changePct > 0 ? 'up' : q.changePct < 0 ? 'down' : 'flat';

              return (
                <div key={pos.code} className="remove-stock-item">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: 13.5 }}>{name}</span>
                      <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
                        {pos.market.toUpperCase()} {pos.code}
                      </span>
                      {q && (
                        <span className={`mono ${chgClass}`} style={{ fontSize: 12, fontWeight: 600 }}>
                          {q.price.toFixed(2)} ({q.changePct >= 0 ? '+' : ''}
                          {q.changePct.toFixed(2)}%)
                        </span>
                      )}
                    </div>
                    <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      底仓 {pos.baseShares} 股 · 机动 T 仓 {pos.tShares} 股 · 单格 {pos.unitShares} 股
                    </div>
                  </div>

                  <button
                    id={`btn-modal-remove-${pos.code}`}
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={!canRemove}
                    onClick={() => onRemove(pos.code)}
                    title={canRemove ? `移出 ${name}` : '至少保留 1 只持仓股'}
                  >
                    <Trash2 size={12} />
                    移除
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface MorningReportModalProps {
  reportText: string;
  onClose: () => void;
}

export function MorningReportModal({ reportText, onClose }: MorningReportModalProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="08:40 早盘一键挂单报告">
        <div className="panel-header">
          <h2 className="panel-title">每日 08:40 早盘挂单助手（S5-Pro × R4-Reserve）</h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <pre className="report-pre">{reportText || '暂无行情数据，请先等待持仓加载完成。'}</pre>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
          <button id="btn-copy-report" type="button" className="btn btn-primary" onClick={handleCopy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? '已复制到剪贴板' : '复制全文报告'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface PortfolioSettingsModalProps {
  config: PortfolioConfig;
  cacheBootSummary: string | null;
  onSave: (next: PortfolioConfig) => void;
  onClearMarketCache: () => Promise<void>;
  onInitializeApp: () => Promise<void>;
  onClose: () => void;
}

export function PortfolioSettingsModal({
  config,
  cacheBootSummary,
  onSave,
  onClearMarketCache,
  onInitializeApp,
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
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="现金池与策略参数设置">
        <div className="panel-header">
          <h2 className="panel-title">共享现金池 · S5-Pro × R4 参数设置</h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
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
            <div className="field">
              <label htmlFor="set-cash-floor">现金保护红线（元 · 低于禁留一）</label>
              <input
                id="set-cash-floor"
                type="number"
                step={10000}
                className="input"
                value={cashFloor}
                onChange={(e) => setCashFloor(Number(e.target.value) || 0)}
              />
            </div>
          </div>

          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
            S5-Pro 四阶宽漏斗步长（%）
          </div>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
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

          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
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

          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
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
                  : '清除全部行情/PWA 缓存并重置持仓、报警日志与策略参数为初始默认值（建议先导出配置备份）'}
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

export function StrategySpecModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="S5-Pro × R4 策略说明书"
      >
        <div className="panel-header">
          <h2 className="panel-title">S5-Pro × R4-Reserve 策略完整说明书与执行铁律</h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>
        <div className="modal-body" style={{ fontSize: 12.5, lineHeight: 1.65 }}>
          <div className="diag-box r4-buy">
            <strong>核心思想：</strong>宏观用「干净年度股息率」管底仓（牛市山顶敢减、深熊谷底先留救命子弹再加），微观用「S5-Pro 宽漏斗」做波段（平时高抛低吸，大跌绝不抢占 L4 救命钱）。
          </div>

          <div>
            <strong>一、R4-Reserve 股息率大周期底仓切换（含预留救命子弹）</strong>
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              <li><strong>干净年度股息率口径</strong>：平安与招行（2026年起改为一年两次）按最新完整年度 <strong>2 次真实派息</strong>求和，杜绝简单 365 日滚动因除息日微移或年报+中报重叠导致的股息率虚高。</li>
              <li><strong>过热泡沫区（DY &lt; 3.2%）</strong>：单股目标底仓降至 <strong>15%</strong>，锁住牛市利润。</li>
              <li><strong>合理震荡区（3.2% ~ 5.0%）</strong>：底仓维持不动吃息，正常跑 S5-Pro 做 T。</li>
              <li><strong>深熊黄金坑（DY ≥ 5.0%）</strong>：目标底仓推高至 <strong>40%</strong>，但必须先从共享现金池扣除<strong>所有在途马丁（tier 1~3）剩余档位救命子弹</strong>，仅动用富余现金加底仓，绝不抢占 L4 救命钱。</li>
              <li><strong>防折腾缓冲</strong>：仅当实际底仓市值偏离目标 <strong>±15% 以上</strong> 且安全可用调仓金额 <strong>≥ 1 万元</strong> 时执行。</li>
            </ul>
          </div>

          <div>
            <strong>二、S5-Pro 四阶宽漏斗马丁（1-1-2-3 配比）</strong>
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              <li>
                <strong>宽漏斗步长</strong>：L1 <span className="mono">-4.0%</span> (1格·场内现金) → L2{' '}
                <span className="mono">-6.5%</span> (1格·第1/2梯队) → L3 <span className="mono">-9.5%</span>{' '}
                (2格·货基/国债ETF) → L4 <span className="mono">-13.0%</span> (3格·场外活期)，常态累计{' '}
                <span className="mono">-29.4%</span>，熊市熔断 ×1.5 累计 <span className="mono">-41.5%</span>。
              </li>
              <li><strong>估值门控</strong>：干净年度股息率 <strong>&lt; 4.0%</strong> 仅限 L1~L2 轻仓波段，严禁启动 L3/L4 倍投。</li>
              <li><strong>熊市熔断</strong>：昨日收盘跌破 MA60 且 MA60 向下倾斜，未成交后续步长一次性 <strong>×1.5</strong>。</li>
              <li>
                <strong>分级止盈与 20 万红线</strong>：L1/L2 均价 <span className="mono">+4.0%</span> 100% 全卖复位；L3/L4 均价{' '}
                <span className="mono">+5.0%</span> 执行卖三留一（若共享现金池 &lt; 20 万则强制 100% 全卖回血）。
              </li>
            </ul>
          </div>

          <div>
            <strong>三、四大执行铁律 & 风险边界</strong>
            <ol style={{ margin: '6px 0 0 18px', padding: 0 }}>
              <li>每日 09:15–09:25 挂当日有效普通限价单，单股每日最多成交 1 档。</li>
              <li>早盘严禁预挂止损单，所有均线防守线统一在 <strong>14:55 尾盘确认</strong>，盘中刺破无视。</li>
              <li>单向棘轮焊死（跟涨不跟跌）：空仓创新高上移 L1，回落时 L1~L4 原地焊死绝不下调。</li>
              <li>除息纪律：股权登记日前 2~3 个交易日停买新 L1 避红利税；除息日挂单等额减去每股派息（平安除息后贴权概率较高，可多等 5~10 日；招行除息日正常恢复）。</li>
              <li>防价值陷阱：若公司大幅砍分红，请在右侧持仓栏填入「预期年派息」立即按新分红重算股息率。跨资产降波可在第 2 梯队配十年国债 ETF（511260）或黄金 ETF（518880）。</li>
            </ol>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
}

interface InstallPwaModalProps {
  canNativeInstall: boolean;
  onTriggerNativeInstall: () => void;
  onClose: () => void;
}

export function InstallPwaModal({
  canNativeInstall,
  onTriggerNativeInstall,
  onClose,
}: InstallPwaModalProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="安装到手机桌面（PWA）"
      >
        <div className="panel-header">
          <h2 className="panel-title">安装到手机桌面（PWA 应用）</h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>
        <div className="modal-body" style={{ fontSize: 13, lineHeight: 1.65 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <img
              src="./apple-touch-icon.png"
              alt="S5-Pro 看盘应用图标"
              style={{ width: 56, height: 56, borderRadius: 13, flexShrink: 0, boxShadow: 'var(--shadow-md)' }}
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>S5-Pro × R4 策略看盘</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                添加到桌面后将以独立全屏 App 运行，支持离线快速打开与本地保存持仓。
              </div>
            </div>
          </div>

          {canNativeInstall && (
            <button
              id="btn-native-pwa-install"
              type="button"
              className="btn btn-primary"
              style={{ height: 40, fontSize: 13.5 }}
              onClick={onTriggerNativeInstall}
            >
              一键安装到桌面
            </button>
          )}

          <div className="diag-box">
            <strong>iPhone / iPad（Safari 浏览器）：</strong>
            <ol style={{ margin: '5px 0 0 18px', padding: 0 }}>
              <li>点击底部工具栏的 <strong>「分享」</strong> 图标（方框向上箭头）。</li>
              <li>向下滑动并点击 <strong>「添加到主屏幕」</strong> → 右上角点击 <strong>「添加」</strong>。</li>
            </ol>
          </div>

          <div className="diag-box">
            <strong>Android（Chrome / Edge 浏览器）：</strong>
            <ol style={{ margin: '5px 0 0 18px', padding: 0 }}>
              <li>点击右上角菜单 <strong>「⋮」</strong>。</li>
              <li>选择 <strong>「安装应用」</strong> 或 <strong>「添加到主屏幕」</strong> 即可。</li>
            </ol>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

interface AlertCenterModalProps {
  settings: AlertSettings;
  records: AlertRecord[];
  seenReleaseBeforeOpen: string | null;
  onUpdateSettings: (next: AlertSettings) => void;
  onClearRecords: () => void;
  onJumpToIntraday: (code: string) => void;
  onClose: () => void;
}

export function AlertCenterModal({
  settings,
  records,
  seenReleaseBeforeOpen,
  onUpdateSettings,
  onClearRecords,
  onJumpToIntraday,
  onClose,
}: AlertCenterModalProps) {
  const [notifyPerm, setNotifyPerm] = useState<BrowserNotifyStatus>(() => getBrowserNotifyStatus());
  const [showReleaseHistory, setShowReleaseHistory] = useState(false);

  const latestIsNew = isReleaseNew(LATEST_RELEASE.version, seenReleaseBeforeOpen);
  const olderReleases = APP_RELEASES.slice(1);

  const handleToggleBrowserNotify = async (checked: boolean) => {
    if (!checked) {
      onUpdateSettings({ ...settings, browserNotifyEnabled: false });
      return;
    }
    const perm = await requestBrowserNotifyPermission();
    setNotifyPerm(perm);
    onUpdateSettings({
      ...settings,
      browserNotifyEnabled: perm === 'granted',
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 560 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="通知中心与穿线报警"
      >
        <div className="panel-header">
          <h2 className="panel-title">
            <BellRing size={15} />
            通知中心
            <span className="badge badge-neutral mono">{LATEST_RELEASE.version}</span>
          </h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          {/* App Release One-Sentence Summary Card */}
          <div id="release-update-card" className={`release-update-card ${latestIsNew ? 'is-new' : ''}`}>
            <div className="release-update-top">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Sparkles size={13} style={{ color: latestIsNew ? 'var(--buy-color)' : 'var(--text-muted)' }} />
                <strong style={{ fontSize: 12.5 }}>最新版本更新</strong>
                <span className="badge badge-neutral mono">{LATEST_RELEASE.version}</span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {LATEST_RELEASE.date}
                </span>
                {latestIsNew && (
                  <span id="badge-release-new" className="badge badge-buy-solid">
                    NEW
                  </span>
                )}
              </div>

              {olderReleases.length > 0 && (
                <button
                  id="btn-toggle-release-history"
                  type="button"
                  className="sector-mini-action"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
                  onClick={() => setShowReleaseHistory((v) => !v)}
                >
                  {showReleaseHistory ? (
                    <>
                      收起历史 <ChevronUp size={11} />
                    </>
                  ) : (
                    <>
                      历史更新 ({olderReleases.length}) <ChevronDown size={11} />
                    </>
                  )}
                </button>
              )}
            </div>

            <div id="release-latest-summary" className="release-update-summary">
              {LATEST_RELEASE.summary}
            </div>

            {showReleaseHistory && (
              <div className="release-history-list">
                {olderReleases.map((rel) => (
                  <div key={rel.version} className="release-history-item">
                    <span className="mono" style={{ fontWeight: 600, color: 'var(--text-muted)', flexShrink: 0 }}>
                      {rel.version}
                    </span>
                    <span>{rel.summary}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="diag-box" style={{ fontSize: 12 }}>
            全持仓（2~8 只）统一监控：只要任意持仓现价<strong>下穿买点 B-L1~L4</strong>或<strong>上穿止盈 S</strong>即刻触发提醒（同股同档位当日去重；盘中不对 MA60 假破位报警）。电脑或手机保持页面打开即可自动生效。
          </div>

          <div className="alert-switches">
            <label className="alert-switch-row">
              <span>
                <strong>启用盘中 B/S 穿线监控</strong>
                <small>交易时段每 15~30 秒全持仓巡检</small>
              </span>
              <input
                id="chk-alert-enabled"
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => onUpdateSettings({ ...settings, enabled: e.target.checked })}
              />
            </label>

            <label className="alert-switch-row">
              <span>
                <strong>提示音提醒（Web Audio 离线合成）</strong>
                <small>买点双音 / 止盈三音，点右侧测试可解锁手机音频</small>
              </span>
              <input
                id="chk-alert-sound"
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => onUpdateSettings({ ...settings, soundEnabled: e.target.checked })}
              />
            </label>

            <label className="alert-switch-row">
              <span>
                <strong>浏览器系统桌面通知</strong>
                <small>
                  {notifyPerm === 'granted'
                    ? '已授权 · 浏览器最小化后台标签页也可弹窗'
                    : notifyPerm === 'denied'
                      ? '已被浏览器禁用 · 请在地址栏站点设置中开启通知'
                      : notifyPerm === 'unsupported'
                        ? '当前浏览器不支持系统通知（仍支持页面横幅与声音）'
                        : '勾选后将请求浏览器系统通知权限'}
                </small>
              </span>
              <input
                id="chk-alert-notify"
                type="checkbox"
                disabled={notifyPerm === 'unsupported' || notifyPerm === 'denied'}
                checked={settings.browserNotifyEnabled && notifyPerm === 'granted'}
                onChange={(e) => void handleToggleBrowserNotify(e.target.checked)}
              />
            </label>

            <label className="alert-switch-row">
              <span>
                <strong>14:55 尾盘确认提醒</strong>
                <small>遵守铁律 2：仅在 14:55 提醒核对 MA60 熔断与 MA120 状态</small>
              </span>
              <input
                id="chk-alert-tail"
                type="checkbox"
                checked={settings.tailConfirmReminder}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, tailConfirmReminder: e.target.checked })
                }
              />
            </label>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              id="btn-test-buy-sound"
              type="button"
              className="btn btn-sm btn-buy"
              onClick={() => playAlertSound('BUY_CROSS')}
            >
              <Volume2 size={13} />
              测试买点提示音
            </button>
            <button
              id="btn-test-sell-sound"
              type="button"
              className="btn btn-sm btn-sell"
              onClick={() => playAlertSound('SELL_CROSS')}
            >
              <Volume2 size={13} />
              测试止盈提示音
            </button>
            {records.length > 0 && (
              <button
                id="btn-clear-alerts"
                type="button"
                className="btn btn-sm"
                style={{ marginLeft: 'auto' }}
                onClick={onClearRecords}
              >
                <Trash2 size={13} />
                清空并重置今日去重
              </button>
            )}
          </div>

          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
              已触发报警记录（{records.length}）
            </div>
            {records.length === 0 ? (
              <div className="diag-box" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 18 }}>
                <Bell size={18} style={{ opacity: 0.45, marginBottom: 4 }} />
                <div>暂无穿线报警记录，持仓触及或穿过 B/S 挂单线后会自动记录于此。</div>
              </div>
            ) : (
              <div className="alert-log-list">
                {records.map((rec) => (
                  <div key={rec.id} className="alert-log-item">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      <span
                        className={`badge ${
                          rec.kind === 'BUY_CROSS'
                            ? 'badge-buy-solid'
                            : rec.kind === 'SELL_CROSS'
                              ? 'badge-sell-solid'
                              : 'badge-r4-sell'
                        } mono`}
                      >
                        {rec.label}
                      </span>
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {rec.date} {rec.timestamp}
                      </span>
                      {rec.code !== 'MARKET' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ marginLeft: 'auto', height: 24, padding: '0 8px', fontSize: 11 }}
                          onClick={() => {
                            onJumpToIntraday(rec.code);
                            onClose();
                          }}
                        >
                          看分时
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-primary)', marginTop: 4 }}>
                      {rec.message}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
