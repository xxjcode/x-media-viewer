import {gateway} from '../native/gateway';
import type {
  ComicPageSpec,
  ProviderRef,
  StreamInfo,
  StreamRequest,
} from '../native/types';
import {AppError} from './errors';
import {
  baseName,
  extName,
  joinLocalPath,
  joinRelativePath,
  naturalCompare,
  parentLocalPath,
  parentRelativePath,
  stemName,
} from './location';
import {
  fileKind,
  IMAGE_EXTENSIONS,
  imageMime,
  languageLabel,
  subtitleInfo,
  videoMime,
  type FileKind,
} from './mediaTypes';
import {
  languageTagFromSubtitleName,
  matchSubtitleCandidates,
} from './subtitles';
import {parseZipDirectory} from './zip';

export interface BrowseEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  mtime: number;
  kind: FileKind;
}

function compareEntries(a: BrowseEntry, b: BrowseEntry): number {
  if (a.isDirectory !== b.isDirectory) {
    return a.isDirectory ? -1 : 1;
  }
  return naturalCompare(a.name, b.name);
}

export async function listDirectory(ref: ProviderRef): Promise<BrowseEntry[]> {
  const raw = await gateway.list(ref);
  return raw
    .filter(entry => !entry.name.startsWith('.'))
    .map(entry => ({
      name: entry.name,
      path: entry.path,
      isDirectory: entry.isDirectory,
      size: entry.size,
      mtime: entry.mtime,
      kind: entry.isDirectory ? 'folder' : fileKind(entry.name, false),
    }))
    .sort(compareEntries);
}

export async function createVideoStream(
  ref: ProviderRef,
  fileName: string,
): Promise<StreamInfo> {
  const streams = await gateway.createStreams([
    {source: ref, mime: videoMime(fileName), name: fileName},
  ]);
  const info = streams[0];
  if (!info) {
    throw new AppError('STREAM_FAILED');
  }
  return info;
}

export type SubtitleOrigin = 'auto' | 'manual';

export interface SubtitleTrack {
  key: string;
  name: string;
  path: string;
  origin: SubtitleOrigin;
  format: string;
  languageLabel?: string;
  languageTag?: string;
  textTrackType: string;
  streamId: string;
  url: string;
}

interface SubtitleFileInput {
  ref: ProviderRef;
  name: string;
  format: string;
  mime: string;
  languageLabel?: string;
  languageTag?: string;
  origin: SubtitleOrigin;
}

function subtitleFileRef(dirRef: ProviderRef, name: string): ProviderRef {
  return dirRef.scheme === 'local'
    ? {scheme: 'local', path: joinLocalPath(dirRef.path, name)}
    : {...dirRef, path: joinRelativePath(dirRef.path, name)};
}

function subtitleTrackKey(ref: ProviderRef): string {
  return ref.scheme === 'local' ? ref.path : `smb:${ref.share}:${ref.path}`;
}

function subtitleDirectoryRef(fileRef: ProviderRef): ProviderRef {
  return fileRef.scheme === 'local'
    ? {scheme: 'local', path: parentLocalPath(fileRef.path)}
    : {...fileRef, path: parentRelativePath(fileRef.path)};
}

async function createSubtitleTracks(
  files: SubtitleFileInput[],
): Promise<SubtitleTrack[]> {
  if (files.length === 0) {
    return [];
  }
  const requests: StreamRequest[] = files.map(file => ({
    source: file.ref,
    mime: file.mime,
    name: file.name,
    textConversion: 'auto-utf8',
  }));
  const streams = await gateway.createStreams(requests);
  const tracks: SubtitleTrack[] = [];
  for (let i = 0; i < files.length; i++) {
    const stream = streams[i];
    if (!stream) {
      continue;
    }
    const file = files[i];
    tracks.push({
      key: subtitleTrackKey(file.ref),
      name: file.name,
      path: file.ref.path,
      origin: file.origin,
      format: file.format,
      languageLabel: file.languageLabel,
      languageTag: file.languageTag,
      textTrackType: file.mime,
      streamId: stream.id,
      url: stream.url,
    });
  }
  return tracks;
}

export async function listSubtitleDirectory(
  dirRef: ProviderRef,
): Promise<BrowseEntry[]> {
  const entries = await listDirectory(dirRef);
  return entries.filter(entry => entry.isDirectory || entry.kind === 'subtitle');
}

export async function createSubtitleTrack(
  fileRef: ProviderRef,
  fileName: string,
): Promise<SubtitleTrack> {
  const name = baseName(fileName);
  const info = subtitleInfo(name);
  if (!info) {
    throw new AppError('INVALID_ARGUMENT', '不支持的字幕格式');
  }
  const languageTag = languageTagFromSubtitleName(name);
  const [track] = await createSubtitleTracks([
    {
      ref: fileRef,
      name,
      format: info.format,
      mime: info.mime,
      languageLabel: languageLabel(languageTag),
      languageTag,
      origin: 'manual',
    },
  ]);
  if (!track) {
    throw new AppError('STREAM_FAILED');
  }
  return track;
}

export async function discoverSubtitles(
  fileRef: ProviderRef,
  fileName: string,
): Promise<SubtitleTrack[]> {
  try {
    const dirRef = subtitleDirectoryRef(fileRef);
    const entries = await gateway.list(dirRef);
    const candidates = matchSubtitleCandidates(
      fileName,
      entries.filter(entry => !entry.name.startsWith('.')),
    );
    if (candidates.length === 0) {
      return [];
    }
    return await createSubtitleTracks(
      candidates.map(candidate => ({
        ref: subtitleFileRef(dirRef, candidate.name),
        name: candidate.name,
        format: candidate.format,
        mime: candidate.mime,
        languageLabel: candidate.languageLabel,
        languageTag: candidate.languageTag,
        origin: 'auto' as const,
      })),
    );
  } catch {
    // Subtitle failures must never block video playback.
    return [];
  }
}

export interface ComicPage {
  name: string;
  url: string;
}

export interface ComicBook {
  title: string;
  pages: ComicPage[];
  streamIds: string[];
}

function isJunkEntry(name: string): boolean {
  const segments = name.replace(/\\/g, '/').split('/');
  return segments.some(
    segment => segment.startsWith('.') || segment === '__MACOSX',
  );
}

export async function openComic(
  fileRef: ProviderRef,
  fileName: string,
): Promise<ComicBook> {
  const stat = await gateway.stat(fileRef);
  if (!stat.exists || stat.isDirectory) {
    throw new AppError('NOT_FOUND');
  }
  if (stat.size < 22) {
    throw new AppError('ARCHIVE_INVALID');
  }
  const reader = {
    read: (offset: number, length: number) =>
      gateway.readRange(fileRef, offset, length),
  };
  const entries = await parseZipDirectory(reader, stat.size);

  if (entries.some(entry => entry.encrypted)) {
    throw new AppError('ARCHIVE_ENCRYPTED');
  }
  const images = entries
    .filter(
      entry =>
        !entry.isDirectory &&
        !isJunkEntry(entry.name) &&
        IMAGE_EXTENSIONS[extName(entry.name)] === true,
    )
    .sort((a, b) => naturalCompare(a.name, b.name));
  if (images.length === 0) {
    throw new AppError('ARCHIVE_EMPTY');
  }

  // Register a single book resource. Page URLs are stable and the native side
  // resolves local headers / decompresses each page only when it is requested,
  // so large archives (700MB+, thousands of pages) are not limited by a
  // per-page stream cap or a bulk header read.
  const pageSpecs: ComicPageSpec[] = [];
  for (const entry of images) {
    if (entry.method !== 0 && entry.method !== 8) {
      throw new AppError('ARCHIVE_UNSUPPORTED_METHOD');
    }
    if (
      entry.localHeaderOffset < 0 ||
      entry.localHeaderOffset + 30 > stat.size ||
      entry.compressedSize < 0 ||
      entry.uncompressedSize < 0 ||
      (entry.method === 0 && entry.compressedSize < entry.uncompressedSize)
    ) {
      throw new AppError('ARCHIVE_INVALID');
    }
    pageSpecs.push({
      name: baseName(entry.name.replace(/\\/g, '/')),
      mime: imageMime(entry.name),
      localHeaderOffset: entry.localHeaderOffset,
      compressedSize: entry.compressedSize,
      uncompressedSize: entry.uncompressedSize,
      method: entry.method,
    });
  }

  const book = await gateway.createComic(fileRef, pageSpecs);
  const pages: ComicPage[] = pageSpecs.map((page, index) => ({
    name: page.name,
    url: `${book.baseUrl}/${index}`,
  }));
  return {title: stemName(fileName), pages, streamIds: [book.id]};
}
