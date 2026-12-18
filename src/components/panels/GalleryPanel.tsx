import { OverlayFrame } from "./OverlayFrame";

/**
 * 作品画廊的空状态。生成作品的保存会在几何实验室接入后写到这里。
 */
export function GalleryPanel() {
  return (
    <OverlayFrame id="gallery" kicker="ARCHIVE" title="GALLERY">
      <div className="empty-state">
        <p>NO WORKS YET</p>
        <span>Pieces generated inside the labs will be kept here.</span>
      </div>
    </OverlayFrame>
  );
}
