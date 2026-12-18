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

const CHECK_THRESHOLDS = [20, 46, 72, 94] as const;

let target = 8;
let label = "建立星际链路";
let ticking = false;
let closing = false;

/**
 * 把加载读数缓动到目标进度，并更新当前状态文案。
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
 * 渲染器就绪后收起加载层，触发空间展开淡出并在过渡结束后停止 Canvas 循环。
 */
export function dismissBoot(): void {
  if (closing) return;
  closing = true;
  advanceBoot(100, "同步量子场景");
  const started = window.__nexusBoot?.started ?? performance.now();
  const wait = Math.max(420, 1280 - (performance.now() - started));
  window.setTimeout(() => {
    label = "跃迁就绪 · 进入宇宙";
    if (window.__nexusBoot) window.__nexusBoot.value = 100;
    paint(100);
    const bootEl = document.querySelector<HTMLElement>("#boot");
    bootEl?.classList.add("is-done");
    window.setTimeout(() => {
      window.__nexusBoot?.finish?.();
    }, 950);
  }, wait);
}

/**
 * 把当前进度同步到数字读数、激光进度条与四项子系统自检状态。
 */
function paint(value: number): void {
  const shown = Math.round(value);
  const num = document.querySelector<HTMLElement>("#boot-num");
  const bar = document.querySelector<HTMLElement>("#boot-bar");
  const status = document.querySelector<HTMLElement>("#boot-status");
  if (num) num.textContent = String(shown).padStart(2, "0");
  if (bar) bar.style.transform = `scaleX(${(shown / 100).toFixed(3)})`;
  if (status) status.textContent = label;
  syncBootChecks(shown);
}

/**
 * 根据加载进度依次点亮左上角四个子系统的自检就绪状态。
 */
function syncBootChecks(shown: number): void {
  const items = document.querySelectorAll<HTMLElement>("[data-boot-check]");
  items.forEach((item, index) => {
    const threshold = CHECK_THRESHOLDS[index] ?? 100;
    const ready = shown >= threshold;
    item.classList.toggle("is-ready", ready);
    const stateEl = item.querySelector<HTMLElement>(".boot-check-state");
    if (stateEl) {
      stateEl.textContent = ready ? "[就绪]" : shown >= threshold - 18 ? "[同步]" : "[待命]";
    }
  });
}

/**
 * 每一帧把显示进度平滑推向目标值。
 */
function step(): void {
  const handle = window.__nexusBoot;
  const current = handle?.value ?? target;
  const next = current + (target - current) * 0.13;
  const value = target >= 100 && next > 99.2 ? 100 : next;
  if (handle) handle.value = value;
  paint(value);
  if (value < 99.6) requestAnimationFrame(step);
  else ticking = false;
}
