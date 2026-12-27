/* eslint-disable no-bitwise */
import {NativeModules} from 'react-native';

import {AppError, toAppError} from '../domain/errors';
import type {
  ComicBookInfo,
  ComicPageSpec,
  DirEntry,
  LocalRoot,
  ProviderRef,
  SmbConfig,
  StatResult,
  StreamInfo,
  StreamRequest,
} from './types';

interface MediaGatewayNative {
  list(ref: ProviderRef): Promise<DirEntry[]>;
  stat(ref: ProviderRef): Promise<StatResult>;
  readRange(ref: ProviderRef, offset: number, length: number): Promise<string>;
  readRangesAt(ref: ProviderRef, offsets: number[], length: number): Promise<string[]>;
  testConnection(cfg: SmbConfig): Promise<null>;
  createStreams(reqs: StreamRequest[]): Promise<StreamInfo[]>;
  createComic(source: ProviderRef, pages: ComicPageSpec[]): Promise<ComicBookInfo>;
  releaseStreams(ids: string[]): Promise<null>;
  getLocalRoots(): Promise<LocalRoot[]>;
  getStorageAccess(): Promise<'granted' | 'denied'>;
  openStorageAccessSettings(): Promise<null>;
  setOrientation(mode: string): Promise<null>;
  getAppVersion(): Promise<{versionName: string}>;
}

const BASE64_LOOKUP = (() => {
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < chars.length; i++) {
    table[chars.charCodeAt(i)] = i;
  }
  return table;
})();

export function base64ToBytes(input: string): Uint8Array {
  const out = new Uint8Array(Math.floor((input.length * 3) / 4) + 3);
  let pos = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 61) {
      break;
    }
    const value = code < 128 ? BASE64_LOOKUP[code] : -1;
    if (value < 0) {
      continue;
    }
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[pos++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, pos);
}

function native(): MediaGatewayNative {
  const mod: MediaGatewayNative | undefined = NativeModules.MediaGateway;
  if (!mod) {
    throw new AppError('NATIVE_UNAVAILABLE');
  }
  return mod;
}

async function invoke<T>(fn: (mod: MediaGatewayNative) => Promise<T>): Promise<T> {
  try {
    return await fn(native());
  } catch (error) {
    throw toAppError(error);
  }
}

export const gateway = {
  list: (ref: ProviderRef): Promise<DirEntry[]> =>
    invoke(mod => mod.list(ref)),
  stat: (ref: ProviderRef): Promise<StatResult> =>
    invoke(mod => mod.stat(ref)),
  readRange: async (
    ref: ProviderRef,
    offset: number,
    length: number,
  ): Promise<Uint8Array> => {
    const encoded = await invoke(mod => mod.readRange(ref, offset, length));
    return base64ToBytes(encoded);
  },
  readRangesAt: async (
    ref: ProviderRef,
    offsets: number[],
    length: number,
  ): Promise<Uint8Array[]> => {
    const encoded = await invoke(mod =>
      mod.readRangesAt(ref, offsets, length),
    );
    return encoded.map(base64ToBytes);
  },
  testConnection: async (cfg: SmbConfig): Promise<void> => {
    await invoke(mod => mod.testConnection(cfg));
  },
  createStreams: (reqs: StreamRequest[]): Promise<StreamInfo[]> =>
    invoke(mod => mod.createStreams(reqs)),
  createComic: (source: ProviderRef, pages: ComicPageSpec[]): Promise<ComicBookInfo> =>
    invoke(mod => mod.createComic(source, pages)),
  releaseStreams: async (ids: string[]): Promise<void> => {
    if (ids.length === 0) {
      return;
    }
    try {
      await invoke(mod => mod.releaseStreams(ids));
    } catch {
      // Resource release is best-effort; native also drops everything on reload.
    }
  },
  getLocalRoots: (): Promise<LocalRoot[]> =>
    invoke(mod => mod.getLocalRoots()),
  getStorageAccess: (): Promise<'granted' | 'denied'> =>
    invoke(mod => mod.getStorageAccess()),
  openStorageAccessSettings: async (): Promise<void> => {
    await invoke(mod => mod.openStorageAccessSettings());
  },
  setOrientation: async (mode: 'portrait' | 'landscape'): Promise<void> => {
    try {
      await invoke(mod => mod.setOrientation(mode));
    } catch {
      // Orientation is cosmetic; never block navigation on it.
    }
  },
  getAppVersion: (): Promise<{versionName: string}> =>
    invoke(mod => mod.getAppVersion()),
};
