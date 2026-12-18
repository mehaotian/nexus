type BootHandle = {
  value: number;
  started: number;
  stop: () => void;
};

declare global {
  interface Window {
    __nexusBoot?: BootHandle;
  }
}

let target = 8;
let label = "建立连接";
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
 * 渲染器就绪后收起加载层。进度会先走到 100，并至少停留一小段时间。
 */
export function dismissBoot(): void {
  if (closing) return;
  closing = true;
  advanceBoot(100, "同步场景");
  const started = window.__nexusBoot?.started ?? performance.now();
  const wait = Math.max(360, 1200 - (performance.now() - started));
  window.setTimeout(() => {
    label = "进入世界";
    paint(100);
    document.querySelector("#boot")?.classList.add("is-done");
  }, wait);
}

/**
 * 把当前进度写进加载层的数字和光条。
 */
function paint(value: number): void {
  const shown = Math.round(value);
  const num = document.querySelector<HTMLElement>("#boot-num");
  const bar = document.querySelector<HTMLElement>("#boot-bar");
  const status = document.querySelector<HTMLElement>("#boot-status");
  if (num) num.textContent = String(shown).padStart(2, "0");
  if (bar) bar.style.transform = `scaleX(${(shown / 100).toFixed(3)})`;
  if (status) status.textContent = label;
}

/**
 * 每一帧把显示进度推向目标值。
 */
function step(): void {
  const handle = window.__nexusBoot;
  const current = handle?.value ?? target;
  const next = current + (target - current) * 0.12;
  const value = target >= 100 && next > 99.2 ? 100 : next;
  if (handle) handle.value = value;
  paint(value);
  if (value < 99.6) requestAnimationFrame(step);
  else ticking = false;
}
