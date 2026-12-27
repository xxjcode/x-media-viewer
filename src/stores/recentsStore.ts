import {create} from 'zustand';

import {loadJson, saveJson, STORAGE_KEYS} from '../data/repositories';
import type {RecentItem, RecentKind} from '../domain/models';

const MAX_RECENTS = 50;

function sanitizeRecents(raw: unknown): RecentItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const byUri = new Map<string, RecentItem>();
  for (const value of raw) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const record: Record<string, unknown> = {...value};
    const uri = typeof record.uri === 'string' ? record.uri : '';
    const kind: RecentKind | null =
      record.kind === 'video'
        ? 'video'
        : record.kind === 'comic'
          ? 'comic'
          : null;
    const title = typeof record.title === 'string' ? record.title : '';
    if (!uri || !kind || !title) {
      continue;
    }
    const progress =
      typeof record.progress === 'number' && Number.isFinite(record.progress)
        ? Math.max(0, record.progress)
        : 0;
    const total =
      typeof record.total === 'number' && Number.isFinite(record.total)
        ? Math.max(0, record.total)
        : 0;
    const updatedAt =
      typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
        ? record.updatedAt
        : 0;
    byUri.set(uri, {
      uri,
      kind,
      title,
      sourceLabel:
        typeof record.sourceLabel === 'string' ? record.sourceLabel : '',
      progress,
      total,
      updatedAt,
    });
  }
  return [...byUri.values()]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_RECENTS);
}

type RecentInput = Omit<RecentItem, 'updatedAt'>;

interface RecentsState {
  items: RecentItem[];
  hydrated: boolean;
  load: () => Promise<void>;
  upsert: (input: RecentInput) => void;
  updateProgress: (uri: string, progress: number, total?: number) => void;
  remove: (uri: string) => void;
  clear: () => Promise<void>;
}

export const useRecentsStore = create<RecentsState>((set, get) => ({
  items: [],
  hydrated: false,
  load: async () => {
    const items = sanitizeRecents(await loadJson(STORAGE_KEYS.recents));
    set({items, hydrated: true});
  },
  upsert: input => {
    const item: RecentItem = {
      uri: input.uri,
      kind: input.kind,
      title: input.title,
      sourceLabel: input.sourceLabel,
      progress: Math.max(0, input.progress),
      total: Math.max(0, input.total),
      updatedAt: Date.now(),
    };
    const items = [
      item,
      ...get().items.filter(existing => existing.uri !== item.uri),
    ].slice(0, MAX_RECENTS);
    set({items});
    saveJson(STORAGE_KEYS.recents, items);
  },
  updateProgress: (uri, progress, total) => {
    const existing = get().items.find(item => item.uri === uri);
    if (!existing) {
      return;
    }
    get().upsert({
      ...existing,
      progress,
      total: total === undefined ? existing.total : total,
    });
  },
  remove: uri => {
    const items = get().items.filter(item => item.uri !== uri);
    set({items});
    saveJson(STORAGE_KEYS.recents, items);
  },
  clear: async () => {
    set({items: []});
    await saveJson(STORAGE_KEYS.recents, []);
  },
}));
