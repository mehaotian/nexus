import { EffectComposer, Vignette } from "@react-three/postprocessing";
import { useNexusStore } from "../../core/store/useNexusStore";

/**
 * 低强度暗角。低画质档关闭整条后期链，把填充率留给场景。
 */
export function Grade() {
  const tier = useNexusStore((state) => state.resolvedTier);
  if (tier === "low") return null;

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Vignette eskil={false} offset={0.18} darkness={tier === "high" ? 0.62 : 0.4} />
    </EffectComposer>
  );
}
