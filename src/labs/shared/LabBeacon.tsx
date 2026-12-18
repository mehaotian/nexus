import type { LabId } from "../../types/nexus";
import { LAB_REGISTRY } from "../registry";
import { useNexusStore } from "../../core/store/useNexusStore";

type LabBeaconProps = {
  labId: LabId;
};

/**
 * 实验室场景的灯光挂点。参数总线改变强度时，这里的光会跟着变。
 */
export function LabBeacon({ labId }: LabBeaconProps) {
  const intensity = useNexusStore((state) => state.labParams[labId].intensity);
  const accent = LAB_REGISTRY[labId].accent;

  return (
    <group>
      <ambientLight intensity={0.28} />
      <pointLight color={accent} intensity={1.2 + intensity / 18} distance={16} position={[0, 1.2, 3.2]} />
      <directionalLight color="#e2ecf5" intensity={0.85} position={[3.5, 4.5, 5]} />
    </group>
  );
}
