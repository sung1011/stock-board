import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  title?: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Isolates rendering exceptions inside individual panels or lazy modals so malformed
 * remote fields on one stock never crash the entire dashboard.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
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
    this.setState({ hasError: false, message: '' });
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
                {this.state.message}
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={this.handleReset}>
              <RefreshCw size={12} />
              重试
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
