import { type Camera, PerspectiveCamera, type Scene, Vector2, type WebGLRenderer } from "three";

export type ExportPreset = "2k" | "4k" | "8k";

export type ExportSpec = {
  id: ExportPreset;
  label: string;
  width: number;
  height: number;
};

export const EXPORT_SPECS: Record<ExportPreset, ExportSpec> = {
  "2k": { id: "2k", label: "2K", width: 2560, height: 1440 },
  "4k": { id: "4k", label: "4K", width: 3840, height: 2160 },
  "8k": { id: "8k", label: "8K", width: 7680, height: 4320 },
};

type RendererBinding = {
  gl: WebGLRenderer;
  scene: Scene;
  camera: Camera;
};

export type ExportProgressCallback = (percent: number, stageText: string) => void;

let binding: RendererBinding | null = null;
let exporting = false;

/**
 * 绑定当前全局 Three.js 渲染上下文，供画廊 2K / 4K / 8K 无缝单通道超清下载使用。
 */
export function registerExportBinding(next: RendererBinding | null): void {
  binding = next;
}

/**
 * 返回当前是否正在进行超清渲染任务。
 */
export function isUltraExporting(): boolean {
  return exporting;
}

/**
 * 把离屏画布异步编码为无损 PNG Blob，避免 8K 图像超出 dataURL 长度限制。
 */
function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNG 编码失败"));
      },
      "image/png",
    );
  });
}

/**
 * 触发浏览器下载无损 PNG 并在随后释放 Blob URL。
 */
function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * 等待一帧刷新，保证进度文案先绘制到屏幕上再执行同步 WebGL 大图绘制。
 */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * 单通道整帧无缝超清渲染：一次性渲染完整 2K (2560×1440)、4K (3840×2160) 或 8K (7680×4320) 缓冲，
 * 彻底消除分块拼接造成的粒子裁切与着色器剪切痕迹。
 */
export async function renderUltraHdPng(
  preset: ExportPreset,
  filenamePrefix: string,
  onProgress?: ExportProgressCallback,
  download = true,
): Promise<{ width: number; height: number; bytes: number }> {
  if (!binding) throw new Error("三维渲染器尚未就绪");
  if (exporting) throw new Error("已有超清导出任务正在执行");

  const { gl, scene, camera } = binding;
  const spec = EXPORT_SPECS[preset];
  const fullW = spec.width;
  const fullH = spec.height;

  const origSize = new Vector2();
  gl.getSize(origSize);
  const origDpr = gl.getPixelRatio();
  const isPerspective = camera instanceof PerspectiveCamera;
  const origAspect = isPerspective ? camera.aspect : 16 / 9;

  // 在 GPU 允许的最大单帧缓冲与视口范围内一次性完整绘制（Apple Silicon 支持 16384，无头 Chrome 支持 8192）
  const rawGl = gl.getContext();
  const maxRb = Number(rawGl.getParameter(rawGl.MAX_RENDERBUFFER_SIZE)) || 4096;
  const maxVp = rawGl.getParameter(rawGl.MAX_VIEWPORT_DIMS) as Int32Array | number[] | null;
  const maxVpW = maxVp && maxVp.length >= 2 ? Math.min(Number(maxVp[0]), Number(maxVp[1])) : 4096;
  const maxRenderBuf = Math.min(maxRb, maxVpW, gl.capabilities.maxTextureSize || 4096);
  const renderW = Math.min(fullW, maxRenderBuf);
  const renderH = Math.max(1, Math.round((renderW * fullH) / fullW));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = fullW;
  outCanvas.height = fullH;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) throw new Error("无法创建超清导出画布");

  exporting = true;
  onProgress?.(20, `正在初始化 ${spec.label} (${fullW}×${fullH}) 无缝缓冲…`);
  await nextFrame();

  try {
    // 将像素比按目标高度比例放大，使粒子着色器的 uPixelRatio / gl_PointSize 同步等比清晰缩放
    const ratioBoost = Math.max(1, Math.min(4, renderH / Math.max(360, origSize.y)));
    const logicalW = Math.max(1, Math.round(renderW / ratioBoost));
    const logicalH = Math.max(1, Math.round(renderH / ratioBoost));

    gl.setPixelRatio(renderW / logicalW);
    gl.setSize(logicalW, logicalH, false);

    if (isPerspective) {
      camera.clearViewOffset();
      camera.aspect = fullW / fullH;
      camera.updateProjectionMatrix();
    }

    onProgress?.(55, `正在单通道渲染 ${spec.label} 原生画面…`);
    await nextFrame();

    // 整帧一次性渲染，零拼缝、零裁切
    gl.render(scene, camera);

    ctx.fillStyle = "#04060b";
    ctx.fillRect(0, 0, fullW, fullH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(gl.domElement, 0, 0, fullW, fullH);

    onProgress?.(85, `正在无损编码 ${spec.label} PNG 文件…`);
    await nextFrame();

    const blob = await canvasToPngBlob(outCanvas);
    if (download) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      triggerBlobDownload(blob, `${filenamePrefix}-${spec.label}-${fullW}x${fullH}-${stamp}.png`);
    }
    onProgress?.(100, `已完成 ${spec.label} 无损导出`);
    return { width: fullW, height: fullH, bytes: blob.size };
  } finally {
    if (isPerspective) {
      camera.clearViewOffset();
      camera.aspect = origAspect;
      camera.updateProjectionMatrix();
    }
    gl.setPixelRatio(origDpr);
    gl.setSize(origSize.x, origSize.y, false);
    gl.render(scene, camera);
    exporting = false;
  }
}
