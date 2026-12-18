import { LabBeacon } from "../shared/LabBeacon";

/**
 * 材质实验室的场景入口。材质标本会在 M4 挂到这组灯光下。
 */
export default function MaterialScene() {
  return <LabBeacon labId="material" />;
}
