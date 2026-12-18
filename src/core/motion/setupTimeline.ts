import gsap from "gsap";

/**
 * 创建空间叙事时间轴。GSAP 只服务镜头和场景，不改 UI 组件的样式。
 */
export function createSceneTimeline(): gsap.core.Timeline {
  return gsap.timeline({
    paused: true,
    defaults: { ease: "power2.inOut", duration: 1.1 },
  });
}
