import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import {
  ALL_SECTOR_DEFINITIONS,
  MAX_OVERLAY_SECTORS,
  SECTOR_BENCHMARKS,
  SECTOR_LINE_PALETTE,
  SHENWAN_SECTORS,
  THEME_SECTORS,
} from '../config/sectors';
import {
  buildHoldingMatchesBySector,
  computeDivergingBarPct,
  fetchAllSectorQuotes,
  fetchSectorIntradayBatch,
  loadPersistedSectorQuotes,
  sortSectors,
} from '../services/sectorData';
import type {
  SectorBenchmarkId,
  SectorCategory,
  SectorIntradaySeries,
  SectorQuote,
  SectorSortKey,
} from '../types/sector';
import type { StockPosition } from '../types/stock';
import { SectorComparisonChart } from './SectorComparisonChart';
import { SectorSparklineGrid } from './SectorSparklineGrid';

interface SectorBoardProps {
  holdings: StockPosition[];
  theme: 'light' | 'dark';
  autoPoll: boolean;
  isTrading: boolean;
  refreshSignal: number;
  onJumpHolding: (code: string) => void;
}

function fmtSignedPct(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtAmountYiShort(yi: number): string {
  if (!Number.isFinite(yi) || yi <= 0) return '--';
  if (yi >= 100) return `${Math.round(yi)}亿`;
  return `${yi.toFixed(1)}亿`;
}

export function SectorBoard({
  holdings,
  theme,
  autoPoll,
  isTrading,
  refreshSignal,
  onJumpHolding,
}: SectorBoardProps) {
  const [category, setCategory] = useState<SectorCategory>('shenwan');
  const [sortKey, setSortKey] = useState<SectorSortKey>('changePct');
  const [mode, setMode] = useState<'intraday' | 'intraday5d'>('intraday');
  const [benchmarkId, setBenchmarkId] = useState<SectorBenchmarkId>('sh000001');
  const [sparkExpanded, setSparkExpanded] = useState(false);
  const [onlyHoldings, setOnlyHoldings] = useState(false);

  const [quotes, setQuotes] = useState<Record<string, SectorQuote>>({});
  const [intradayMap, setIntradayMap] = useState<Record<string, SectorIntradaySeries>>({});
  const [loadingQuotes, setLoadingQuotes] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [intradayCacheHint, setIntradayCacheHint] = useState<{ label: string; isHit: boolean } | null>(null);
  const [manualRefreshCount, setManualRefreshCount] = useState(0);

  // Manual user overlay selections per category; null means auto-pick Top 3
  const [manualSelection, setManualSelection] = useState<Record<SectorCategory, string[] | null>>({
    shenwan: null,
    theme: null,
  });
  const [primarySymbol, setPrimarySymbol] = useState<string | null>(null);

  const quotesRef = useRef(quotes);
  useEffect(() => {
    quotesRef.current = quotes;
  }, [quotes]);

  const holdingMatches = useMemo(
    () => buildHoldingMatchesBySector(ALL_SECTOR_DEFINITIONS, holdings),
    [holdings],
  );

  // Quotes filtered to active category + optional holdings-only filter
  const categoryDefs = category === 'shenwan' ? SHENWAN_SECTORS : THEME_SECTORS;

  const categoryQuotes = useMemo(() => {
    const raw: SectorQuote[] = [];
    for (const def of categoryDefs) {
      const q = quotes[def.symbol];
      if (q) raw.push(q);
    }
    return raw;
  }, [categoryDefs, quotes]);

  const sortedSectors = useMemo(() => {
    const filtered = onlyHoldings
      ? categoryQuotes.filter((q) => (holdingMatches[q.symbol]?.length ?? 0) > 0)
      : categoryQuotes;
    return sortSectors(filtered, sortKey, intradayMap);
  }, [categoryQuotes, onlyHoldings, holdingMatches, sortKey, intradayMap]);

  // Effective overlay symbols: either user's manual selection or Top 3 of current sort
  const selectedSymbols = useMemo(() => {
    const manual = manualSelection[category];
    if (manual && manual.length > 0) {
      return manual;
    }
    return sortedSectors.slice(0, 3).map((s) => s.symbol);
  }, [manualSelection, category, sortedSectors]);

  // Market breadth across all 31 Shenwan industries
  const shenwanBreadth = useMemo(() => {
    let up = 0;
    let flat = 0;
    let down = 0;
    for (const def of SHENWAN_SECTORS) {
      const q = quotes[def.symbol];
      if (!q) continue;
      if (q.changePct > 0) up += 1;
      else if (q.changePct < 0) down += 1;
      else flat += 1;
    }
    return { up, flat, down, total: up + flat + down };
  }, [quotes]);

  // Max absolute changePct in current list for proportional diverging bars
  const maxAbsPct = useMemo(() => {
    let maxAbs = 0.5;
    for (const s of sortedSectors) {
      const val =
        sortKey === 'change5d'
          ? s.change5d ?? intradayMap[s.symbol]?.derivedChange5d ?? s.changePct
          : s.changePct;
      if (Math.abs(val) > maxAbs) maxAbs = Math.abs(val);
    }
    return maxAbs;
  }, [sortedSectors, sortKey, intradayMap]);

  const applyFetchedQuotes = useCallback((fetched: Record<string, SectorQuote>, bumpManual: boolean) => {
    setQuotes(fetched);
    setError(null);
    setLastUpdated(
      new Date().toLocaleTimeString('zh-CN', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    );
    if (bumpManual) setManualRefreshCount((c) => c + 1);
    setLoadingQuotes(false);
    setRefreshing(false);
  }, []);

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const { quotes: fetched } = await fetchAllSectorQuotes();
      applyFetchedQuotes(fetched, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '板块行情拉取失败');
      setLoadingQuotes(false);
      setRefreshing(false);
    }
  }, [applyFetchedQuotes]);

  // SWR mount: hydrate persisted sector quotes instantly from IndexedDB while refreshing live quotes
  const prevRefreshSig = useRef(refreshSignal);
  const liveQuotesArrivedRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    const isManualSignal = refreshSignal !== prevRefreshSig.current;
    prevRefreshSig.current = refreshSignal;

    if (!isManualSignal && Object.keys(quotesRef.current).length === 0) {
      loadPersistedSectorQuotes()
        .then((cached) => {
          if (cancelled || liveQuotesArrivedRef.current || !cached) return;
          setQuotes(cached);
          setLoadingQuotes(false);
          setLastUpdated((prev) => prev || '本地缓存');
        })
        .catch(() => {});
    }

    fetchAllSectorQuotes()
      .then(({ quotes: fetched }) => {
        if (cancelled) return;
        liveQuotesArrivedRef.current = true;
        applyFetchedQuotes(fetched, isManualSignal);
      })
      .catch((err) => {
        if (cancelled) return;
        if (Object.keys(quotesRef.current).length > 0) {
          setLastUpdated((prev) => (prev && prev !== '本地缓存' ? prev : '离线缓存'));
          setLoadingQuotes(false);
          setRefreshing(false);
        } else {
          setError(err instanceof Error ? err.message : '板块行情拉取失败');
          setLoadingQuotes(false);
          setRefreshing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [refreshSignal, applyFetchedQuotes]);

  // Auto-poll every 30s during trading sessions
  useEffect(() => {
    if (!autoPoll || !isTrading) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      fetchAllSectorQuotes()
        .then(({ quotes: fetched }) => {
          if (!cancelled) applyFetchedQuotes(fetched, false);
        })
        .catch(() => {
          // Keep previous quotes on transient poll hiccup
        });
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [autoPoll, isTrading, applyFetchedQuotes]);

  // Fetch intraday series for currently visible top cards + overlaid sectors + benchmark
  const requiredIntradaySymbols = useMemo(() => {
    const syms: string[] = [...selectedSymbols];
    if (benchmarkId !== 'none') syms.push(benchmarkId);
    const sparkCount = sparkExpanded ? 12 : 6;
    for (const s of sortedSectors.slice(0, sparkCount)) {
      syms.push(s.symbol);
    }
    return Array.from(new Set(syms));
  }, [selectedSymbols, benchmarkId, sortedSectors, sparkExpanded]);

  const requiredKey = requiredIntradaySymbols.join(',');
  const prevManualCountRef = useRef(0);

  useEffect(() => {
    if (!requiredKey) return;
    let cancelled = false;
    const force = manualRefreshCount !== prevManualCountRef.current;
    prevManualCountRef.current = manualRefreshCount;
    const syms = requiredKey.split(',');

    fetchSectorIntradayBatch(syms, quotesRef.current, {
      isTrading,
      forceRefresh: force,
      concurrency: 6,
      onInstantCached: (cached) => {
        if (!cancelled) {
          setIntradayMap((prev) => ({ ...prev, ...cached }));
        }
      },
    }).then(({ series, cacheHits, networkFetches }) => {
      if (cancelled) return;
      if (Object.keys(series).length > 0) {
        setIntradayMap((prev) => ({ ...prev, ...series }));
      }
      if (cacheHits > 0 && networkFetches === 0) {
        setIntradayCacheHint({ label: `分时缓存命中 ${cacheHits}（0次拉取）`, isHit: true });
      } else if (networkFetches > 0 && cacheHits > 0) {
        setIntradayCacheHint({ label: `缓存 ${cacheHits} · 更新 ${networkFetches}`, isHit: true });
      } else if (networkFetches > 0) {
        setIntradayCacheHint({ label: `已缓存 ${networkFetches} 个分时`, isHit: false });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [requiredKey, lastUpdated, manualRefreshCount, isTrading]);

  const handleToggleOverlay = useCallback(
    (symbol: string) => {
      setManualSelection((prev) => {
        const current = prev[category] ?? selectedSymbols;
        if (current.includes(symbol)) {
          if (current.length <= 1) return prev; // keep at least 1 line plotted
          return { ...prev, [category]: current.filter((s) => s !== symbol) };
        }
        const next =
          current.length >= MAX_OVERLAY_SECTORS
            ? [...current.slice(0, MAX_OVERLAY_SECTORS - 1), symbol]
            : [...current, symbol];
        return { ...prev, [category]: next };
      });
      setPrimarySymbol(symbol);
    },
    [category, selectedSymbols],
  );

  const handleFocusCard = useCallback(
    (symbol: string) => {
      setManualSelection((prev) => {
        const current = prev[category] ?? selectedSymbols;
        if (current.includes(symbol)) return prev;
        const next =
          current.length >= MAX_OVERLAY_SECTORS
            ? [symbol, ...current.slice(0, MAX_OVERLAY_SECTORS - 1)]
            : [...current, symbol];
        return { ...prev, [category]: next };
      });
      setPrimarySymbol(symbol);
    },
    [category, selectedSymbols],
  );

  const handleRemoveOverlay = useCallback(
    (symbol: string) => {
      setManualSelection((prev) => {
        const current = prev[category] ?? selectedSymbols;
        if (current.length <= 1) return prev;
        return { ...prev, [category]: current.filter((s) => s !== symbol) };
      });
    },
    [category, selectedSymbols],
  );

  const handleSelectTop3 = useCallback(() => {
    setManualSelection((prev) => ({ ...prev, [category]: null }));
    setPrimarySymbol(sortedSectors[0]?.symbol ?? null);
  }, [category, sortedSectors]);

  const handleSelectHoldingSectors = useCallback(() => {
    const matchedSyms = sortedSectors
      .filter((s) => (holdingMatches[s.symbol]?.length ?? 0) > 0)
      .slice(0, MAX_OVERLAY_SECTORS)
      .map((s) => s.symbol);
    if (matchedSyms.length > 0) {
      setManualSelection((prev) => ({ ...prev, [category]: matchedSyms }));
      setPrimarySymbol(matchedSyms[0]);
    }
  }, [category, sortedSectors, holdingMatches]);

  const hasHoldingSectorsInTab = useMemo(
    () => categoryQuotes.some((q) => (holdingMatches[q.symbol]?.length ?? 0) > 0),
    [categoryQuotes, holdingMatches],
  );

  const loadingIntraday =
    selectedSymbols.length > 0 && selectedSymbols.every((sym) => !intradayMap[sym]);

  return (
    <main className="workspace sector-workspace">
      {/* Top Market Indices & Shenwan Breadth Summary Strip */}
      <div className="sector-summary-bar">
        <div className="sector-benchmark-pills">
          {SECTOR_BENCHMARKS.map((bm) => {
            const q = quotes[bm.id];
            const isSelected = benchmarkId === bm.id;
            return (
              <button
                key={bm.id}
                type="button"
                className={`sector-bm-card ${isSelected ? 'active' : ''}`}
                onClick={() => setBenchmarkId(isSelected ? 'none' : bm.id)}
                title={isSelected ? '正在叠加到分时主图，点击隐藏' : `点击将${bm.name}叠加到分时对比主图`}
              >
                <span className="sector-bm-name">{bm.name}</span>
                <span className="sector-bm-px mono">
                  {q ? q.price.toFixed(2) : '--'}
                </span>
                <span
                  className={`sector-bm-pct mono ${
                    q ? (q.changePct > 0 ? 'up' : q.changePct < 0 ? 'down' : 'flat') : ''
                  }`}
                >
                  {q ? fmtSignedPct(q.changePct) : '--'}
                </span>
              </button>
            );
          })}
        </div>

        <div className="sector-breadth-group">
          <div className="sector-breadth-pill" title="申万 31 个一级行业今日涨跌分布">
            <span className="sector-breadth-label">上涨行业</span>
            <span className="mono sector-breadth-val">
              <strong className="up">{shenwanBreadth.up}</strong> / {shenwanBreadth.total || 31}
            </span>
            <div className="sector-breadth-bar" aria-hidden="true">
              <span
                className="breadth-up"
                style={{
                  width: `${shenwanBreadth.total ? (shenwanBreadth.up / shenwanBreadth.total) * 100 : 0}%`,
                }}
              />
              <span
                className="breadth-down"
                style={{
                  width: `${shenwanBreadth.total ? (shenwanBreadth.down / shenwanBreadth.total) * 100 : 0}%`,
                }}
              />
            </div>
          </div>

          {intradayCacheHint && (
            <span
              id="sector-cache-badge"
              className={`badge mono ${intradayCacheHint.isHit ? 'badge-r4-buy' : 'badge-neutral'}`}
              title="板块分时 IndexedDB 本地缓存状态（休市/周末命中缓存零重拉，盘中 25s 刷新）"
            >
              {intradayCacheHint.label}
            </span>
          )}

          <button
            id="btn-sector-refresh"
            type="button"
            className="btn btn-sm"
            onClick={() => void handleManualRefresh()}
            title="刷新全部板块实时涨跌幅与分时线"
          >
            <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
            {lastUpdated ? `更新 ${lastUpdated}` : '刷新'}
          </button>
        </div>
      </div>

      {error && Object.keys(quotes).length === 0 ? (
        <div className="panel empty-state">
          <div style={{ fontWeight: 600, color: 'var(--up-color)' }}>{error}</div>
          <button type="button" className="btn btn-primary" onClick={() => void handleManualRefresh()}>
            重试拉取板块数据
          </button>
        </div>
      ) : (
        <div className="sector-main-grid">
          {/* Left Panel: Diverging Bar Sector Ranking List */}
          <aside className="panel sector-rank-panel" aria-label="今日板块涨幅榜">
            <div className="panel-header">
              <h2 className="panel-title">今日板块涨幅榜</h2>
              <span className="badge badge-neutral">已选 {selectedSymbols.length}/{MAX_OVERLAY_SECTORS}</span>
            </div>

            <div className="sector-rank-controls">
              <div className="segmented" role="tablist" aria-label="板块分类" style={{ width: '100%' }}>
                <button
                  id="tab-sector-shenwan"
                  type="button"
                  className={`seg-btn ${category === 'shenwan' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => {
                    setCategory('shenwan');
                    setOnlyHoldings(false);
                    if (sortKey === 'amountYi') setSortKey('changePct');
                  }}
                >
                  申万行业 ({SHENWAN_SECTORS.length})
                </button>
                <button
                  id="tab-sector-theme"
                  type="button"
                  className={`seg-btn ${category === 'theme' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => {
                    setCategory('theme');
                    setOnlyHoldings(false);
                    if (sortKey === 'speed') setSortKey('changePct');
                  }}
                >
                  热门主题 / 红利 ({THEME_SECTORS.length})
                </button>
              </div>

              <div className="sector-sort-row">
                <div className="sector-sort-btns">
                  <button
                    id="sort-sector-gain"
                    type="button"
                    className={`sector-sort-btn ${sortKey === 'changePct' ? 'active' : ''}`}
                    onClick={() => setSortKey('changePct')}
                  >
                    涨幅 ▼
                  </button>
                  <button
                    id="sort-sector-loss"
                    type="button"
                    className={`sector-sort-btn ${sortKey === 'changePctAsc' ? 'active' : ''}`}
                    onClick={() => setSortKey('changePctAsc')}
                  >
                    跌幅 ▲
                  </button>
                  {category === 'shenwan' ? (
                    <>
                      <button
                        id="sort-sector-5d"
                        type="button"
                        className={`sector-sort-btn ${sortKey === 'change5d' ? 'active' : ''}`}
                        onClick={() => setSortKey('change5d')}
                      >
                        5日
                      </button>
                      <button
                        id="sort-sector-speed"
                        type="button"
                        className={`sector-sort-btn ${sortKey === 'speed' ? 'active' : ''}`}
                        onClick={() => setSortKey('speed')}
                      >
                        涨速
                      </button>
                    </>
                  ) : (
                    <button
                      id="sort-sector-amt"
                      type="button"
                      className={`sector-sort-btn ${sortKey === 'amountYi' ? 'active' : ''}`}
                      onClick={() => setSortKey('amountYi')}
                    >
                      成交额
                    </button>
                  )}
                </div>

                <div className="sector-quick-actions">
                  <button
                    type="button"
                    className="sector-mini-action"
                    onClick={handleSelectTop3}
                    title="自动选中当前排序前 3 名叠加对比"
                  >
                    Top3
                  </button>
                  {hasHoldingSectorsInTab && (
                    <button
                      type="button"
                      className={`sector-mini-action ${onlyHoldings ? 'active' : ''}`}
                      onClick={() => {
                        if (!onlyHoldings) handleSelectHoldingSectors();
                        setOnlyHoldings((v) => !v);
                      }}
                      title="筛选并叠加当前持仓股所属板块"
                    >
                      持仓
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Ranked Sector Rows */}
            <div className="sector-rank-list">
              {loadingQuotes && sortedSectors.length === 0 ? (
                <div className="empty-state" style={{ padding: '32px 12px' }}>
                  <RefreshCw size={18} className="spin" />
                  <span style={{ fontSize: 12 }}>正在拉取全部板块实时排行...</span>
                </div>
              ) : (
                sortedSectors.map((sector, idx) => {
                  const overlayIdx = selectedSymbols.indexOf(sector.symbol);
                  const isChecked = overlayIdx >= 0;
                  const lineColor = isChecked
                    ? SECTOR_LINE_PALETTE[overlayIdx % SECTOR_LINE_PALETTE.length]
                    : undefined;
                  const matched = holdingMatches[sector.symbol] ?? [];

                  const metricForBar =
                    sortKey === 'change5d'
                      ? sector.change5d ?? intradayMap[sector.symbol]?.derivedChange5d ?? sector.changePct
                      : sector.changePct;
                  const barWidth = computeDivergingBarPct(metricForBar, maxAbsPct);
                  const isUp = metricForBar > 0;
                  const isDown = metricForBar < 0;

                  const secondaryVal =
                    sortKey === 'change5d'
                      ? `今 ${fmtSignedPct(sector.changePct, 1)}`
                      : sortKey === 'speed'
                        ? `速 ${fmtSignedPct(sector.speed, 2)}`
                        : sortKey === 'amountYi'
                          ? fmtAmountYiShort(sector.amountYi)
                          : sector.change5d !== null
                            ? `5日 ${fmtSignedPct(sector.change5d, 1)}`
                            : fmtAmountYiShort(sector.amountYi);

                  return (
                    <div
                      key={sector.symbol}
                      id={`sector-row-${sector.symbol}`}
                      className={`sector-rank-row ${isChecked ? 'checked' : ''} ${
                        primarySymbol === sector.symbol ? 'primary' : ''
                      }`}
                      onClick={() => handleFocusCard(sector.symbol)}
                    >
                      <button
                        type="button"
                        className={`sector-check ${isChecked ? 'checked' : ''}`}
                        style={
                          lineColor
                            ? { background: lineColor, borderColor: lineColor }
                            : undefined
                        }
                        aria-label={isChecked ? `取消叠加 ${sector.name}` : `叠加 ${sector.name}`}
                        aria-pressed={isChecked}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleOverlay(sector.symbol);
                        }}
                      >
                        {isChecked && <Check size={10} strokeWidth={3} color="#ffffff" />}
                      </button>

                      <span className="sector-rank-num mono">{idx + 1}</span>

                      <div className="sector-rank-name-col">
                        <div className="sector-rank-title-line">
                          <span className="sector-rank-name">{sector.name}</span>
                          {matched.length > 0 ? (
                            <span
                              className="sector-holding-tag"
                              title={`包含持仓：${matched.map((m) => m.name).join('、')}`}
                            >
                              持仓
                            </span>
                          ) : sector.tag ? (
                            <span className="sector-tag-pill">{sector.tag}</span>
                          ) : null}
                        </div>
                        <span className="sector-rank-sub mono">{secondaryVal}</span>
                      </div>

                      {/* Zero-centered diverging bar (green extends left, red extends right) */}
                      <div className="sector-div-bar" aria-hidden="true">
                        <div className="sector-div-half left">
                          {isDown && (
                            <div
                              className="sector-div-fill down"
                              style={{ width: `${barWidth}%` }}
                            />
                          )}
                        </div>
                        <div className="sector-div-axis" />
                        <div className="sector-div-half right">
                          {isUp && (
                            <div
                              className="sector-div-fill up"
                              style={{ width: `${barWidth}%` }}
                            />
                          )}
                        </div>
                      </div>

                      <span
                        className={`sector-rank-pct mono ${
                          metricForBar > 0 ? 'up' : metricForBar < 0 ? 'down' : 'flat'
                        }`}
                      >
                        {fmtSignedPct(metricForBar)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Stage: Multi-Line Intraday Comparison + Top 6/12 Sparkline Grid */}
          <section className="sector-right-stage" aria-label="板块日内分时分析区">
            <SectorComparisonChart
              selectedSymbols={selectedSymbols}
              primarySymbol={primarySymbol}
              quotes={quotes}
              intradayMap={intradayMap}
              benchmarkId={benchmarkId}
              onBenchmarkChange={setBenchmarkId}
              mode={mode}
              onModeChange={setMode}
              onFocusPrimary={(sym) => setPrimarySymbol(sym)}
              onRemoveOverlay={handleRemoveOverlay}
              loading={loadingQuotes || loadingIntraday}
              theme={theme}
            />

            <SectorSparklineGrid
              sectors={sortedSectors}
              intradayMap={intradayMap}
              selectedSymbols={selectedSymbols}
              primarySymbol={primarySymbol}
              sortKey={sortKey}
              mode={mode}
              expanded={sparkExpanded}
              onToggleExpand={() => setSparkExpanded((v) => !v)}
              holdingMatches={holdingMatches}
              onCardClick={handleFocusCard}
              onJumpHolding={onJumpHolding}
            />
          </section>
        </div>
      )}
    </main>
  );
}
