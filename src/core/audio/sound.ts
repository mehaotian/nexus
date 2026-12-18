import { useNexusStore } from "../store/useNexusStore";

let context: AudioContext | null = null;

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
 * 播放一声很短的合成提示音。声音默认关闭，开启后才出声。
 */
export function playTick(pitch: "low" | "mid" | "high" = "mid"): void {
  if (!useNexusStore.getState().soundEnabled) return;
  const ctx = audioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") void ctx.resume();

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = pitch === "low" ? 196 : pitch === "high" ? 620 : 392;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.035, ctx.currentTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.09);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.1);
}

/**
 * 在用户打开声音时唤醒音频上下文，保证随后的提示音能播放。
 */
export function unlockSound(): void {
  const ctx = audioContext();
  if (ctx && ctx.state === "suspended") void ctx.resume();
}
