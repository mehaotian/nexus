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

      <nav className="nav" aria-label="主导航">
        <button type="button" data-cursor="世界" onClick={exitToWorld}>世界</button>
        <button type="button" data-cursor="实验室" aria-pressed={overlay === "labs"} onClick={() => toggleOverlay("labs")}>
          实验室
        </button>
        <button type="button" data-cursor="画廊" aria-pressed={overlay === "gallery"} onClick={() => toggleOverlay("gallery")}>
          画廊
        </button>
      </nav>

      <div className="tools">
        <button
          type="button"
          className="icon-button"
          aria-label={soundEnabled ? "关闭声音" : "开启声音"}
          aria-pressed={soundEnabled}
          data-cursor="声音"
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
          aria-label="设置"
          aria-pressed={overlay === "settings"}
          data-cursor="设置"
          onClick={() => toggleOverlay("settings")}
        >
          <Icon name="settings" />
        </button>
        <button type="button" className="icon-button" aria-label="全屏" data-cursor="全屏" onClick={toggleFullscreen}>
          <Icon name="fullscreen" />
        </button>
      </div>
    </header>
  );
}
