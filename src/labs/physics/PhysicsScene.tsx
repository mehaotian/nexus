import { LabBeacon } from "../shared/LabBeacon";

/**
 * 物理实验室的场景入口。Rapier 世界会在 M3 按需挂到这里。
 */
export default function PhysicsScene() {
  return <LabBeacon labId="physics" />;
}
