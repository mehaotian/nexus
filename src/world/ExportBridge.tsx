import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { registerExportBinding } from "../core/gallery/ultraExport";

/**
 * 挂载在 Canvas 内部的超清导出桥，将实时渲染器、场景与相机注册给 2K/4K/8K 导出引擎。
 */
export function ExportBridge() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    registerExportBinding({ gl, scene, camera });
    return () => registerExportBinding(null);
  }, [gl, scene, camera]);

  return null;
}
