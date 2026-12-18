/**
 * 视口四角的取景标记，用来标出主画布的观察窗口。
 */
export function Aperture() {
  return (
    <div className="aperture" aria-hidden="true">
      <i className="corner tl" />
      <i className="corner tr" />
      <i className="corner bl" />
      <i className="corner br" />
    </div>
  );
}
