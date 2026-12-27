import AsyncStorage from '@react-native-async-storage/async-storage';

export const STORAGE_KEYS = {
  connections: 'xmv/v1/connections',
  recents: 'xmv/v1/recents',
  settings: 'xmv/v1/settings',
} as const;

export async function loadJson(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

let writeChain: Promise<void> = Promise.resolve();

export function saveJson(key: string, value: unknown): Promise<void> {
  writeChain = writeChain
    .then(() => AsyncStorage.setItem(key, JSON.stringify(value)))
    .catch(error => {
      console.warn('xmv: persist failed', error);
    });
  return writeChain;
}

/** Resolves once all queued writes have settled (used by tests and shutdown paths). */
export function flushWrites(): Promise<void> {
  return writeChain;
}
