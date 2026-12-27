import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  BookOpenCheck,
  ChevronDown,
  Compass,
  History,
  Smartphone,
  Snowflake,
  Wallet,
  Wrench,
} from 'lucide-react';

export interface ToolsMenuProps {
  canBacktest: boolean;
  canPortfolioAnalysis: boolean;
  journalCount: number;
  isStandalone: boolean;
  onOpenQuickHoldings: () => void;
  onOpenBacktest: () => void;
  onOpenSandbox: () => void;
  onOpenJournal: () => void;
  onOpenCostZero: () => void;
  onOpenSpec: () => void;
  onOpenInstall: () => void;
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function ToolsMenu({
  canBacktest,
  canPortfolioAnalysis,
  journalCount,
  isStandalone,
  onOpenQuickHoldings,
  onOpenBacktest,
  onOpenSandbox,
  onOpenJournal,
  onOpenCostZero,
  onOpenSpec,
  onOpenInstall,
}: ToolsMenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const computeCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const top = rect.bottom + 8;
    const maxHeight = Math.max(220, window.innerHeight - top - 14);
    setCoords({ top, left, width, maxHeight });
  }, []);

  const handleToggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    computeCoords();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleResize = () => {
      computeCoords();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, computeCoords]);

  const runAction = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <>
      <button
        ref={triggerRef}
        id="btn-tools-menu"
        type="button"
        className={`btn tools-menu-trigger ${open ? 'open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? 'tools-dropdown-menu' : undefined}
        onClick={handleToggle}
        title="打开快速对账、回测、沙盘、台账、成本归零与策略说明书等工具"
      >
        <Wrench size={14} />
        工具
        <ChevronDown size={13} className="tools-chevron" />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            id="tools-dropdown-menu"
            className="tools-dropdown"
            role="menu"
            aria-label="策略工具箱"
            style={{
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
            }}
          >
            <div className="tools-section-label">实盘与成本</div>
            <button
              id="menu-item-quick-holdings"
              type="button"
              role="menuitem"
              className="tools-menu-item"
              onClick={() => runAction(onOpenQuickHoldings)}
            >
              <span
                className="tools-item-icon"
                style={{
                  color: 'var(--cfg-personal-color)',
                  borderColor: 'var(--cfg-personal-border)',
                  background: 'var(--cfg-personal-bg)',
                }}
              >
                <Wallet size={15} />
              </span>
              <span className="tools-item-body">
                <span className="tools-item-title">
                  快速录入 / 对账持仓
                  <span className="cfg-badge personal" style={{ marginLeft: 6, padding: '0 5px', fontSize: 10 }}>
                    个人
                  </span>
                </span>
                <span className="tools-item-desc">填总股数自动拆 T 仓反推 L0~L4 档位</span>
              </span>
            </button>

            <button
              id="menu-item-journal"
              type="button"
              role="menuitem"
              className="tools-menu-item"
              onClick={() => runAction(onOpenJournal)}
            >
              <span className="tools-item-icon">
                <BookOpenCheck size={15} />
              </span>
              <span className="tools-item-body">
                <span className="tools-item-title">
                  实盘台账
                  {journalCount > 0 && (
                    <span className="journal-count-pill mono" style={{ marginLeft: 6 }}>
                      {journalCount}
                    </span>
                  )}
                </span>
                <span className="tools-item-desc">成交流水、累计做 T 盈亏与一键撤销</span>
              </span>
            </button>

            <button
              id="menu-item-cost-zero"
              type="button"
              role="menuitem"
              className="tools-menu-item"
              disabled={!canPortfolioAnalysis}
              onClick={() => runAction(onOpenCostZero)}
            >
              <span className="tools-item-icon">
                <Snowflake size={15} />
              </span>
              <span className="tools-item-body">
                <span className="tools-item-title">含息含 T 成本归零全景</span>
                <span className="tools-item-desc">全组合归零进度、安全垫与逐年摊薄曲线</span>
              </span>
            </button>

            <div className="tools-divider" />
            <div className="tools-section-label">回测与推演</div>
            <button
              id="menu-item-backtest"
              type="button"
              role="menuitem"
              className="tools-menu-item"
              disabled={!canBacktest}
              onClick={() => runAction(onOpenBacktest)}
            >
              <span className="tools-item-icon">
                <History size={15} />
              </span>
              <span className="tools-item-body">
                <span className="tools-item-title">策略回测 &amp; 除息填权</span>
                <span className="tools-item-desc">区间回测 · 10 年滚动 · 组合联合 · 填权规律</span>
              </span>
            </button>

            <button
              id="menu-item-sandbox"
              type="button"
              role="menuitem"
              className="tools-menu-item"
              disabled={!canPortfolioAnalysis}
              onClick={() => runAction(onOpenSandbox)}
            >
              <span className="tools-item-icon">
                <Compass size={15} />
              </span>
              <span className="tools-item-body">
                <span className="tools-item-title">未来情景沙盘</span>
                <span className="tools-item-desc">暴跌、砍分红与共享现金池 What-If 压力推演</span>
              </span>
            </button>

            <div className="tools-divider" />
            <div className="tools-section-label">文档与安装</div>
            <button
              id="menu-item-spec"
              type="button"
              role="menuitem"
              className="tools-menu-item"
              onClick={() => runAction(onOpenSpec)}
            >
              <span className="tools-item-icon">
                <BookOpen size={15} />
              </span>
              <span className="tools-item-body">
                <span className="tools-item-title">策略说明书</span>
                <span className="tools-item-desc">S5-Pro × R4-Reserve 完整参数与执行铁律</span>
              </span>
            </button>

            {!isStandalone && (
              <button
                id="menu-item-install"
                type="button"
                role="menuitem"
                className="tools-menu-item"
                onClick={() => runAction(onOpenInstall)}
              >
                <span className="tools-item-icon">
                  <Smartphone size={15} />
                </span>
                <span className="tools-item-body">
                  <span className="tools-item-title">安装 App（PWA）</span>
                  <span className="tools-item-desc">添加到手机主屏或电脑桌面离线秒开</span>
                </span>
              </button>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
