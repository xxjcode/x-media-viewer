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
  videoMime,
  type FileKind,
} from './mediaTypes';
import {matchSubtitleCandidates} from './subtitles';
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

export interface SubtitleTrack {
  id: string;
  name: string;
  format: string;
  languageLabel?: string;
  languageTag?: string;
  textTrackType: string;
  streamId: string;
  url: string;
}

export async function discoverSubtitles(
  fileRef: ProviderRef,
  fileName: string,
): Promise<SubtitleTrack[]> {
  try {
    const dirRef: ProviderRef =
      fileRef.scheme === 'local'
        ? {scheme: 'local', path: parentLocalPath(fileRef.path)}
        : {...fileRef, path: parentRelativePath(fileRef.path)};
    const entries = await gateway.list(dirRef);
    const candidates = matchSubtitleCandidates(
      fileName,
      entries.filter(entry => !entry.name.startsWith('.')),
    );
    if (candidates.length === 0) {
      return [];
    }
    const requests: StreamRequest[] = candidates.map(candidate => ({
      source:
        dirRef.scheme === 'local'
          ? {scheme: 'local', path: joinLocalPath(dirRef.path, candidate.name)}
          : {...dirRef, path: joinRelativePath(dirRef.path, candidate.name)},
      mime: candidate.mime,
      name: candidate.name,
      textConversion: 'auto-utf8',
    }));
    const streams = await gateway.createStreams(requests);
    const tracks: SubtitleTrack[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const stream = streams[i];
      if (!stream) {
        continue;
      }
      const candidate = candidates[i];
      tracks.push({
        id: candidate.name,
        name: candidate.name,
        format: candidate.format,
        languageLabel: candidate.languageLabel,
        languageTag: candidate.languageTag,
        textTrackType: candidate.mime,
        streamId: stream.id,
        url: stream.url,
      });
    }
    return tracks;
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
