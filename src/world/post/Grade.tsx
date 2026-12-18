import { useFrame } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import type { BloomEffect } from "postprocessing";
import { useRef } from "react";
import { useNexusStore } from "../../core/store/useNexusStore";
import { warpSignal } from "../../core/store/useWarpStore";

/**
 * 克制电影级选择性辉光与暗角后期链：
 * 日常保持克制高光辉光，空间跃迁峰值时随 warpSignal.energy 动态增强光学绽放，让场景交接如电影镜头般丝滑。
 */
export function Grade() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const bloomRef = useRef<BloomEffect | null>(null);
  const baseIntensity = tier === "high" ? 0.48 : 0.34;

  useFrame(() => {
    const bloom = bloomRef.current;
    if (!bloom) return;
    const boost = warpSignal.energy * warpSignal.energy * 0.92;
    bloom.intensity = baseIntensity + boost;
  });

  if (tier === "low") return null;

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom
        ref={bloomRef}
        mipmapBlur
        luminanceThreshold={0.92}
        luminanceSmoothing={0.18}
        radius={0.58}
        intensity={baseIntensity}
      />
      <Vignette eskil={false} offset={0.26} darkness={tier === "high" ? 0.62 : 0.46} />
    </EffectComposer>
  );
}
