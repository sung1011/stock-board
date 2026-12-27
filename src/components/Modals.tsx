import { useEffect, useState } from 'react';
import { Check, Copy, Download, RotateCcw, Search, Upload, X } from 'lucide-react';
import { DEFAULT_PORTFOLIO, DEFAULT_STRATEGY_PARAMS, MAX_HOLDINGS } from '../config/defaults';
import { POPULAR_DIVIDEND_STOCKS, inferMarket, searchAStocks } from '../services/marketData';
import type { PortfolioConfig, SearchCandidate } from '../types/stock';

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
          <h2 className="panel-title">每日 08:40 早盘挂单助手（S5-Pro × R4）</h2>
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
  onSave: (next: PortfolioConfig) => void;
  onClose: () => void;
}

export function PortfolioSettingsModal({ config, onSave, onClose }: PortfolioSettingsModalProps) {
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
            <button type="button" className="btn btn-sm" onClick={handleResetDefaults}>
              <RotateCcw size={13} />
              恢复 S5-Pro×R4 默认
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
