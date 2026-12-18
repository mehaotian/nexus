import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { useNexusStore } from "../../core/store/useNexusStore";

/**
 * 选择性辉光与边缘暗角后期链。低画质档关闭后期，中/高档根据性能分级调节辉光强度。
 */
export function Grade() {
  const tier = useNexusStore((state) => state.resolvedTier);
  if (tier === "low") return null;

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom
        mipmapBlur
        luminanceThreshold={0.72}
        luminanceSmoothing={0.28}
        intensity={tier === "high" ? 0.72 : 0.45}
      />
      <Vignette eskil={false} offset={0.22} darkness={tier === "high" ? 0.68 : 0.48} />
    </EffectComposer>
  );
}
