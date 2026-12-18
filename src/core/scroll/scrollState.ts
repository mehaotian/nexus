/**
 * 主世界滚动进度的零开销共享状态，供 3D 渲染帧循环直接读取而无需触发 React 重绘。
 */
export const worldScroll = {
  /** 0 = 首屏核心，1 = 探索空间通道底部 */
  progress: 0,
  /** 当前瞬时滚动速度，用于驱动星尘拖尾与视差 */
  velocity: 0,
};

/**
 * 按当前文档高度刷新主世界滚动进度。
 */
export function syncWorldScroll(): void {
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const next = Math.min(1, Math.max(0, window.scrollY / max));
  worldScroll.velocity = next - worldScroll.progress;
  worldScroll.progress = next;
}
