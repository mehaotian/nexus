import { playTick, unlockSound } from "../../core/audio/sound";
import { exitToWorld, toggleFullscreen } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { Icon } from "./icons";

/**
 * 顶部导航。每个按钮都改变真实状态：世界、目录、画廊、声音、设置和全屏。
 */
export function TopBar() {
  const overlay = useNexusStore((state) => state.activeOverlay);
  const soundEnabled = useNexusStore((state) => state.soundEnabled);
  const toggleOverlay = useNexusStore((state) => state.toggleOverlay);
  const toggleSound = useNexusStore((state) => state.toggleSound);

  return (
    <header className="topbar">
      <button className="brand" type="button" onClick={exitToWorld}>
        <span className="brand-mark" />
        <span>NEXUS</span>
      </button>

      <nav className="nav" aria-label="Primary">
        <button type="button" data-cursor="WORLD" onClick={exitToWorld}>WORLD</button>
        <button type="button" data-cursor="LABS" aria-pressed={overlay === "labs"} onClick={() => toggleOverlay("labs")}>
          LABS
        </button>
        <button type="button" data-cursor="GALLERY" aria-pressed={overlay === "gallery"} onClick={() => toggleOverlay("gallery")}>
          GALLERY
        </button>
      </nav>

      <div className="tools">
        <button
          type="button"
          className="icon-button"
          aria-label={soundEnabled ? "Mute sound" : "Enable sound"}
          aria-pressed={soundEnabled}
          data-cursor="SOUND"
          onClick={() => {
            if (!soundEnabled) unlockSound();
            toggleSound();
            playTick("mid");
          }}
        >
          <Icon name={soundEnabled ? "sound" : "mute"} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Settings"
          aria-pressed={overlay === "settings"}
          data-cursor="SETTINGS"
          onClick={() => toggleOverlay("settings")}
        >
          <Icon name="settings" />
        </button>
        <button type="button" className="icon-button" aria-label="Fullscreen" data-cursor="FULLSCREEN" onClick={toggleFullscreen}>
          <Icon name="fullscreen" />
        </button>
      </div>
    </header>
  );
}
