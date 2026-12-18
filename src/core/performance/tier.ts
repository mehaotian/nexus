import type { QualityTier } from "../../types/nexus";

/**
 * 把画质档位换成渲染像素比，避免高分屏把填像素率打满。
 */
export function pixelRatioFor(tier: QualityTier): number {
  const dpr = window.devicePixelRatio || 1;
  if (tier === "low") return 1;
  if (tier === "medium") return Math.min(dpr, 1.25);
  return Math.min(dpr, 1.75);
}

/**
 * 按指针和视口给自动档一个起点，桌面从高画质开始。
 */
export function initialTier(): QualityTier {
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const narrow = window.matchMedia("(max-width: 900px)").matches;
  if (coarse || narrow) return "medium";
  return "high";
}
