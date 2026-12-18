import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { useNexusStore } from "../../core/store/useNexusStore";

/**
 * 克制电影级选择性辉光与暗角后期链：仅对真正的高光峰值产生柔光晕，避免整个核心糊成一团亮球。
 */
export function Grade() {
  const tier = useNexusStore((state) => state.resolvedTier);
  if (tier === "low") return null;

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom
        mipmapBlur
        luminanceThreshold={0.86}
        luminanceSmoothing={0.22}
        intensity={tier === "high" ? 0.48 : 0.34}
      />
      <Vignette eskil={false} offset={0.26} darkness={tier === "high" ? 0.62 : 0.46} />
    </EffectComposer>
  );
}
