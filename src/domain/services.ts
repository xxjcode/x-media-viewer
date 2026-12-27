import {gateway} from '../native/gateway';
import type {ProviderRef, StreamInfo, StreamRequest} from '../native/types';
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
import {parseZipDirectory, type ZipEntry} from './zip';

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
  streamId: string;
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

  const headers = await gateway.readRangesAt(
    fileRef,
    images.map(entry => entry.localHeaderOffset),
    30,
  );

  const requests: StreamRequest[] = [];
  for (let i = 0; i < images.length; i++) {
    const entry: ZipEntry = images[i];
    const header = headers[i];
    if (!header || header.length < 30) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const view = new DataView(header.buffer, header.byteOffset, 30);
    if (view.getUint32(0, true) !== 0x04034b50) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const nameLength = view.getUint16(26, true);
    const extraLength = view.getUint16(28, true);
    const dataOffset = entry.localHeaderOffset + 30 + nameLength + extraLength;
    if (entry.method !== 0 && entry.method !== 8) {
      throw new AppError('ARCHIVE_UNSUPPORTED_METHOD');
    }
    if (
      dataOffset + entry.compressedSize > stat.size ||
      (entry.method === 0 && entry.compressedSize < entry.uncompressedSize)
    ) {
      throw new AppError('ARCHIVE_INVALID');
    }
    requests.push({
      source: fileRef,
      mime: imageMime(entry.name),
      name: baseName(entry.name),
      archive: {
        dataOffset,
        compressedSize: entry.compressedSize,
        uncompressedSize: entry.uncompressedSize,
        method: entry.method,
      },
    });
  }

  const streams = await gateway.createStreams(requests);
  const pages: ComicPage[] = [];
  const streamIds: string[] = [];
  for (let i = 0; i < streams.length; i++) {
    const stream = streams[i];
    streamIds.push(stream.id);
    pages.push({
      name: baseName(images[i].name.replace(/\\/g, '/')),
      url: stream.url,
      streamId: stream.id,
    });
  }
  return {title: stemName(fileName), pages, streamIds};
}
