import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Link2, QrCode, Smartphone } from 'lucide-react';
import {
  buildSyncUrl,
  decodeSyncToken,
  encodeSyncToken,
  type CrossDeviceSyncPayload,
} from '../services/configSync';
import type { PersistedBacktestRange } from '../services/storage';
import type { PortfolioConfig } from '../types/stock';

interface CrossDeviceSyncSectionProps {
  config: PortfolioConfig;
  backtestRange: PersistedBacktestRange | null;
  onApplySyncedPayload: (payload: CrossDeviceSyncPayload) => void;
}

export function CrossDeviceSyncSection({
  config,
  backtestRange,
  onApplySyncedPayload,
}: CrossDeviceSyncSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [syncToken, setSyncToken] = useState('');
  const [syncUrl, setSyncUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedKind, setCopiedKind] = useState<'token' | 'url' | null>(null);
  const [pasteInput, setPasteInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    encodeSyncToken(config, backtestRange)
      .then(async (token) => {
        if (cancelled) return;
        const url = buildSyncUrl(token);
        setSyncToken(token);
        setSyncUrl(url);
        try {
          const dataUrl = await QRCode.toDataURL(url, {
            width: 176,
            margin: 1,
            errorCorrectionLevel: 'L',
            color: { dark: '#0f172a', light: '#ffffff' },
          });
          if (!cancelled) setQrDataUrl(dataUrl);
        } catch {
          if (!cancelled) setQrDataUrl('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSyncToken('');
          setQrDataUrl('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, config, backtestRange]);

  const handleCopy = async (kind: 'token' | 'url') => {
    const text = kind === 'url' ? syncUrl : syncToken;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      window.setTimeout(() => setCopiedKind(null), 1800);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const handleImportToken = async () => {
    setImportError(null);
    setImportSuccess(null);
    try {
      const decoded = await decodeSyncToken(pasteInput);
      onApplySyncedPayload(decoded);
      setPasteInput('');
      setImportSuccess(
        `已同步 ${decoded.config.stocks.length} 只持仓（共享现金池 ${(decoded.config.sharedCash / 10000).toFixed(2)} 万）`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '同步口令解析失败');
    }
  };

  return (
    <div id="cross-device-sync-box" className="sync-card">
      <div className="sync-card-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <strong style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Smartphone size={14} />
            跨设备轻量同步（电脑 ↔ 手机 PWA）
          </strong>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            无需注册账号，生成二维码或压缩口令即可在另一台设备秒同步持仓与策略参数
          </span>
        </div>
        <button
          id="btn-toggle-sync-panel"
          type="button"
          className="btn btn-sm"
          onClick={() => setExpanded((v) => !v)}
        >
          <QrCode size={13} />
          {expanded ? '收起同步' : '生成二维码 / 口令'}
        </button>
      </div>

      {expanded && (
        <div className="sync-card-body">
          <div className="sync-qr-row">
            <div className="sync-qr-frame">
              {qrDataUrl ? (
                <img
                  id="img-sync-qr"
                  src={qrDataUrl}
                  alt="跨设备配置同步二维码"
                  width={156}
                  height={156}
                />
              ) : (
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>生成中...</span>
              )}
            </div>
            <div className="sync-qr-info">
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                手机扫码直接导入（{config.stocks.length} 只持仓 · 压缩后 {syncToken.length} 字符）
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.55 }}>
                用手机相机或微信扫描左侧二维码，打开页面后确认即可覆盖同步；也可复制下方口令粘贴至另一端导入。
              </div>
              <div className="sync-action-row">
                <button
                  id="btn-copy-sync-token"
                  type="button"
                  className="btn btn-sm"
                  disabled={!syncToken}
                  onClick={() => void handleCopy('token')}
                >
                  {copiedKind === 'token' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedKind === 'token' ? '已复制口令' : '复制同步口令'}
                </button>
                <button
                  id="btn-copy-sync-url"
                  type="button"
                  className="btn btn-sm"
                  disabled={!syncUrl}
                  onClick={() => void handleCopy('url')}
                >
                  {copiedKind === 'url' ? <Check size={12} /> : <Link2 size={12} />}
                  {copiedKind === 'url' ? '已复制链接' : '复制同步链接'}
                </button>
              </div>
              {syncToken && (
                <code id="sync-token-preview" className="sync-token-preview mono">
                  {syncToken}
                </code>
              )}
            </div>
          </div>

          <div className="sync-import-row">
            <label htmlFor="inp-sync-token" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              从另一台设备导入（粘贴 S5SYNC1 口令或完整同步链接）
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="inp-sync-token"
                type="text"
                className="input mono"
                style={{ flex: 1, fontSize: 11.5 }}
                placeholder="粘贴 S5SYNC1:... 口令或 #sync= 链接"
                value={pasteInput}
                onChange={(e) => {
                  setPasteInput(e.target.value);
                  setImportError(null);
                }}
              />
              <button
                id="btn-apply-sync-token"
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!pasteInput.trim()}
                onClick={() => void handleImportToken()}
              >
                一键同步
              </button>
            </div>
            {importError && <div style={{ fontSize: 11.5, color: 'var(--buy-color)' }}>{importError}</div>}
            {importSuccess && <div style={{ fontSize: 11.5, color: 'var(--r4-buy-color)' }}>{importSuccess}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
