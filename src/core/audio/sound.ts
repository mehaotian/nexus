import { useNexusStore } from "../store/useNexusStore";

let context: AudioContext | null = null;
let lastHoverTime = 0;

/**
 * 懒创建音频上下文，避免页面打开时就占用音频设备。
 */
function audioContext(): AudioContext | null {
  if (context) return context;
  const AudioCtx = window.AudioContext;
  if (!AudioCtx) return null;
  context = new AudioCtx();
  return context;
}

/**
 * 检查当前是否允许发声并返回已唤醒的 AudioContext。
 */
function readyAudio(): AudioContext | null {
  if (!useNexusStore.getState().soundEnabled) return null;
  const ctx = audioContext();
  if (!ctx) return null;
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/**
 * 播放一声很短的合成提示音。声音默认关闭，开启后才出声。
 */
export function playTick(pitch: "low" | "mid" | "high" = "mid"): void {
  const ctx = readyAudio();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = pitch === "high" ? "triangle" : "sine";
  const baseFreq = pitch === "low" ? 196 : pitch === "high" ? 640 : 415;
  osc.frequency.setValueAtTime(baseFreq, now);
  osc.frequency.exponentialRampToValueAtTime(baseFreq * (pitch === "low" ? 0.88 : 1.06), now + 0.085);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.036, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.105);
}

/**
 * 播放极轻的悬停微音（70ms 防抖，避免快速滑过卡片时噪音堆叠）。
 */
export function playHover(): void {
  const nowMs = performance.now();
  if (nowMs - lastHoverTime < 70) return;
  lastHoverTime = nowMs;

  const ctx = readyAudio();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(760, now);
  osc.frequency.exponentialRampToValueAtTime(920, now + 0.04);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.014, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.055);
}

/**
 * 播放空间跃迁转场滤波滑音，区分进入实验、切换实验与返回主世界。
 */
export function playWarp(direction: "in" | "out" | "switch"): void {
  const ctx = readyAudio();
  if (!ctx) return;

  const now = ctx.currentTime;
  const oscA = ctx.createOscillator();
  const oscB = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  oscA.type = "triangle";
  oscB.type = "sine";
  filter.type = "bandpass";
  filter.Q.value = 2.4;

  const startF = direction === "out" ? 520 : direction === "switch" ? 310 : 180;
  const endF = direction === "out" ? 150 : direction === "switch" ? 680 : 740;

  oscA.frequency.setValueAtTime(startF, now);
  oscA.frequency.exponentialRampToValueAtTime(endF, now + 0.28);
  oscB.frequency.setValueAtTime(startF * 1.5, now);
  oscB.frequency.exponentialRampToValueAtTime(endF * 1.5, now + 0.28);

  filter.frequency.setValueAtTime(startF * 1.4, now);
  filter.frequency.exponentialRampToValueAtTime(endF * 1.8, now + 0.28);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.048, now + 0.06);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

  oscA.connect(filter);
  oscB.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  oscA.start(now);
  oscB.start(now);
  oscA.stop(now + 0.36);
  oscB.stop(now + 0.36);
}

/**
 * 播放全息定格快照双音快门反馈。
 */
export function playSnapshot(): void {
  const ctx = readyAudio();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [880, 1318.5];
  notes.forEach((freq, idx) => {
    const t = now + idx * 0.055;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.032, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  });
}

/**
 * 在用户打开声音时唤醒音频上下文，保证随后的提示音能播放。
 */
export function unlockSound(): void {
  const ctx = audioContext();
  if (ctx && ctx.state === "suspended") void ctx.resume();
}
