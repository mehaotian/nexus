import { useNexusStore } from "../store/useNexusStore";
import { updateScrollVeil } from "./transitionSignal";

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
 * 按当前文档高度与视口高度刷新主世界滚动进度，同步驱动首屏↔二屏黑曜光学溶变幕，
 * 并在纯黑曜幕峰值（0.46 ~ 0.54）内安全完成首屏与真实实验室的隐形切换。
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

  const store = useNexusStore.getState();
  const isWorld = store.viewMode === "world";
  updateScrollVeil(next, isWorld);

  // 交接阈值落在 0.46~0.54 纯黑曜幕平台内，无论快滑、慢滑还是中途折返都绝不露馅
  if (isWorld) {
    if (!store.inExhibition && next >= 0.51) {
      store.setInExhibition(true);
    } else if (store.inExhibition && next <= 0.49) {
      store.setInExhibition(false);
    }
  }
}
