import { playHover, playTick, unlockSound } from "../../core/audio/sound";
import { useGalleryStore } from "../../core/gallery/galleryStore";
import { exitToWorld, toggleFullscreen } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import { Icon } from "./icons";

/**
 * 极简无框建筑级顶栏：左上开放式字标与呼吸帧率，中央香槟金光丝导航，右上悬浮透明图标行。
 */
export function TopBar() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const overlay = useNexusStore((state) => state.activeOverlay);
  const soundEnabled = useNexusStore((state) => state.soundEnabled);
  const fps = useNexusStore((state) => state.fps);
  const paused = useNexusStore((state) => state.paused);
  const toggleOverlay = useNexusStore((state) => state.toggleOverlay);
  const toggleSound = useNexusStore((state) => state.toggleSound);
  const galleryCount = useGalleryStore((state) => state.items.length);

  const worldActive = viewMode === "world" && overlay === "none";
  const labsActive = overlay === "labs" || viewMode === "lab";
  const galleryActive = overlay === "gallery";

  return (
    <header className="topbar">
      <div className="topbar-brand-group">
        <button
          className="brand"
          type="button"
          data-cursor="世界"
          onPointerEnter={playHover}
          onClick={exitToWorld}
        >
          <span className="brand-name">NEXUS</span>
        </button>
        <div className="telemetry-whisper" aria-label="系统实时状态">
          <i className={paused ? "status-dot is-paused" : "status-dot"} aria-hidden="true" />
          <span className="telemetry-fps">{fps} FPS</span>
        </div>
      </div>

      <nav className="nav-rail" aria-label="主导航">
        <button
          type="button"
          className="nav-link"
          data-cursor="世界"
          aria-pressed={worldActive}
          onPointerEnter={playHover}
          onClick={exitToWorld}
        >
          <span>世界</span>
        </button>
        <span className="nav-sep" aria-hidden="true" />
        <button
          type="button"
          className="nav-link"
          data-cursor="实验室"
          aria-pressed={labsActive}
          onPointerEnter={playHover}
          onClick={() => {
            toggleOverlay("labs");
            playTick("mid");
          }}
        >
          <span>实验室</span>
        </button>
        <span className="nav-sep" aria-hidden="true" />
        <button
          type="button"
          className="nav-link"
          data-cursor="画廊"
          aria-pressed={galleryActive}
          onPointerEnter={playHover}
          onClick={() => {
            toggleOverlay("gallery");
            playTick("mid");
          }}
        >
          <span>画廊</span>
          {galleryCount > 0 ? <span className="nav-count">{galleryCount}</span> : null}
        </button>
      </nav>

      <div className="topbar-tools">
        <button
          type="button"
          className={soundEnabled ? "icon-button is-active" : "icon-button"}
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
          className={overlay === "settings" ? "icon-button is-active" : "icon-button"}
          aria-label="设置"
          aria-pressed={overlay === "settings"}
          data-cursor="设置"
          onClick={() => {
            toggleOverlay("settings");
            playTick("mid");
          }}
        >
          <Icon name="settings" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="全屏"
          data-cursor="全屏"
          onClick={toggleFullscreen}
        >
          <Icon name="fullscreen" />
        </button>
      </div>
    </header>
  );
}
