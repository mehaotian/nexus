import { useFrame } from "@react-three/fiber";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import type { Group } from "three";
import {
  applyStageVeilOpacity,
  stageTransition,
} from "../core/scroll/transitionSignal";
import { reducedMotionNow, useNexusStore } from "../core/store/useNexusStore";
import { warpSignal } from "../core/store/useWarpStore";
import { getLoadedLabScene, LAB_LIST, LAB_REGISTRY, loadLabScene } from "../labs/registry";
import type { LabId } from "../types/nexus";
import { MainScene } from "./scenes/MainScene";

/**
 * 等待连续数个浏览器绘制帧，确保新实验室的着色器、FBO 与棚拍 IBL 完成首帧绘制后再揭开过渡幕。
 */
async function waitFrames(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/**
 * 以三次缓动在指定时长内平滑插值二屏实验室切换暗幕与景深微缩，随时支持被更新的点击票据中断接管。
 */
function tweenSwitchVeil(
  from: number,
  to: number,
  durationMs: number,
  isCurrent: () => boolean,
): Promise<boolean> {
  return new Promise((resolve) => {
    if (durationMs <= 0 || Math.abs(to - from) < 0.001) {
      if (isCurrent()) {
        stageTransition.switchVeil = to;
        stageTransition.sceneScale = 1 - to * 0.045;
        applyStageVeilOpacity();
      }
      resolve(isCurrent());
      return;
    }

    const start = performance.now();
    const tick = (now: number) => {
      if (!isCurrent()) {
        resolve(false);
        return;
      }
      const t = Math.min(1, (now - start) / durationMs);
      const eased = t * t * (3 - 2 * t);
      const val = from + (to - from) * eased;
      stageTransition.switchVeil = val;
      stageTransition.sceneScale = 1 - val * 0.045;
      applyStageVeilOpacity();
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        resolve(true);
      }
    };
    requestAnimationFrame(tick);
  });
}

/**
 * 在同一个 WebGL 画布里原子化调度三类真实三维舞台：
 * 1. 首屏（world 且未进入展厅）：渲染黑曜奇点核心 MainScene；
 * 2. 第二屏（world 且进入展厅）：通过单调递增票据 + 黑曜光学暗幕平滑过渡切换真实实验室，
 *    彻底杜绝连续快速点击时的旧场景卡死与硬切闪烁；
 * 3. 实验室模式（lab）：完整交互态实验室 + 空间跃迁物理动量衔接。
 */
export function WorldManager() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const activeLab = useNexusStore((state) => state.activeLab);
  const previewLab = useNexusStore((state) => state.previewLab);
  const inExhibition = useNexusStore((state) => state.inExhibition);
  const stageRef = useRef<Group | null>(null);

  // 当前在第二屏实际挂载渲染的实验室 ID，始终由单调票据原子推进，永不与最新点击错位或卡死
  const [displayedPreviewLab, setDisplayedPreviewLab] = useState<LabId>(previewLab);
  const [, setSceneVersion] = useState(0);
  const displayedPreviewRef = useRef<LabId>(previewLab);
  const switchTicketRef = useRef(0);

  // 首屏就绪后分批静默预热全部 6 个实验室模块（每个约 20KB），确保二屏任意切换零等待
  useEffect(() => {
    const timers: number[] = [];
    LAB_LIST.forEach((lab, idx) => {
      const id = window.setTimeout(() => {
        void loadLabScene(lab.id).catch(() => undefined);
      }, 450 + idx * 280);
      timers.push(id);
    });
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, []);

  // 第二屏实验室原子过渡调度：暗幕渐隐 -> 加载并切换 key -> 等待首帧画完 -> 暗幕揭幕
  useEffect(() => {
    // 离开第二屏（回到首屏或进入完整实验室）时立即重置切换暗幕并对齐目标状态
    if (viewMode !== "world" || !inExhibition) {
      switchTicketRef.current += 1;
      stageTransition.switchVeil = 0;
      stageTransition.sceneScale = 1;
      applyStageVeilOpacity();
      if (displayedPreviewRef.current !== previewLab) {
        displayedPreviewRef.current = previewLab;
        setDisplayedPreviewLab(previewLab);
      }
      return;
    }

    const ticket = ++switchTicketRef.current;
    const isCurrent = () => switchTicketRef.current === ticket;
    const needSwitch = displayedPreviewRef.current !== previewLab;
    const alreadyCached = Boolean(getLoadedLabScene(previewLab));

    // 若已显示目标实验室且已加载，只需确保暗幕归零
    if (!needSwitch && alreadyCached) {
      if (stageTransition.switchVeil > 0.001) {
        void tweenSwitchVeil(stageTransition.switchVeil, 0, reducedMotionNow() ? 0 : 180, isCurrent);
      }
      return;
    }

    const runSwitch = async () => {
      const reduce = reducedMotionNow();
      const loadPromise = loadLabScene(previewLab).catch(() => undefined);

      // 阶段 1：平滑拉上黑曜光学暗幕（可从上一次被打断的半透明位置无缝续接）
      const fadeOutMs = reduce ? 0 : Math.max(70, Math.round((1 - stageTransition.switchVeil) * 155));
      const [fadeOk] = await Promise.all([
        tweenSwitchVeil(stageTransition.switchVeil, 1, fadeOutMs, isCurrent),
        loadPromise,
      ]);
      if (!fadeOk || !isCurrent()) return;

      // 阶段 2：在全黑曜暗幕遮蔽下原子切换目标实验室，等待 1 帧完成着色器/FBO/IBL 首帧绘制
      displayedPreviewRef.current = previewLab;
      setDisplayedPreviewLab(previewLab);
      setSceneVersion((v) => v + 1);
      await waitFrames(1);
      if (!isCurrent()) return;

      // 阶段 3：平滑揭幕，新真实实验室伴随细腻景深呼吸浮现
      await tweenSwitchVeil(1, 0, reduce ? 0 : 230, isCurrent);
    };

    void runSwitch();
    return () => {
      switchTicketRef.current += 1;
    };
  }, [inExhibition, previewLab, viewMode]);

  const targetLabId: LabId | null =
    viewMode === "lab"
      ? activeLab
      : inExhibition
        ? displayedPreviewLab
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
      // 非空间跃迁态下叠加二屏滚动与切舱时的细腻景深缩放呼吸
      const scrollScale = 1 - stageTransition.scrollVeil * 0.055;
      const targetScale = Math.min(scrollScale, stageTransition.sceneScale);
      if (
        group.position.z !== 0 ||
        Math.abs(group.scale.x - targetScale) > 0.0005 ||
        group.rotation.y !== 0 ||
        group.rotation.z !== 0
      ) {
        group.position.set(0, 0, 0);
        group.scale.setScalar(targetScale);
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
      {!Scene || !targetLabId ? (
        <MainScene key="main-world" />
      ) : (
        <Suspense fallback={null}>
          <Scene key={targetLabId} />
        </Suspense>
      )}
    </group>
  );
}
