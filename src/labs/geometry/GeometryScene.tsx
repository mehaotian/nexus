import { LabBeacon } from "../shared/LabBeacon";

/**
 * 几何实验室的场景入口。参数化几何会在 M3 从这里生成。
 */
export default function GeometryScene() {
  return <LabBeacon labId="geometry" />;
}
