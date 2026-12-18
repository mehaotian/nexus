import { playHover, playTick, unlockSound } from "../../core/audio/sound";
import { useGalleryStore } from "../../core/gallery/galleryStore";
import { exitToWorld, toggleFullscreen } from "../../core/shortcuts/useShortcuts";
import { useNexusStore } from "../../core/store/useNexusStore";
import type { QualityTier } from "../../types/nexus";
import { Icon } from "./icons";

const TIER_LABEL: Record<QualityTier, string> = { high: "高画质", medium: "中画质", low: "低画质" };

/**
 * 将渲染画质档位转换为紧凑中文标签。
 */
function formatTier(tier: QualityTier): string {
  return TIER_LABEL[tier];
}

/**
 * 左右非对称悬浮驾驶舱顶栏：左侧切角品牌与实时遥测胶囊，中央轨道切换舱，右侧功能微胶囊。
 */
export function TopBar() {
  const viewMode = useNexusStore((state) => state.viewMode);
  const overlay = useNexusStore((state) => state.activeOverlay);
  const soundEnabled = useNexusStore((state) => state.soundEnabled);
  const fps = useNexusStore((state) => state.fps);
  const tier = useNexusStore((state) => state.resolvedTier);
  const paused = useNexusStore((state) => state.paused);
  const toggleOverlay = useNexusStore((state) => state.toggleOverlay);
  const toggleSound = useNexusStore((state) => state.toggleSound);
  const galleryCount = useGalleryStore((state) => state.items.length);

  const worldActive = viewMode === "world" && overlay === "none";
  const labsActive = overlay === "labs" || viewMode === "lab";
  const galleryActive = overlay === "gallery";

  return (
    <header className="topbar">
      <div className="brand-pod">
        <button className="brand" type="button" data-cursor="世界" onPointerEnter={playHover} onClick={exitToWorld}>
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">NEXUS</span>
        </button>
        <span className="pod-divider" aria-hidden="true" />
        <div className="telemetry-chip" aria-label="系统实时状态">
          <i className={paused ? "status-dot is-paused" : "status-dot"} aria-hidden="true" />
          <span className="telemetry-fps">{fps} FPS</span>
          <span className="telemetry-sep" aria-hidden="true">/</span>
          <span className="telemetry-tier">{formatTier(tier)}</span>
        </div>
      </div>

      <nav className="orbit-dock" aria-label="主轨道导航">
        <button
          type="button"
          className="orbit-tab"
          data-cursor="世界"
          aria-pressed={worldActive}
          onPointerEnter={playHover}
          onClick={exitToWorld}
        >
          <span className="orbit-idx">01</span>
          <span>世界</span>
        </button>
        <button
          type="button"
          className="orbit-tab"
          data-cursor="实验室"
          aria-pressed={labsActive}
          onPointerEnter={playHover}
          onClick={() => {
            toggleOverlay("labs");
            playTick("mid");
          }}
        >
          <span className="orbit-idx">02</span>
          <span>实验室</span>
        </button>
        <button
          type="button"
          className="orbit-tab"
          data-cursor="画廊"
          aria-pressed={galleryActive}
          onPointerEnter={playHover}
          onClick={() => {
            toggleOverlay("gallery");
            playTick("mid");
          }}
        >
          <span className="orbit-idx">03</span>
          <span>画廊</span>
          {galleryCount > 0 ? <span className="orbit-badge">{galleryCount}</span> : null}
        </button>
      </nav>

      <div className="tools-pod">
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
