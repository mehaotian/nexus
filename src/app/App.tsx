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
import { WorldCanvas } from "../world/WorldCanvas";
import { Providers } from "./Providers";

/**
 * 页面骨架。画布只有一个，界面层叠在它上面。
 */
export function App() {
  return (
    <Providers>
      <WorldCanvas />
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
