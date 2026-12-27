export type ProviderRef =
  | {scheme: 'local'; path: string}
  | {
      scheme: 'smb';
      connectionId?: string;
      host: string;
      port: number;
      username: string;
      password: string;
      anonymous: boolean;
      share: string;
      path: string;
    };

export interface DirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  mtime: number;
}

export interface StatResult {
  exists: boolean;
  isDirectory: boolean;
  size: number;
  mtime: number;
}

export interface SmbConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  anonymous: boolean;
  share: string;
  rootPath?: string;
}

export interface ArchiveSlice {
  dataOffset: number;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
}

export interface StreamRequest {
  source: ProviderRef;
  mime: string;
  name: string;
  archive?: ArchiveSlice;
  textConversion?: 'auto-utf8';
}

export interface StreamInfo {
  id: string;
  url: string;
  size: number;
}

export interface ComicPageSpec {
  name: string;
  mime: string;
  localHeaderOffset: number;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
}

export interface ComicBookInfo {
  id: string;
  baseUrl: string;
  pageCount: number;
}

export interface LocalRoot {
  path: string;
  kind: 'storage' | 'app';
}
