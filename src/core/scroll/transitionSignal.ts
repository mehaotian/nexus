/**
 * 首屏↔二屏滚动溶变与二屏实验室切换的零开销光学过渡信号：
 * - scrollVeil：由滚动进度连续驱动，在 progress=0.50 的场景交接点平滑达到 1.0 全黑曜幕，彻底消除硬切；
 * - switchVeil：由二屏实验室原子切换调度器驱动，以短促柔顺的光学暗幕完成新旧真实实验室交接；
 * - sceneScale：配合幕布微幅纵深呼吸（0.955 ~ 1.0），让三维实体出现与退场如电影镜头推拉般自然。
 */
export const stageTransition = {
  scrollVeil: 0,
  switchVeil: 0,
  sceneScale: 1,
};

let veilElement: HTMLDivElement | null = null;

/**
 * 绑定位于 WebGL 画布之上、文字 HUD 之下的全屏黑曜光学过渡幕 DOM。
 */
export function registerStageVeilElement(el: HTMLDivElement | null): void {
  veilElement = el;
  applyStageVeilOpacity();
}

/**
 * 平滑三次缓动曲线。
 */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 按主世界滚动进度（0 = 首屏，1 = 第二屏）实时计算滚动光学暗幕浓度：
 * - 0.00 ~ 0.22：完全通透（0）
 * - 0.22 ~ 0.46：平滑深化至全黑曜（0 -> 1）
 * - 0.46 ~ 0.54：纯黑曜隐形交接平台（1.0），确保首屏与二屏实景切景完全藏于幕后
 * - 0.54 ~ 0.80：平滑揭幕呈现第二屏真实实验室（1 -> 0）
 * - 0.80 ~ 1.00：完全通透（0）
 */
export function updateScrollVeil(progress: number, isWorldMode: boolean): void {
  if (!isWorldMode) {
    stageTransition.scrollVeil = 0;
    applyStageVeilOpacity();
    return;
  }

  let veil = 0;
  if (progress <= 0.22 || progress >= 0.8) {
    veil = 0;
  } else if (progress < 0.46) {
    veil = smoothstep(0.22, 0.46, progress);
  } else if (progress <= 0.54) {
    veil = 1;
  } else {
    veil = 1 - smoothstep(0.54, 0.8, progress);
  }

  stageTransition.scrollVeil = veil;
  applyStageVeilOpacity();
}

/**
 * 将当前合并后的光学幕布透明度直接写入 DOM，零 React 重绘开销。
 */
export function applyStageVeilOpacity(): void {
  if (!veilElement) return;
  const opacity = Math.min(1, Math.max(stageTransition.scrollVeil, stageTransition.switchVeil));
  veilElement.style.opacity = opacity > 0.002 ? opacity.toFixed(4) : "0";
}
