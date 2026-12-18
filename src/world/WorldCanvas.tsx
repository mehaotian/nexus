import { Canvas } from "@react-three/fiber";
import { PerspectiveCamera } from "@react-three/drei";
import { useEffect, useState } from "react";
import { ACESFilmicToneMapping, type WebGLRenderer } from "three";
import { advanceBoot, dismissBoot } from "../boot";
import { pixelRatioFor } from "../core/performance/tier";
import { useNexusStore } from "../core/store/useNexusStore";
import { Grade } from "./post/Grade";
import { WorldManager } from "./WorldManager";

/**
 * 全站唯一的 WebGL 画布。画质、暂停和页面隐藏都会直接作用在这条渲染链上。
 */
export default function WorldCanvas() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const hidden = useNexusStore((state) => state.hidden);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    advanceBoot(72, "连接渲染器");
  }, []);

  return (
    <Canvas
      className={ready ? "world-canvas is-ready" : "world-canvas"}
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 0, pointerEvents: "none" }}
      dpr={pixelRatioFor(tier)}
      frameloop={paused || hidden ? "demand" : "always"}
      gl={{
        antialias: tier !== "low",
        alpha: false,
        stencil: false,
        powerPreference: tier === "low" ? "low-power" : "high-performance",
      }}
      onCreated={({ gl }) => {
        prepareRenderer(gl);
        setReady(true);
        dismissBoot();
      }}
    >
      <color attach="background" args={["#080d17"]} />
      <PerspectiveCamera makeDefault position={[0, 0, 7.2]} fov={38} near={0.1} far={80} />
      <WorldManager />
      <Grade />
    </Canvas>
  );
}

/**
 * 设定渲染器的色彩和胶片色调映射，让后续材质处于同一套曝光下。
 */
function prepareRenderer(gl: WebGLRenderer): void {
  gl.toneMapping = ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.05;
}
