import { Canvas } from "@react-three/fiber";
import { PerspectiveCamera } from "@react-three/drei";
import { useEffect, useState } from "react";
import { ACESFilmicToneMapping, type WebGLRenderer } from "three";
import { advanceBoot, dismissBoot } from "../boot";
import { pixelRatioFor } from "../core/performance/tier";
import { registerStageVeilElement } from "../core/scroll/transitionSignal";
import { useNexusStore } from "../core/store/useNexusStore";
import { ExportBridge } from "./ExportBridge";
import { Grade } from "./post/Grade";
import { WarpRig3D } from "./WarpRig3D";
import { WorldManager } from "./WorldManager";

/**
 * 全站唯一的 WebGL 画布。支持画廊快照与原生 2K/4K/8K 分块超清导出，并监听上下文丢失自动恢复。
 */
export default function WorldCanvas() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const hidden = useNexusStore((state) => state.hidden);
  const [ready, setReady] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);

  useEffect(() => {
    advanceBoot(76, "初始化光学渲染管线");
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
          // 等待两个真实渲染帧，确保三维奇点核心与棚拍 IBL 已完成首次绘制再无缝揭幕
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              dismissBoot();
            });
          });
        }}
      >
        <color attach="background" args={["#04060b"]} />
        <fogExp2 attach="fog" args={["#04060b", 0.032]} />
        <PerspectiveCamera makeDefault position={[0, 0, 7.6]} fov={38} near={0.1} far={120} />
        <ExportBridge />
        <WorldManager />
        <WarpRig3D />
        <Grade />
      </Canvas>

      {/* 位于 WebGL 画布之上、文字 HUD 之下的零开销黑曜光学溶变幕：无缝衔接首屏↔二屏与二屏实景切换 */}
      <div className="stage-veil" ref={registerStageVeilElement} aria-hidden="true" />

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
 * 设定渲染器的胶片色调映射与克制曝光，让暗部黑曜材质深邃且高光如胶片般锐利。
 */
function prepareRenderer(gl: WebGLRenderer): void {
  gl.toneMapping = ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.04;
}
