import {extName, naturalCompare, stemName} from './location';
import {
  isKnownLanguageTag,
  languageLabel,
  subtitleInfo,
} from './mediaTypes';

export interface SubtitleCandidate {
  name: string;
  format: string;
  mime: string;
  languageTag?: string;
  languageLabel?: string;
}

interface NamedEntry {
  name: string;
  isDirectory: boolean;
}

/**
 * Matches sidecar subtitle files in the same directory as the video.
 * Accepts `<stem>.<ext>` and `<stem>.<language-tag>.<ext>` (case-insensitive).
 */
export function matchSubtitleCandidates(
  videoName: string,
  entries: NamedEntry[],
): SubtitleCandidate[] {
  const stem = stemName(videoName).toLowerCase();
  if (!stem) {
    return [];
  }
  const result: SubtitleCandidate[] = [];
  for (const entry of entries) {
    if (entry.isDirectory) {
      continue;
    }
    const lower = entry.name.toLowerCase();
    const ext = extName(lower);
    const info = subtitleInfo(ext);
    if (!info) {
      continue;
    }
    const base = lower.slice(0, lower.length - ext.length - 1);
    let languageTag: string | undefined;
    if (base === stem) {
      languageTag = undefined;
    } else if (base.startsWith(`${stem}.`)) {
      const tag = base.slice(stem.length + 1);
      if (!tag || tag.includes('/')) {
        continue;
      }
      languageTag = tag;
    } else {
      continue;
    }
    result.push({
      name: entry.name,
      format: info.format,
      mime: info.mime,
      languageTag,
      languageLabel: languageLabel(languageTag),
    });
  }
  result.sort((a, b) => naturalCompare(a.name, b.name));
  return result;
}

/**
 * Best-effort language tag for manually selected subtitles whose name does not
 * follow the video stem. Only recognized trailing tags are returned.
 */
export function languageTagFromSubtitleName(
  fileName: string,
): string | undefined {
  const stem = stemName(fileName);
  const index = stem.lastIndexOf('.');
  if (index <= 0) {
    return undefined;
  }
  const tag = stem.slice(index + 1);
  return isKnownLanguageTag(tag) ? tag : undefined;
}
