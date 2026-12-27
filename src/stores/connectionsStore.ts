import {create} from 'zustand';

import {loadJson, saveJson, STORAGE_KEYS} from '../data/repositories';
import {AppError} from '../domain/errors';
import {normalizeRelativePath} from '../domain/location';
import type {SmbConnection, SmbConnectionInput} from '../domain/models';

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return {...value};
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function readNumber(
  record: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function sanitizeConnections(raw: unknown): SmbConnection[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: SmbConnection[] = [];
  for (const item of raw) {
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const id = readString(record, 'id');
    const name = readString(record, 'name');
    const host = readString(record, 'host');
    const share = readString(record, 'share');
    if (!id || !name || !host || !share) {
      continue;
    }
    const port = Math.floor(readNumber(record, 'port', 445));
    const createdAt = readNumber(record, 'createdAt', Date.now());
    const anonymous = record.anonymous === true;
    let rootPath = '';
    try {
      rootPath = normalizeRelativePath(readString(record, 'rootPath'));
    } catch {
      rootPath = '';
    }
    result.push({
      id,
      name,
      host,
      port: port >= 1 && port <= 65535 ? port : 445,
      share,
      rootPath,
      username: anonymous ? '' : readString(record, 'username'),
      password: anonymous ? '' : readString(record, 'password'),
      anonymous,
      createdAt,
      updatedAt: readNumber(record, 'updatedAt', createdAt),
    });
  }
  return result;
}

function normalizeInput(input: SmbConnectionInput): SmbConnectionInput {
  const name = input.name.trim();
  const host = input.host.trim();
  const share = input.share.trim();
  const port = Math.floor(input.port);
  if (!name) {
    throw new AppError('INVALID_ARGUMENT', '请填写连接名称');
  }
  if (!host) {
    throw new AppError('INVALID_ARGUMENT', '请填写服务器地址');
  }
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    throw new AppError('INVALID_ARGUMENT', '端口必须在 1-65535 之间');
  }
  if (!share) {
    throw new AppError('INVALID_ARGUMENT', '请填写共享名');
  }
  const rootPath = normalizeRelativePath(input.rootPath);
  const anonymous = input.anonymous;
  const username = anonymous ? '' : input.username.trim();
  if (!anonymous && !username) {
    throw new AppError('INVALID_ARGUMENT', '请填写用户名或开启匿名访问');
  }
  return {
    name,
    host,
    port,
    share,
    rootPath,
    username,
    password: anonymous ? '' : input.password,
    anonymous,
  };
}

interface ConnectionsState {
  items: SmbConnection[];
  hydrated: boolean;
  load: () => Promise<void>;
  add: (input: SmbConnectionInput) => Promise<SmbConnection>;
  update: (id: string, input: SmbConnectionInput) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

export const useConnectionsStore = create<ConnectionsState>((set, get) => ({
  items: [],
  hydrated: false,
  load: async () => {
    const items = sanitizeConnections(await loadJson(STORAGE_KEYS.connections));
    set({items, hydrated: true});
  },
  add: async input => {
    const normalized = normalizeInput(input);
    const now = Date.now();
    const connection: SmbConnection = {
      ...normalized,
      id: `c${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
    const items = [...get().items, connection];
    set({items});
    await saveJson(STORAGE_KEYS.connections, items);
    return connection;
  },
  update: async (id, input) => {
    const normalized = normalizeInput(input);
    const items = get().items.map(item =>
      item.id === id ? {...item, ...normalized, updatedAt: Date.now()} : item,
    );
    set({items});
    await saveJson(STORAGE_KEYS.connections, items);
  },
  remove: async id => {
    const items = get().items.filter(item => item.id !== id);
    set({items});
    await saveJson(STORAGE_KEYS.connections, items);
  },
}));

export function findConnection(id: string): SmbConnection | undefined {
  return useConnectionsStore.getState().items.find(item => item.id === id);
}
