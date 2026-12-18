import { OverlayFrame } from "./OverlayFrame";

/**
 * 作品画廊的空状态。生成作品的保存会在几何实验室接入后写到这里。
 */
export function GalleryPanel() {
  return (
    <OverlayFrame id="gallery" kicker="档案" title="画廊">
      <div className="empty-state">
        <p>还没有作品</p>
        <span>实验室里生成的作品会留在这里。</span>
      </div>
    </OverlayFrame>
  );
}
