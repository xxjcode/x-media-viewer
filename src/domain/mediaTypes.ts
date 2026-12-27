import {extName} from './location';

export const VIDEO_EXTENSIONS: Record<string, true> = {
  mp4: true,
  m4v: true,
  mov: true,
  mkv: true,
  webm: true,
  ts: true,
  m2ts: true,
  flv: true,
  '3gp': true,
  avi: true,
  ogv: true,
};

export const COMIC_ARCHIVE_EXTENSIONS: Record<string, true> = {
  zip: true,
  cbz: true,
};
export const IMAGE_EXTENSIONS: Record<string, true> = {
  jpg: true,
  jpeg: true,
  png: true,
  webp: true,
};
export const SUBTITLE_EXTENSIONS: Record<string, true> = {
  srt: true,
  vtt: true,
  ass: true,
  ssa: true,
  ttml: true,
};

export type FileKind = 'folder' | 'video' | 'comic' | 'subtitle' | 'other';

export function fileKind(name: string, isDirectory: boolean): FileKind {
  if (isDirectory) {
    return 'folder';
  }
  const ext = extName(name);
  if (VIDEO_EXTENSIONS[ext] === true) {
    return 'video';
  }
  if (COMIC_ARCHIVE_EXTENSIONS[ext] === true) {
    return 'comic';
  }
  if (SUBTITLE_EXTENSIONS[ext] === true) {
    return 'subtitle';
  }
  return 'other';
}

const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  flv: 'video/x-flv',
  '3gp': 'video/3gpp',
  avi: 'video/x-msvideo',
  ogv: 'video/ogg',
};

export function videoMime(name: string): string {
  return VIDEO_MIME[extName(name)] ?? 'video/mp4';
}

const IMAGE_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function imageMime(name: string): string {
  return IMAGE_MIME[extName(name)] ?? 'application/octet-stream';
}

const SUBTITLE_FORMATS: Record<string, {mime: string; format: string}> = {
  srt: {mime: 'application/x-subrip', format: 'SRT'},
  vtt: {mime: 'text/vtt', format: 'VTT'},
  ass: {mime: 'text/x-ssa', format: 'ASS'},
  ssa: {mime: 'text/x-ssa', format: 'SSA'},
  ttml: {mime: 'application/ttml+xml', format: 'TTML'},
};

export function subtitleInfo(
  extOrName: string,
): {mime: string; format: string} | null {
  const ext = extOrName.includes('.')
    ? extName(extOrName)
    : extOrName.toLowerCase();
  return SUBTITLE_FORMATS[ext] ?? null;
}

const LANGUAGE_LABELS: Record<string, string> = {
  zh: '中文',
  chs: '中文',
  chi: '中文',
  zho: '中文',
  'zh-cn': '中文',
  'zh-hans': '中文',
  'zh-sg': '中文',
  cn: '中文',
  cht: '繁體中文',
  'zh-tw': '繁體中文',
  'zh-hk': '繁體中文',
  'zh-hant': '繁體中文',
  tw: '繁體中文',
  en: 'English',
  eng: 'English',
  ja: '日本語',
  jpn: '日本語',
  jp: '日本語',
  ko: '한국어',
  kor: '한국어',
  kr: '한국어',
};

function normalizeLanguageTag(tag: string): string {
  return tag.toLowerCase().replace(/_/g, '-');
}

export function isKnownLanguageTag(tag?: string): boolean {
  if (!tag) {
    return false;
  }
  const key = normalizeLanguageTag(tag);
  return LANGUAGE_LABELS[key] !== undefined || key.startsWith('en-');
}

export function languageLabel(tag?: string): string | undefined {
  if (!tag) {
    return undefined;
  }
  const key = normalizeLanguageTag(tag);
  if (LANGUAGE_LABELS[key] !== undefined) {
    return LANGUAGE_LABELS[key];
  }
  if (key.startsWith('en-')) {
    return 'English';
  }
  return tag;
}

export function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) {
    return '';
  }
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(0)} KB`;
  }
  if (size < 1024 * 1024 * 1024) {
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatDate(mtime: number): string {
  if (!mtime || !Number.isFinite(mtime)) {
    return '';
  }
  const date = new Date(mtime);
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${month}-${day}`;
}

export function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${`${mins}`.padStart(2, '0')}:${`${secs}`.padStart(2, '0')}`;
}
