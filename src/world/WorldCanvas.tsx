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
 * 全站唯一的 WebGL 画布。开启绘制缓冲保留以支持实时高清画廊快照，并监听上下文丢失自动恢复。
 */
export default function WorldCanvas() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const hidden = useNexusStore((state) => state.hidden);
  const [ready, setReady] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);

  useEffect(() => {
    advanceBoot(76, "初始化量子渲染管线");
  }, []);

  useEffect(() => {
    if (!canvasEl) return;

    const onLost = (event: Event) => {
      event.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
    };

    canvasEl.addEventListener("webglcontextlost", onLost);
    canvasEl.addEventListener("webglcontextrestored", onRestored);
    return () => {
      canvasEl.removeEventListener("webglcontextlost", onLost);
      canvasEl.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [canvasEl]);

  return (
    <>
      <Canvas
        className={ready ? "world-canvas is-ready" : "world-canvas"}
        style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 0, pointerEvents: "auto" }}
        dpr={pixelRatioFor(tier)}
        frameloop={paused || hidden || contextLost ? "demand" : "always"}
        gl={{
          antialias: tier !== "low",
          alpha: false,
          stencil: false,
          preserveDrawingBuffer: true,
          powerPreference: tier === "low" ? "low-power" : "high-performance",
        }}
        onCreated={({ gl }) => {
          prepareRenderer(gl);
          setCanvasEl(gl.domElement);
          setReady(true);
          dismissBoot();
        }}
      >
        <color attach="background" args={["#050811"]} />
        <fogExp2 attach="fog" args={["#050811", 0.036]} />
        <PerspectiveCamera makeDefault position={[0, 0, 7.6]} fov={40} near={0.1} far={120} />
        <WorldManager />
        <Grade />
      </Canvas>

      {contextLost ? (
        <div className="context-lost-banner" role="status" aria-live="polite">
          <span>GPU 渲染上下文已挂起，正在等待自动恢复</span>
          <button type="button" onClick={() => window.location.reload()}>
            立即重载
          </button>
        </div>
      ) : null}
    </>
  );
}

/**
 * 设定渲染器的胶片色调映射与曝光，确保高光泛光与暗部层次统一。
 */
function prepareRenderer(gl: WebGLRenderer): void {
  gl.toneMapping = ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.12;
}
