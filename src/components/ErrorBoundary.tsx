import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import {
  isChunkLoadError,
  reloadAppWithSwRefresh,
  type PendingViewMode,
} from '../utils/chunkLoader';
import { LazyRetryContext, nextLazyRetryEpoch } from '../utils/lazyRetryContext';

interface ErrorBoundaryProps {
  title?: string;
  pendingViewMode?: PendingViewMode;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
  retryEpoch: number;
}

/**
 * Isolates rendering exceptions inside individual panels or lazy modals so malformed
 * remote fields on one stock never crash the entire dashboard, and coordinates with
 * lazyWithRetry so clicking "重试" genuinely re-fetches failed dynamic modules.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    isChunkError: false,
    retryEpoch: nextLazyRetryEpoch(),
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    const chunkError = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkError,
      message: error?.message || '组件渲染发生意外异常',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep lightweight diagnostic trace for devtools debugging without noisy logs
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary]', error, info.componentStack);
    }
  }

  private handleReset = () => {
    this.setState({
      hasError: false,
      message: '',
      isChunkError: false,
      retryEpoch: nextLazyRetryEpoch(),
    });
  };

  private handleReload = () => {
    reloadAppWithSwRefresh({ pendingViewMode: this.props.pendingViewMode });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="panel error-boundary-card" role="alert">
          <div className="error-boundary-inner">
            <AlertTriangle size={20} style={{ color: 'var(--r4-sell-color)', flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-primary)' }}>
                {this.props.title ?? '该模块暂时加载异常'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                {this.state.isChunkError
                  ? '网络波动或版本刚更新导致模块资源拉取失败，可先点击「重试」，若仍异常请「刷新页面」加载最新版本。'
                  : this.state.message}
              </div>
              {this.state.isChunkError && this.state.message && (
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    opacity: 0.78,
                    marginTop: 2,
                    wordBreak: 'break-all',
                  }}
                >
                  {this.state.message}
                </div>
              )}
            </div>
            <div className="error-boundary-actions">
              <button type="button" className="btn btn-sm" onClick={this.handleReset}>
                <RefreshCw size={12} />
                重试
              </button>
              {this.state.isChunkError && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={this.handleReload}
                >
                  <RotateCcw size={12} />
                  刷新页面
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return (
      <LazyRetryContext.Provider value={this.state.retryEpoch}>
        {this.props.children}
      </LazyRetryContext.Provider>
    );
  }
}
