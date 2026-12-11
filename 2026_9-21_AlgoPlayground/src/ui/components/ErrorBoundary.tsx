/**
 * 全局错误边界：页面渲染抛出异常时展示友好的兜底 UI，
 * 避免公开 Demo 出现整页白屏。不在此处打印日志（保持零 console 约定）。
 * resetKey 变化（如路由切换）时自动复位——否则首个错误会让兜底页永久占据，
 * 「其他页面仍可正常使用」的文案就成了假话。
 */
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** 复位键：变化时清除已捕获的错误（传当前路由 pathname） */
  resetKey?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // 兜底 UI 已向用户呈现；保持静默以遵守项目零 console 约定
  }

  componentDidUpdate(prev: Props): void {
    if (prev.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="page-missing" role="alert">
          <h2>页面出错了</h2>
          <p>算法可视化过程中发生了意外错误，其他页面仍可正常使用。</p>
          <button type="button" className="btn" onClick={this.handleReload}>
            重新加载页面
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
