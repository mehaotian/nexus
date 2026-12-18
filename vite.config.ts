import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * 将大型三维与动效依赖拆分为可长期缓存的独立厂商块，减轻首屏主包体积并避免循环分块。
 */
function resolveManualChunk(id: string): string | undefined {
  if (!id.includes("node_modules")) return undefined;

  if (id.includes("/three/build/") || id.includes("/three/src/")) {
    return "vendor-three";
  }
  if (id.includes("/postprocessing/") || id.includes("/@react-three/postprocessing/")) {
    return "vendor-postfx";
  }
  if (
    id.includes("/@react-three/drei/") ||
    id.includes("/three-stdlib/") ||
    id.includes("/troika-") ||
    id.includes("/maath/") ||
    id.includes("/camera-controls/") ||
    id.includes("/meshline/")
  ) {
    return "vendor-drei";
  }
  if (id.includes("/@react-three/fiber/") || id.includes("/react-reconciler/") || id.includes("/its-fine/")) {
    return "vendor-r3f";
  }
  if (id.includes("/gsap/") || id.includes("/lenis/") || id.includes("/motion/") || id.includes("/motion-dom/")) {
    return "vendor-motion";
  }
  if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/scheduler/") || id.includes("/zustand/")) {
    return "vendor-react";
  }
  return undefined;
}

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 4731,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 4732,
    strictPort: true,
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks: resolveManualChunk,
      },
    },
  },
});
