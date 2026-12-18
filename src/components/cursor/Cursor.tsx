import { useEffect, useState } from "react";
import { useReducedMotion } from "../../core/performance/PerformanceManager";

/**
 * 桌面细指针下的双层光标。输入和链接仍保留自己的点击区域，光标本身不挡操作。
 */
export function Cursor() {
  const reduced = useReducedMotion();
  const [enabled, setEnabled] = useState(false);
  const [point, setPoint] = useState({ x: 0, y: 0 });
  const [label, setLabel] = useState("");

  useEffect(() => {
    const media = window.matchMedia("(pointer: fine)");
    const apply = () => setEnabled(media.matches && !reduced);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [reduced]);

  useEffect(() => {
    document.body.classList.toggle("has-cursor", enabled);
    if (!enabled) return;

    const move = (event: PointerEvent) => setPoint({ x: event.clientX, y: event.clientY });
    const over = (event: PointerEvent) => {
      const hit = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-cursor]");
      setLabel(hit?.dataset.cursor ?? "");
    };
    window.addEventListener("pointermove", move);
    document.addEventListener("pointerover", over);
    return () => {
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerover", over);
      document.body.classList.remove("has-cursor");
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div className={`cursor${label ? " is-hot" : ""}`} style={{ transform: `translate3d(${point.x}px, ${point.y}px, 0)` }} aria-hidden="true">
      <span className="cursor-ring" />
      <span className="cursor-dot" />
      {label ? <span className="cursor-label">{label}</span> : null}
    </div>
  );
}
