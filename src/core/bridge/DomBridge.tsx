import { useEffect } from "react";
import { LAB_REGISTRY } from "../../labs/registry";
import { useReducedMotion } from "../performance/PerformanceManager";
import { useNexusStore } from "../store/useNexusStore";

/**
 * 把全局状态同步到文档节点，主世界采用香槟金主题色，进入实验舱后切换为实验专属色。
 */
export function DomBridge() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const activeLab = useNexusStore((state) => state.activeLab);
  const overlay = useNexusStore((state) => state.activeOverlay);
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const reduced = useReducedMotion();

  useEffect(() => {
    const accent = activeLab ? LAB_REGISTRY[activeLab].accent : "#E8C48E";
    document.documentElement.style.setProperty("--nx-accent", accent);
    document.body.dataset.view = viewMode;
    document.body.dataset.scene = activeLab ?? "world";
    document.body.dataset.overlay = overlay;
    document.body.dataset.tier = tier;
    document.body.dataset.paused = String(paused);
    document.body.classList.toggle("is-reduced", reduced);
    document.body.classList.toggle("is-locked", viewMode === "lab" || overlay !== "none");
  }, [activeLab, overlay, paused, reduced, tier, viewMode]);

  return null;
}
