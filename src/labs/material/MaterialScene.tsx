import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  Mesh,
  PointLight,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { playTick } from "../../core/audio/sound";
import { useReducedMotion } from "../../core/performance/PerformanceManager";
import { useNexusStore } from "../../core/store/useNexusStore";
import { LabCameraRig } from "../shared/LabCameraRig";
import {
  createDichroicCrystalMaterial,
  createKintsugiObsidianMaterial,
  createLiquidMercuryMaterial,
  createOpticalRippleMaterial,
  createOpticalUniforms,
} from "./materialShaders";

/**
 * 05 材质实验室：高端徕卡/苹果工业设计级暗房光学工作室。
 * 以高细分有机液态雕刻光学晶核取代粗糙扭结，搭配纯棚拍柔光灯箱反射、指针牵引微光刃与暗面黑曜展台。
 */
export default function MaterialScene() {
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const mode = useNexusStore((state) => state.labModes.material);
  const params = useNexusStore((state) => state.labParams.material);
  const labPulse = useNexusStore((state) => state.labPulse);
  const reduced = useReducedMotion();

  const heroRef = useRef<Mesh | null>(null);
  const pearlARef = useRef<Group | null>(null);
  const pearlBRef = useRef<Group | null>(null);
  const keyBladeRef = useRef<Group | null>(null);
  const fillBladeRef = useRef<Group | null>(null);
  const keyLightRef = useRef<PointLight | null>(null);
  const fillLightRef = useRef<PointLight | null>(null);
  const rippleRef = useRef<Mesh | null>(null);
  const plinthRingRef = useRef<Mesh | null>(null);

  const clockRef = useRef(0);
  const pulseActiveRef = useRef(false);
  const pulseProgressRef = useRef(1);
  const lastPulseRef = useRef(labPulse);

  const pointerSmoothRef = useRef({ x: 0.22, y: 0.14 });
  const lightPos0Ref = useRef(new Vector3(3.1, 1.3, 2.5));
  const lightPos1Ref = useRef(new Vector3(-2.8, -0.9, 2.1));

  // 高细分平滑索引球体光学晶核（完全平滑连续法线，零三角棱面锯齿）
  const geometries = useMemo(() => {
    const segs = tier === "high" ? 160 : tier === "medium" ? 128 : 96;
    return {
      hero: new SphereGeometry(1.16, segs, segs),
      pearl: new SphereGeometry(1, 56, 56),
      pearlHalo: new TorusGeometry(1.42, 0.02, 12, 72),
      ripple: new SphereGeometry(1, 48, 48),
    };
  }, [tier]);

  const materials = useMemo(() => {
    const opticalUniforms = createOpticalUniforms();
    const dichroic = createDichroicCrystalMaterial(opticalUniforms);
    const obsidian = createKintsugiObsidianMaterial(opticalUniforms);
    const mercuryMat = createLiquidMercuryMaterial(opticalUniforms);
    const ripple = createOpticalRippleMaterial();
    return {
      opticalUniforms,
      dichroic,
      obsidian,
      mercuryMat,
      rippleMat: ripple.material,
      rippleUniforms: ripple.uniforms,
    };
  }, []);

  useEffect(() => {
    return () => {
      geometries.hero.dispose();
      geometries.pearl.dispose();
      geometries.pearlHalo.dispose();
      geometries.ripple.dispose();
    };
  }, [geometries]);

  useEffect(() => {
    return () => {
      materials.dichroic.dispose();
      materials.obsidian.dispose();
      materials.mercuryMat.dispose();
      materials.rippleMat.dispose();
    };
  }, [materials]);

  const triggerScan = useCallback(() => {
    pulseActiveRef.current = true;
    pulseProgressRef.current = 0;
    playTick("high");
  }, []);

  useEffect(() => {
    if (labPulse !== lastPulseRef.current) {
      lastPulseRef.current = labPulse;
      triggerScan();
    }
  }, [labPulse, triggerScan]);

  const handleClick = useCallback(
    (event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      if (event.delta > 6) return;
      triggerScan();
    },
    [triggerScan],
  );

  const activeMaterial =
    mode === 1 ? materials.mercuryMat : mode === 2 ? materials.obsidian : materials.dichroic;

  const bladeTone = useMemo(() => {
    if (mode === 1) return { key: new Color(1.75, 1.85, 2.0), fill: new Color(1.65, 1.4, 1.0), keyHex: "#eef6ff", fillHex: "#f0c888" };
    if (mode === 2) return { key: new Color(1.9, 1.5, 0.92), fill: new Color(1.05, 0.95, 1.9), keyHex: "#f2ca8a", fillHex: "#8c86ff" };
    return { key: new Color(1.6, 1.95, 2.0), fill: new Color(1.85, 1.55, 1.1), keyHex: "#dceeff", fillHex: "#e8c48e" };
  }, [mode]);

  useEffect(() => {
    materials.rippleUniforms.uColor.value.set(bladeTone.fillHex);
  }, [bladeTone.fillHex, materials]);

  useFrame((state, rawDelta) => {
    if (paused) return;
    const dt = Math.min(rawDelta, 0.05);
    const intensity = params.intensity / 100;
    const speed = params.speed / 100;
    const detail = params.detail / 100;
    const motion = reduced ? 0.25 : 1.0;

    clockRef.current += dt * (0.3 + speed * 1.25) * motion;
    const t = clockRef.current;

    const lerpA = 1 - Math.exp(-dt * (reduced ? 3.5 : 8.0));
    pointerSmoothRef.current.x += (state.pointer.x - pointerSmoothRef.current.x) * lerpA;
    pointerSmoothRef.current.y += (state.pointer.y - pointerSmoothRef.current.y) * lerpA;
    const px = pointerSmoothRef.current.x;
    const py = pointerSmoothRef.current.y;

    // 主悬停光学微刃灯：严格随指针在球面轨迹上优雅滑行，实时扫过材质表面拉出流动镜面高光
    const keyTheta = Math.PI * 0.42 + px * 1.45 + Math.sin(t * 0.3) * 0.18;
    const keyPhi = 0.28 + py * 0.72;
    const keyR = 3.15;
    lightPos0Ref.current.set(
      Math.cos(keyTheta) * Math.cos(keyPhi) * keyR,
      Math.sin(keyPhi) * keyR,
      Math.sin(keyTheta) * Math.cos(keyPhi) * keyR,
    );
    if (keyBladeRef.current) {
      keyBladeRef.current.position.copy(lightPos0Ref.current);
      keyBladeRef.current.lookAt(0, 0, 0);
    }

    // 副悬停暖金补光刃：低速反向环绕形成冷暖双重金属高光
    const fillTheta = -t * 0.55 + 2.6;
    const fillR = 3.42;
    lightPos1Ref.current.set(
      Math.cos(fillTheta) * fillR,
      Math.sin(t * 0.45) * 1.15,
      Math.sin(fillTheta) * fillR,
    );
    if (fillBladeRef.current) {
      fillBladeRef.current.position.copy(lightPos1Ref.current);
      fillBladeRef.current.lookAt(0, 0, 0);
    }

    let pulseStrength = 0;
    if (pulseActiveRef.current) {
      pulseProgressRef.current += dt * (reduced ? 0.55 : 0.95);
      if (pulseProgressRef.current >= 1) {
        pulseProgressRef.current = 1;
        pulseActiveRef.current = false;
      } else {
        pulseStrength = Math.sin(pulseProgressRef.current * Math.PI);
      }
    }

    // 同步光学材质 Uniforms（三种光学管线共享实时光照与脉动参数）
    const u = materials.opticalUniforms;
    u.uTime.value = t;
    u.uIntensity.value = intensity;
    u.uDetail.value = detail;
    u.uPulseProgress.value = pulseProgressRef.current;
    u.uPulseStrength.value = pulseStrength;
    u.uLightPos0.value.copy(lightPos0Ref.current);
    u.uLightPos1.value.copy(lightPos1Ref.current);

    if (heroRef.current) {
      heroRef.current.rotation.y = t * 0.26 + px * 0.24;
      heroRef.current.rotation.x = Math.sin(t * 0.24) * 0.14 - py * 0.16;
      heroRef.current.position.y = Math.sin(t * 0.8) * 0.06 * motion;
    }

    // 两枚极简校准参考珠沿克制倾角缓慢公转
    if (pearlARef.current) {
      const a = t * 0.48 + 0.5;
      pearlARef.current.position.set(Math.cos(a) * 2.52, Math.sin(a * 1.2) * 0.58 + 0.25, Math.sin(a) * 2.52);
      pearlARef.current.rotation.y = t * 0.7;
    }
    if (pearlBRef.current) {
      const b = -t * 0.38 + 3.4;
      pearlBRef.current.position.set(Math.cos(b) * 2.74, Math.cos(b * 1.1) * 0.62 - 0.22, Math.sin(b) * 2.74);
      pearlBRef.current.rotation.y = -t * 0.6;
    }

    if (keyLightRef.current) keyLightRef.current.intensity = 6.2 + intensity * 4.2 + pulseStrength * 4.8;
    if (fillLightRef.current) fillLightRef.current.intensity = 4.6 + intensity * 3.2 + pulseStrength * 3.6;

    if (rippleRef.current) {
      rippleRef.current.visible = pulseStrength > 0.005;
      rippleRef.current.scale.setScalar(1.35 + pulseProgressRef.current * 2.9);
      materials.rippleUniforms.uStrength.value = pulseStrength;
    }

    if (plinthRingRef.current) {
      plinthRingRef.current.rotation.z = -t * 0.1;
    }
  });

  return (
    <group>
      <LabCameraRig
        position={[0, 0.2, 6.2]}
        minDistance={3.2}
        maxDistance={11.0}
        autoRotate
        autoRotateSpeed={0.28}
      />

      {/* 高端工业设计摄影棚 360° 渐变柔光穹顶（连续平滑棚拍渐变反射，让液态水银与二向色呈现丝绒级流动光带） */}
      <Environment resolution={tier === "low" ? 128 : 256} frames={1} environmentIntensity={1.25}>
        {/* 柔和连续全景暗蓝银棚拍底色，消除生硬黑洞反射 */}
        <Lightformer form="ring" intensity={0.75} color="#283554" position={[0, 0, 0]} scale={22} />
        <Lightformer form="rect" intensity={0.9} color="#1e2742" position={[0, 0, -9]} scale={[24, 18, 1]} />
        <Lightformer form="rect" intensity={0.85} color="#252e4a" position={[0, 0, 9]} rotation={[0, Math.PI, 0]} scale={[24, 18, 1]} />
        {/* 顶部宽幅柔光灯箱 */}
        <Lightformer form="rect" intensity={3.2} color="#F4F8FF" position={[0, 7.2, 1.5]} rotation={[Math.PI / 2, 0, 0]} scale={[14, 4.5, 1]} />
        {/* 右侧香槟暖金长弧柔光板 */}
        <Lightformer form="rect" intensity={3.6} color="#F4CC8E" position={[7.5, 1.6, 2.8]} rotation={[0, -Math.PI / 2.3, 0.14]} scale={[11, 3.6, 1]} />
        {/* 左侧冷铂银竖向轮廓灯箱 */}
        <Lightformer form="rect" intensity={2.4} color="#C8DEFF" position={[-7.5, 1.0, 2.0]} rotation={[0, Math.PI / 2.3, -0.1]} scale={[3.4, 12, 1]} />
        {/* 后侧深靛紫环形轮廓光 */}
        <Lightformer form="ring" intensity={2.0} color="#7874FF" position={[-2.2, 2.2, -7.8]} rotation={[0.16, 0.28, 0]} scale={8.5} />
        {/* 底部暖金漫反射补光 */}
        <Lightformer form="rect" intensity={1.45} color="#D8A662" position={[0, -6.2, 1.0]} rotation={[-Math.PI / 2, 0, 0]} scale={[12, 4.2, 1]} />
      </Environment>

      <ambientLight intensity={0.14} color="#9bb2d4" />
      <directionalLight position={[2.2, 6.8, 4.0]} intensity={1.15} color="#eff6ff" />

      {/* 中央高细分液态雕刻光学主晶核 */}
      <mesh
        ref={heroRef}
        geometry={geometries.hero}
        material={activeMaterial}
        onClick={handleClick}
      />

      {/* 两枚极简校准参考珠 */}
      <group ref={pearlARef}>
        <mesh geometry={geometries.pearl} material={activeMaterial} scale={0.24} onClick={handleClick} />
        <mesh geometry={geometries.pearlHalo} scale={0.24} rotation={[Math.PI / 2.3, 0.25, 0]}>
          <meshStandardMaterial color="#e8c48e" metalness={0.95} roughness={0.2} />
        </mesh>
      </group>
      <group ref={pearlBRef}>
        <mesh geometry={geometries.pearl} material={activeMaterial} scale={0.18} onClick={handleClick} />
        <mesh geometry={geometries.pearlHalo} scale={0.18} rotation={[Math.PI / 2.1, -0.4, 0]}>
          <meshStandardMaterial color="#a8bcd8" metalness={0.95} roughness={0.22} />
        </mesh>
      </group>

      {/* 指针牵引主悬停微光节点（克制光珠+发丝级光环，不遮挡视野与顶栏） */}
      <group ref={keyBladeRef}>
        <mesh>
          <sphereGeometry args={[0.048, 24, 24]} />
          <meshBasicMaterial color={bladeTone.key} toneMapped={false} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.13, 0.006, 10, 48]} />
          <meshStandardMaterial color="#e8c48e" metalness={0.96} roughness={0.18} />
        </mesh>
        <pointLight ref={keyLightRef} color={bladeTone.keyHex} intensity={7.5} distance={13} decay={1.8} />
      </group>

      {/* 副悬停暖金补光节点 */}
      <group ref={fillBladeRef}>
        <mesh>
          <sphereGeometry args={[0.036, 20, 20]} />
          <meshBasicMaterial color={bladeTone.fill} toneMapped={false} />
        </mesh>
        <pointLight ref={fillLightRef} color={bladeTone.fillHex} intensity={5.2} distance={12} decay={1.8} />
      </group>

      {/* 光场扫描脉冲极薄涟漪壳 */}
      <mesh ref={rippleRef} geometry={geometries.ripple} material={materials.rippleMat} visible={false} />

      {/* 极暗黑曜光学展台与发丝级香槟金校准环 */}
      <group position={[0, -2.08, 0]}>
        <mesh ref={plinthRingRef} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.92, 1.936, 128]} />
          <meshBasicMaterial
            color="#e8c48e"
            transparent
            opacity={0.32}
            side={DoubleSide}
            blending={AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
          <circleGeometry args={[3.2, 72]} />
          <meshStandardMaterial color="#040509" metalness={0.75} roughness={0.55} transparent opacity={0.58} />
        </mesh>
      </group>
    </group>
  );
}
