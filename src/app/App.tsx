import { lazy, Suspense } from "react";
import { Cursor } from "../components/cursor/Cursor";
import { LabOverlay } from "../components/labs/LabOverlay";
import { TopBar } from "../components/navigation/TopBar";
import { GalleryPanel } from "../components/panels/GalleryPanel";
import { HelpPanel } from "../components/panels/HelpPanel";
import { LabsDrawer } from "../components/panels/LabsDrawer";
import { SettingsPanel } from "../components/panels/SettingsPanel";
import { Aperture } from "../components/stage/Aperture";
import { DiscoveryIndex } from "../components/stage/DiscoveryIndex";
import { HeroStage } from "../components/stage/HeroStage";
import { WarpTransition } from "../components/stage/WarpTransition";
import { CanvasErrorBoundary } from "../world/CanvasErrorBoundary";
import { Providers } from "./Providers";

const WorldCanvas = lazy(() => import("../world/WorldCanvas"));

/**
 * 页面骨架。全局唯一三维画布被错误边界保护，空间跃迁光幕与悬浮驾驶舱 HUD 层叠其上。
 */
export function App() {
  return (
    <Providers>
      <CanvasErrorBoundary>
        <Suspense fallback={null}>
          <WorldCanvas />
        </Suspense>
      </CanvasErrorBoundary>
      <WarpTransition />
      <Aperture />
      <TopBar />
      <main>
        <HeroStage />
        <DiscoveryIndex />
      </main>
      <LabOverlay />
      <LabsDrawer />
      <GalleryPanel />
      <SettingsPanel />
      <HelpPanel />
      <Cursor />
    </Providers>
  );
}
