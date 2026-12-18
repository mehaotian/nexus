import { create } from "zustand";
import { LAB_REGISTRY } from "../../labs/registry";
import type { LabId, LabParams } from "../../types/nexus";
import { useNexusStore } from "../store/useNexusStore";
import { captureWorldCanvas } from "./captureCanvas";

const STORAGE_KEY = "nexus.gallery.v1";
const MAX_ITEMS = 24;

export type GalleryItem = {
  id: string;
  labId: LabId;
  labIndex: string;
  labCode: string;
  labName: string;
  modeIndex: number;
  modeLabel: string;
  params: LabParams;
  accent: string;
  thumbnail: string;
  createdAt: number;
};

type GalleryState = {
  items: GalleryItem[];
  lastSavedAt: number;
  captureActiveLab: () => GalleryItem | null;
  removeItem: (id: string) => void;
  clearAll: () => void;
};

/**
 * 从 localStorage 安全读取已保存的画廊快照列表。
 */
function loadInitialItems(): GalleryItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is GalleryItem => {
      if (!item || typeof item !== "object") return false;
      const candidate = item as Partial<GalleryItem>;
      return typeof candidate.id === "string" && typeof candidate.labId === "string" && typeof candidate.thumbnail === "string";
    });
  } catch {
    return [];
  }
}

/**
 * 将画廊列表写入 localStorage，超出配额时自动裁掉最旧条目兜底。
 */
function persistItems(items: GalleryItem[]): GalleryItem[] {
  let next = items.slice(0, MAX_ITEMS);
  while (next.length > 0) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    } catch {
      next = next.slice(0, next.length - 1);
    }
  }
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 隐私模式或存储受限时保持内存态可用
  }
  return [];
}

/**
 * 画廊作品持久化仓库：管理实验室快照捕获、删除、清空与参数复原元数据。
 */
export const useGalleryStore = create<GalleryState>((set, get) => ({
  items: loadInitialItems(),
  lastSavedAt: 0,
  captureActiveLab: () => {
    const nexus = useNexusStore.getState();
    if (nexus.viewMode !== "lab" || !nexus.activeLab) return null;

    const thumbnail = captureWorldCanvas(768);
    if (!thumbnail) return null;

    const lab = LAB_REGISTRY[nexus.activeLab];
    const modeIndex = nexus.labModes[nexus.activeLab] ?? 0;
    const params = { ...nexus.labParams[nexus.activeLab] };
    const createdAt = Date.now();
    const item: GalleryItem = {
      id: `${lab.id}-${createdAt}-${Math.random().toString(36).slice(2, 6)}`,
      labId: lab.id,
      labIndex: lab.index,
      labCode: lab.code,
      labName: lab.name,
      modeIndex,
      modeLabel: lab.modes[modeIndex] ?? lab.modes[0],
      params,
      accent: lab.accent,
      thumbnail,
      createdAt,
    };

    const next = persistItems([item, ...get().items]);
    set({ items: next, lastSavedAt: createdAt });
    return item;
  },
  removeItem: (id) => {
    const next = persistItems(get().items.filter((item) => item.id !== id));
    set({ items: next });
  },
  clearAll: () => {
    persistItems([]);
    set({ items: [] });
  },
}));
