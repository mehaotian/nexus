import { LabBeacon } from "../shared/LabBeacon";

/**
 * 流体实验室的场景入口。流体模拟会在 M4 接到这条渲染链上。
 */
export default function FluidScene() {
  return <LabBeacon labId="fluid" />;
}
