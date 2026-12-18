import { useFrame } from "@react-three/fiber";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import type { Group } from "three";
import { useNexusStore } from "../core/store/useNexusStore";
import { warpSignal } from "../core/store/useWarpStore";
import { getLoadedLabScene, LAB_REGISTRY, loadLabScene } from "../labs/registry";
import type { LabId } from "../types/nexus";
import { MainScene } from "./scenes/MainScene";

/**
 * 在同一个 WebGL 画布里调度三类真实三维舞台：
 * 1. 首屏（world 且未进入展厅）：渲染黑曜奇点核心 MainScene；
 * 2. 第二屏（world 且进入展厅）：全屏实时渲染用户当前选中的真实实验室引擎（所见即所得，零假缩略图）；
 * 3. 实验室模式（lab）：完整交互态实验室 + 空间跃迁物理动量衔接。
 */
export function WorldManager() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const activeLab = useNexusStore((state) => state.activeLab);
  const previewLab = useNexusStore((state) => state.previewLab);
  const inExhibition = useNexusStore((state) => state.inExhibition);
  const stageRef = useRef<Group | null>(null);

  // 已确认加载完成可供无缝同步切换的预览实验室，避免切展品时出现黑屏空帧
  const [readyPreviewLab, setReadyPreviewLab] = useState<LabId | null>(() =>
    getLoadedLabScene(previewLab) ? previewLab : null,
  );

  // 首屏就绪后静默预热默认展示的 01 粒子宇宙，确保首次滚入第二屏零等待直出
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLabScene("particle")
        .then(() => {
          setReadyPreviewLab((prev) => prev ?? "particle");
        })
        .catch(() => undefined);
    }, 450);
    return () => window.clearTimeout(timer);
  }, []);

  // 当第二屏选中实验室变化时，若尚未缓存则保留当前实景直至新场景加载完再瞬切
  useEffect(() => {
    if (!inExhibition && viewMode === "world") return;
    const target = viewMode === "lab" ? activeLab : previewLab;
    if (!target) return;

    if (getLoadedLabScene(target)) {
      if (viewMode === "world") setReadyPreviewLab(target);
      return;
    }

    let cancelled = false;
    void loadLabScene(target)
      .then(() => {
        if (!cancelled && viewMode === "world") {
          setReadyPreviewLab(target);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeLab, inExhibition, previewLab, viewMode]);

  const targetLabId: LabId | null =
    viewMode === "lab"
      ? activeLab
      : inExhibition
        ? (getLoadedLabScene(previewLab) ? previewLab : readyPreviewLab ?? previewLab)
        : null;

  const syncScene = targetLabId ? getLoadedLabScene(targetLabId) : null;

  const lazyScene = useMemo(() => {
    if (!targetLabId || syncScene) return null;
    return lazy(LAB_REGISTRY[targetLabId].loadScene) as ComponentType;
  }, [syncScene, targetLabId]);

  const Scene = syncScene ?? lazyScene;

  useFrame(() => {
    const group = stageRef.current;
    if (!group) return;

    const e = warpSignal.energy;
    if (e < 0.002 || warpSignal.stage === 0) {
      if (
        group.position.z !== 0 ||
        group.scale.x !== 1 ||
        group.rotation.y !== 0 ||
        group.rotation.z !== 0
      ) {
        group.position.set(0, 0, 0);
        group.scale.setScalar(1);
        group.rotation.set(0, 0, 0);
      }
      return;
    }

    const pullBack = warpSignal.direction === "out";
    if (warpSignal.stage < 0) {
      // 离场推进：幅度克制在镜头前方安全景深内，让旧实体在融化进光斑前始终清晰可见
      const curve = Math.pow(e, 1.4);
      const zShift = pullBack ? -curve * 2.2 : curve * 1.9;
      const scale = pullBack ? Math.max(0.76, 1 - curve * 0.22) : 1 + curve * 0.28;
      const rotY = (pullBack ? -1 : 1) * curve * 0.24;
      const rotZ = (pullBack ? -1 : 1) * curve * 0.06;
      group.position.set(0, 0, zShift);
      group.scale.setScalar(scale);
      group.rotation.set(0, rotY, rotZ);
    } else {
      // 着陆接力：与离场旋转惯性顺向衔接，目标实体从深空柔和减速落位到正中焦点
      const curve = Math.pow(e, 1.35);
      const zShift = pullBack ? curve * 1.8 : -curve * 3.1;
      const scale = pullBack ? 1 + curve * 0.22 : Math.max(0.74, 1 - curve * 0.26);
      const rotY = (pullBack ? 1 : -1) * curve * 0.24;
      const rotZ = (pullBack ? 1 : -1) * curve * 0.05;
      group.position.set(0, 0, zShift);
      group.scale.setScalar(scale);
      group.rotation.set(0, rotY, rotZ);
    }
  });

  return (
    <group ref={stageRef}>
      {!Scene ? (
        <MainScene />
      ) : (
        <Suspense fallback={null}>
          <Scene />
        </Suspense>
      )}
    </group>
  );
}
