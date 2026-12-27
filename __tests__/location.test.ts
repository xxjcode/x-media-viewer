import {
  baseName,
  buildLocalUri,
  buildSmbUri,
  extName,
  naturalCompare,
  normalizeLocalPath,
  normalizeRelativePath,
  parentLocalPath,
  parentRelativePath,
  parseLocationUri,
  stemName,
} from '../src/domain/location';
import {
  fileKind,
  formatBytes,
  formatTime,
  languageLabel,
  subtitleInfo,
  videoMime,
} from '../src/domain/mediaTypes';

describe('location uri', () => {
  it('round-trips local uris with chinese and spaces', () => {
    const path = '/storage/emulated/0/Download/星海 旅人/第 1 话.cbz';
    const uri = buildLocalUri(path);
    expect(uri.startsWith('local:///')).toBe(true);
    expect(parseLocationUri(uri)).toEqual({scheme: 'local', path});
  });

  it('round-trips smb uris with root-relative paths', () => {
    const uri = buildSmbUri('conn-1', 'media share', 'Anime/2026/第1话.zip');
    expect(uri).toBe(
      'smb://conn-1/media%20share/Anime/2026/%E7%AC%AC1%E8%AF%9D.zip',
    );
    expect(parseLocationUri(uri)).toEqual({
      scheme: 'smb',
      connectionId: 'conn-1',
      share: 'media share',
      path: 'Anime/2026/第1话.zip',
    });
    expect(parseLocationUri('smb://c1/media')).toEqual({
      scheme: 'smb',
      connectionId: 'c1',
      share: 'media',
      path: '',
    });
  });

  it('rejects malformed uris and traversal', () => {
    expect(() => parseLocationUri('ftp://x')).toThrow();
    expect(() => parseLocationUri('local:///a/../b')).toThrow();
    expect(() => parseLocationUri('smb://onlyid')).toThrow();
    expect(() => normalizeLocalPath('relative/path')).toThrow();
    expect(() => normalizeRelativePath('a/../../b')).toThrow();
  });
});

describe('path helpers', () => {
  it('normalizes and derives names', () => {
    expect(normalizeRelativePath('/a//b/./c/')).toBe('a/b/c');
    expect(parentRelativePath('a/b/c.mp4')).toBe('a/b');
    expect(parentRelativePath('c.mp4')).toBe('');
    expect(parentLocalPath('/storage/emulated/0/a.mp4')).toBe(
      '/storage/emulated/0',
    );
    expect(parentLocalPath('/a.mp4')).toBe('/');
    expect(baseName('a/b/c.jpg')).toBe('c.jpg');
    expect(extName('Movie.MKV')).toBe('mkv');
    expect(stemName('星海.旅人 第1话.cbz')).toBe('星海.旅人 第1话');
    expect(stemName('noext')).toBe('noext');
  });

  it('sorts naturally and case-insensitively', () => {
    const names = [
      '第10话.cbz',
      '第2话.cbz',
      'page10.jpg',
      'page2.jpg',
      'Page1.jpg',
    ];
    expect([...names].sort(naturalCompare)).toEqual([
      'Page1.jpg',
      'page2.jpg',
      'page10.jpg',
      '第2话.cbz',
      '第10话.cbz',
    ]);
  });

  it('keeps expected natural ordering pairs', () => {
    expect(naturalCompare('page2.jpg', 'page10.jpg')).toBeLessThan(0);
    expect(naturalCompare('Page2.jpg', 'page10.jpg')).toBeLessThan(0);
    expect(naturalCompare('第2话', '第10话')).toBeLessThan(0);
    expect(naturalCompare('a', 'B')).toBeLessThan(0);
    expect(naturalCompare('same', 'SAME')).toBe(0);
  });
});

describe('media types', () => {
  it('classifies files', () => {
    expect(fileKind('movie.MKV', false)).toBe('video');
    expect(fileKind('book.cbz', false)).toBe('comic');
    expect(fileKind('book.zip', false)).toBe('comic');
    expect(fileKind('movie.zh.srt', false)).toBe('subtitle');
    expect(fileKind('readme.txt', false)).toBe('other');
    expect(fileKind('folder.mp4', true)).toBe('folder');
    expect(videoMime('a.mkv')).toBe('video/x-matroska');
    expect(videoMime('a.unknown')).toBe('video/mp4');
  });

  it('maps subtitle formats and languages', () => {
    expect(subtitleInfo('srt')).toEqual({
      mime: 'application/x-subrip',
      format: 'SRT',
    });
    expect(subtitleInfo('a.ASS')).toEqual({
      mime: 'text/x-ssa',
      format: 'ASS',
    });
    expect(subtitleInfo('vtt')).toEqual({mime: 'text/vtt', format: 'VTT'});
    expect(subtitleInfo('txt')).toBeNull();
    expect(languageLabel('zh')).toBe('中文');
    expect(languageLabel('chs')).toBe('中文');
    expect(languageLabel('EN')).toBe('English');
    expect(languageLabel('ja')).toBe('日本語');
    expect(languageLabel('kr')).toBe('한국어');
    expect(languageLabel('xx')).toBe('xx');
    expect(languageLabel(undefined)).toBeUndefined();
  });

  it('formats sizes and durations', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatTime(42)).toBe('00:42');
    expect(formatTime(130)).toBe('02:10');
    expect(formatTime(-1)).toBe('00:00');
  });
});
