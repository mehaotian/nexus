import { type Camera, PerspectiveCamera, type Scene, Vector2, type WebGLRenderer } from "three";

export type ExportPreset = "2k" | "4k" | "8k";

export type ExportSpec = {
  id: ExportPreset;
  label: string;
  width: number;
  height: number;
  /** 单边分块数，确保 4K/8K 在任意显卡与显存上限下都不爆缓冲 */
  tiles: number;
};

export const EXPORT_SPECS: Record<ExportPreset, ExportSpec> = {
  "2k": { id: "2k", label: "2K", width: 2560, height: 1440, tiles: 2 },
  "4k": { id: "4k", label: "4K", width: 3840, height: 2160, tiles: 2 },
  "8k": { id: "8k", label: "8K", width: 7680, height: 4320, tiles: 4 },
};

type RendererBinding = {
  gl: WebGLRenderer;
  scene: Scene;
  camera: Camera;
};

export type ExportProgressCallback = (done: number, total: number) => void;

let binding: RendererBinding | null = null;
let exporting = false;

/**
 * 绑定当前全局 Three.js 渲染上下文，供 2K / 4K / 8K 超清导出引擎直接调度。
 */
export function registerExportBinding(next: RendererBinding | null): void {
  binding = next;
}

/**
 * 返回当前是否正在进行超清导出任务。
 */
export function isUltraExporting(): boolean {
  return exporting;
}

/**
 * 把 offscreen Canvas 异步编码为无损 PNG Blob，避免 8K 图像触发 dataURL 长度上限。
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
 * 触发浏览器下载 Blob 文件并在短延迟后释放对象 URL。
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
 * 等待一帧微调度，让界面上的导出进度读数实时刷新而不卡死主线程。
 */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * 使用 PerspectiveCamera.setViewOffset 分块超分辨率渲染当前三维场景，
 * 生成真实原生 2K (2560×1440)、4K (3840×2160) 或 8K (7680×4320) PNG 图像。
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
  const tilesX = spec.tiles;
  const tilesY = spec.tiles;
  const tileW = Math.round(fullW / tilesX);
  const tileH = Math.round(fullH / tilesY);
  const totalTiles = tilesX * tilesY;

  const origSize = new Vector2();
  gl.getSize(origSize);
  const origDpr = gl.getPixelRatio();
  const isPerspective = camera instanceof PerspectiveCamera;
  const origAspect = isPerspective ? camera.aspect : 16 / 9;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = fullW;
  outCanvas.height = fullH;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) throw new Error("无法创建超清合成画布");

  exporting = true;
  onProgress?.(0, totalTiles);

  try {
    gl.setPixelRatio(1);
    gl.setSize(tileW, tileH, false);

    if (isPerspective) {
      camera.aspect = fullW / fullH;
    }

    let done = 0;
    for (let row = 0; row < tilesY; row += 1) {
      for (let col = 0; col < tilesX; col += 1) {
        if (isPerspective) {
          camera.setViewOffset(fullW, fullH, col * tileW, row * tileH, tileW, tileH);
          camera.updateProjectionMatrix();
        }
        gl.render(scene, camera);
        ctx.drawImage(gl.domElement, col * tileW, row * tileH, tileW, tileH);
        done += 1;
        onProgress?.(done, totalTiles);
        await nextFrame();
      }
    }

    const blob = await canvasToPngBlob(outCanvas);
    if (download) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      triggerBlobDownload(blob, `${filenamePrefix}-${spec.label}-${fullW}x${fullH}-${stamp}.png`);
    }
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
