import { type CSSProperties, useEffect, useRef } from "react";
import { useWarpStore } from "../../core/store/useWarpStore";

type WarpStar = {
  x: number;
  y: number;
  z: number;
  prevZ: number;
  hue: number;
};

/**
 * 60fps 真实星际超空间跃迁隧道：进入实验舱或切舱时启动径向星轨拉丝加速，待新舱首帧就绪后丝滑减速展开。
 */
export function WarpTransition() {
  const phase = useWarpStore((state) => state.phase);
  const direction = useWarpStore((state) => state.direction);
  const code = useWarpStore((state) => state.code);
  const label = useWarpStore((state) => state.label);
  const accent = useWarpStore((state) => state.accent);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(phase);
  const accentRef = useRef(accent);
  const directionRef = useRef(direction);

  phaseRef.current = phase;
  accentRef.current = accent;
  directionRef.current = direction;

  useEffect(() => {
    if (phase === "idle") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    // 初始化 240 条三维透视超空间星轨
    const count = 240;
    const stars: WarpStar[] = [];
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const spread = 0.14 + Math.pow(Math.random(), 0.72) * 1.15;
      const z = 0.15 + Math.random() * 1.65;
      stars.push({
        x: Math.cos(angle) * spread,
        y: Math.sin(angle) * spread,
        z,
        prevZ: z,
        hue: Math.random(),
      });
    }

    let raf = 0;
    let last = performance.now();
    let speed = 2.4;
    let veilAlpha = 0.62;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      const curPhase = phaseRef.current;
      const reverse = directionRef.current === "out";
      const targetSpeed = curPhase === "in" ? 5.6 : curPhase === "hold" ? 7.2 : 0.75;
      const targetVeil = curPhase === "in" ? 0.96 : curPhase === "hold" ? 0.98 : 0;

      speed += (targetSpeed - speed) * (1 - Math.exp(-9 * dt));
      veilAlpha += (targetVeil - veilAlpha) * (1 - Math.exp((curPhase === "out" ? -7.5 : -13) * dt));

      ctx.clearRect(0, 0, width, height);

      // 不透明深空黑曜底幕：完全阻挡场景卸载与编译瞬间，杜绝闪屏
      ctx.fillStyle = `rgba(4, 6, 11, ${Math.min(1, veilAlpha).toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;
      const focal = Math.min(width, height) * 0.62;

      // 中心超空间光学核心晕染
      const flare = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(width, height) * 0.44);
      const glowAlpha = Math.min(0.42, veilAlpha * 0.34);
      flare.addColorStop(0, `rgba(246, 230, 198, ${(glowAlpha * 1.15).toFixed(3)})`);
      flare.addColorStop(0.28, `rgba(232, 196, 142, ${(glowAlpha * 0.55).toFixed(3)})`);
      flare.addColorStop(0.62, `rgba(123, 120, 255, ${(glowAlpha * 0.22).toFixed(3)})`);
      flare.addColorStop(1, "rgba(4, 6, 11, 0)");
      ctx.fillStyle = flare;
      ctx.fillRect(0, 0, width, height);

      // 绘制高速星轨拉丝
      ctx.lineCap = "round";
      for (let i = 0; i < count; i += 1) {
        const s = stars[i];
        s.prevZ = s.z;
        s.z += (reverse ? 1 : -1) * speed * dt * 0.42;

        if (!reverse && s.z <= 0.06) {
          s.z = 1.75;
          s.prevZ = 1.78;
        } else if (reverse && s.z >= 1.8) {
          s.z = 0.08;
          s.prevZ = 0.06;
        }

        const sx = cx + (s.x / s.z) * focal;
        const sy = cy + (s.y / s.z) * focal;
        const streakTail = reverse ? Math.max(0.05, s.z - speed * 0.045) : s.z + speed * 0.055;
        const px = cx + (s.x / streakTail) * focal;
        const py = cy + (s.y / streakTail) * focal;

        const depthAlpha = Math.min(1, (1.8 - s.z) * 0.85) * veilAlpha;
        if (depthAlpha <= 0.02) continue;

        ctx.strokeStyle =
          s.hue < 0.45
            ? `rgba(232, 196, 142, ${(depthAlpha * 0.88).toFixed(3)})`
            : s.hue < 0.82
              ? `rgba(238, 243, 250, ${(depthAlpha * 0.92).toFixed(3)})`
              : `rgba(138, 134, 255, ${(depthAlpha * 0.72).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.7, (1.6 - s.z) * 1.35);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [phase !== "idle"]);

  if (phase === "idle") return null;

  const style = { "--warp-accent": accent } as CSSProperties;

  return (
    <div className={`warp-overlay is-${phase}`} style={style} aria-hidden="true">
      <canvas ref={canvasRef} className="warp-canvas" />
      <div className="warp-readout">
        <span className="warp-code">{code}</span>
        <strong>{label}</strong>
      </div>
    </div>
  );
}
