import { useNexusStore } from "../store/useNexusStore";

/**
 * 主世界滚动进度的零开销共享状态，供 3D 渲染帧循环直接读取而无需触发 React 重绘。
 */
export const worldScroll = {
  /** 0 = 首屏核心，1 = 第二屏全屏实景实验室展厅 */
  progress: 0,
  /** 连续章节索引：0 = 首屏核心，1 = 第二屏展厅 */
  chapter: 0,
  /** 当前瞬时滚动速度，用于驱动星尘拖尾与视差 */
  velocity: 0,
};

/**
 * 按当前文档高度与视口高度刷新主世界滚动进度，并带迟滞阈值切换第二屏实时实景实验室状态。
 */
export function syncWorldScroll(): void {
  const vh = Math.max(1, window.innerHeight);
  const max = Math.max(1, document.documentElement.scrollHeight - vh);
  const next = Math.min(1, Math.max(0, window.scrollY / max));
  const delta = next - worldScroll.progress;
  if (Math.abs(delta) > 1e-6) {
    worldScroll.velocity = Math.max(-0.22, Math.min(0.22, worldScroll.velocity + delta));
  }
  worldScroll.progress = next;
  worldScroll.chapter = Math.min(1, Math.max(0, window.scrollY / vh));

  // 使用迟滞阈值避免在中线附近反复切景闪烁
  const store = useNexusStore.getState();
  if (store.viewMode === "world") {
    if (!store.inExhibition && next >= 0.5) {
      store.setInExhibition(true);
    } else if (store.inExhibition && next <= 0.42) {
      store.setInExhibition(false);
    }
  }
}
