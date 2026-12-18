/**
 * 从当前激活的 WebGL 画布捕获高质量缩略图，供画廊存档与下载使用。
 */
export function captureWorldCanvas(maxWidth = 768): string | null {
  const source = document.querySelector<HTMLCanvasElement>(".world-canvas canvas");
  if (!source || source.width === 0 || source.height === 0) return null;

  try {
    const ratio = source.height / source.width;
    const width = Math.min(maxWidth, source.width);
    const height = Math.max(1, Math.round(width * ratio));
    const buffer = document.createElement("canvas");
    buffer.width = width;
    buffer.height = height;

    const ctx = buffer.getContext("2d");
    if (!ctx) return source.toDataURL("image/jpeg", 0.88);

    ctx.fillStyle = "#050811";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return buffer.toDataURL("image/jpeg", 0.88);
  } catch {
    return null;
  }
}

/**
 * 触发浏览器下载画廊快照文件。
 */
export function downloadSnapshot(dataUrl: string, filename: string): void {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
