import { reducedMotionNow } from "./core/store/useNexusStore";
import { useWarpStore } from "./core/store/useWarpStore";

type BootHandle = {
  value: number;
  started: number;
  stop: () => void;
  finish?: () => void;
};

declare global {
  interface Window {
    __nexusBoot?: BootHandle;
  }
}

let target = 8;
let label = "唤醒空间核心";
let ticking = false;
let closing = false;

/**
 * 把加载读数缓动到目标进度，并更新底部微弱状态文案。
 */
export function advanceBoot(next: number, nextLabel: string): void {
  window.__nexusBoot?.stop();
  target = Math.max(target, next);
  label = nextLabel;
  if (!ticking) {
    ticking = true;
    requestAnimationFrame(step);
  }
}

/**
 * WebGL 首帧绘制完成后立即无缝交接：
 * 不再人为拖延加载页，同步触发三维奇点核心从景深减速着陆、孔径光环扩张融散与首屏排版错峰滑入。
 */
export function dismissBoot(): void {
  if (closing) return;
  closing = true;
  window.__nexusBoot?.stop();
  target = 100;
  label = "空间已就绪";
  if (window.__nexusBoot) window.__nexusBoot.value = 100;
  paint(100);

  const reduced = reducedMotionNow();
  if (!reduced) {
    // 驱动主世界三维奇点核心从深空景深中平滑减速飞入焦点，与开屏同心光环扩张无缝承接
    useWarpStore.getState().startBootArrival();
  }

  // 在同一动画帧揭开黑曜孔径并触发首屏排版错峰展开
  requestAnimationFrame(() => {
    const bootEl = document.querySelector<HTMLElement>("#boot");
    bootEl?.classList.add("is-done");
    document.documentElement.dataset.boot = "ready";

    window.setTimeout(() => {
      if (useWarpStore.getState().silentHud) {
        useWarpStore.getState().setPhase("idle");
      }
    }, reduced ? 80 : 680);

    window.setTimeout(() => {
      window.__nexusBoot?.finish?.();
    }, reduced ? 280 : 760);
  });
}

/**
 * 把当前进度同步到百分比数字与细线进度条。
 */
function paint(value: number): void {
  const shown = Math.min(100, Math.max(0, Math.round(value)));
  const num = document.querySelector<HTMLElement>("#boot-num");
  const bar = document.querySelector<HTMLElement>("#boot-bar");
  const status = document.querySelector<HTMLElement>("#boot-status");
  if (num) num.textContent = `${String(shown).padStart(2, "0")}%`;
  if (bar) bar.style.transform = `scaleX(${(shown / 100).toFixed(3)})`;
  if (status) status.textContent = label;
}

/**
 * 每一帧把显示进度平滑推向目标值。
 */
function step(): void {
  const handle = window.__nexusBoot;
  const current = handle?.value ?? target;
  const next = current + (target - current) * 0.18;
  const value = target >= 100 && next > 99.2 ? 100 : next;
  if (handle) handle.value = value;
  paint(value);
  if (value < 99.6 && !closing) requestAnimationFrame(step);
  else ticking = false;
}
