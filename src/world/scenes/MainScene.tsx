/**
 * 主世界的基础灯光。空间核心和探索通道会挂在这组灯光里。
 */
export function MainScene() {
  return (
    <group>
      <ambientLight intensity={0.32} />
      <directionalLight color="#e7eef8" intensity={1.15} position={[4, 5.5, 6]} />
      <pointLight color="#5be8ce" intensity={4} distance={14} position={[-2.4, 0.4, 2]} />
    </group>
  );
}
