import { LabBeacon } from "../shared/LabBeacon";

/**
 * 声音实验室的场景入口。频谱结构会在 M4 接到音频分析上。
 */
export default function AudioScene() {
  return <LabBeacon labId="audio" />;
}
