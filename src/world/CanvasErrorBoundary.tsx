import { Component, type ErrorInfo, type ReactNode } from "react";

type BoundaryProps = {
  children: ReactNode;
};

type BoundaryState = {
  hasError: boolean;
  message: string;
};

/**
 * WebGL 渲染层错误边界：当显卡驱动异常或着色器运行出错时呈现可恢复的科幻降级界面，避免整站白屏。
 */
export class CanvasErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = {
    hasError: false,
    message: "",
  };

  /**
   * 捕获子渲染树异常并切入降级恢复状态。
   */
  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      message: error.message || "三维渲染上下文初始化失败",
    };
  }

  /**
   * 记录渲染边界异常，便于排查显卡兼容问题。
   */
  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[NEXUS CanvasErrorBoundary]", error, info.componentStack);
  }

  /**
   * 重置错误边界以尝试重新挂载三维画布。
   */
  private handleRetry = (): void => {
    this.setState({ hasError: false, message: "" });
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="canvas-fallback" role="alert">
        <div className="canvas-fallback-card">
          <p className="kicker">RENDERER // 异常保护</p>
          <h2>三维渲染管线暂时中断</h2>
          <p className="canvas-fallback-msg">{this.state.message}</p>
          <div className="canvas-fallback-actions">
            <button type="button" onClick={this.handleRetry}>
              重新初始化渲染器
            </button>
            <button type="button" onClick={() => window.location.reload()}>
              刷新空间
            </button>
          </div>
        </div>
      </div>
    );
  }
}
