export interface SmbConnection {
  id: string;
  name: string;
  host: string;
  port: number;
  share: string;
  rootPath: string;
  username: string;
  password: string;
  anonymous: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SmbConnectionInput {
  name: string;
  host: string;
  port: number;
  share: string;
  rootPath: string;
  username: string;
  password: string;
  anonymous: boolean;
}

export type RecentKind = 'video' | 'comic';

export interface RecentItem {
  uri: string;
  kind: RecentKind;
  title: string;
  sourceLabel: string;
  progress: number;
  total: number;
  updatedAt: number;
}

export type ThemeMode = 'dark' | 'light' | 'system';
export type DecoderMode = 'auto' | 'hardware' | 'software';
export type ComicMode = 'horizontal' | 'vertical';
export type ComicFit = 'contain' | 'width';

export interface Settings {
  themeMode: ThemeMode;
  decoderMode: DecoderMode;
  comicMode: ComicMode;
  comicFit: ComicFit;
}

export const DEFAULT_SETTINGS: Settings = {
  themeMode: 'system',
  decoderMode: 'auto',
  comicMode: 'horizontal',
  comicFit: 'width',
};

export function sanitizeSettings(raw: unknown): Settings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  return {
    themeMode:
      value.themeMode === 'dark' ||
      value.themeMode === 'light' ||
      value.themeMode === 'system'
        ? value.themeMode
        : DEFAULT_SETTINGS.themeMode,
    decoderMode:
      value.decoderMode === 'auto' ||
      value.decoderMode === 'hardware' ||
      value.decoderMode === 'software'
        ? value.decoderMode
        : DEFAULT_SETTINGS.decoderMode,
    comicMode:
      value.comicMode === 'horizontal' || value.comicMode === 'vertical'
        ? value.comicMode
        : DEFAULT_SETTINGS.comicMode,
    comicFit:
      value.comicFit === 'contain' || value.comicFit === 'width'
        ? value.comicFit
        : DEFAULT_SETTINGS.comicFit,
  };
}
