import { Smartphone, X } from 'lucide-react';
import type { CrossDeviceSyncPayload } from '../services/configSync';

interface SyncImportModalProps {
  payload: CrossDeviceSyncPayload;
  onConfirm: () => void;
  onCancel: () => void;
}

export function SyncImportModal({ payload, onConfirm, onCancel }: SyncImportModalProps) {
  const { config, backtestRange } = payload;

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        id="sync-import-modal"
        className="modal-card"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="跨设备配置同步确认"
      >
        <div className="panel-header">
          <h2 className="panel-title">
            <Smartphone size={15} />
            检测到跨设备同步配置
          </h2>
          <button type="button" className="btn btn-icon btn-sm" onClick={onCancel} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            确认后将使用以下配置覆盖本机持仓、共享现金池与策略参数：
          </div>
          <div className="diag-box mono" style={{ fontSize: 12, lineHeight: 1.8 }}>
            <div>
              共享现金池：<strong>{(config.sharedCash / 10000).toFixed(2)} 万</strong>（红线{' '}
              {(config.cashFloor / 10000).toFixed(0)} 万）
            </div>
            <div>
              持仓标的（{config.stocks.length} 只）：
              <strong>
                {config.stocks.map((s) => `${s.name}(${s.code})`).join('、')}
              </strong>
            </div>
            {backtestRange && (
              <div>
                回测区间：{backtestRange.startDate} → {backtestRange.endDate ?? '至今'}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onCancel}>
            暂不导入
          </button>
          <button id="btn-confirm-sync-import" type="button" className="btn btn-primary" onClick={onConfirm}>
            确认同步覆盖
          </button>
        </div>
      </div>
    </div>
  );
}

export default SyncImportModal;
