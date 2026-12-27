import {strToU8, zipSync} from 'fflate';

import {gateway} from '../src/native/gateway';
import {
  createSubtitleTrack,
  discoverSubtitles,
  listDirectory,
  listSubtitleDirectory,
  openComic,
} from '../src/domain/services';

jest.mock('../src/native/gateway', () => ({
  gateway: {
    list: jest.fn(),
    stat: jest.fn(),
    readRange: jest.fn(),
    readRangesAt: jest.fn(),
    createStreams: jest.fn(),
    createComic: jest.fn(),
    releaseStreams: jest.fn(),
    testConnection: jest.fn(),
    getLocalRoots: jest.fn(),
    getStorageAccess: jest.fn(),
    openStorageAccessSettings: jest.fn(),
    setOrientation: jest.fn(),
    getAppVersion: jest.fn(),
  },
}));

const mocked = gateway as jest.Mocked<typeof gateway>;

beforeEach(() => {
  jest.clearAllMocks();
});

function mockZip(buffer: Uint8Array): void {
  mocked.stat.mockResolvedValue({
    exists: true,
    isDirectory: false,
    size: buffer.length,
    mtime: 0,
  });
  mocked.readRange.mockImplementation(async (ref, offset, length) =>
    buffer.slice(offset, Math.min(buffer.length, offset + length)),
  );
  mocked.readRangesAt.mockImplementation(async (ref, offsets, length) =>
    offsets.map(offset =>
      buffer.slice(offset, Math.min(buffer.length, offset + length)),
    ),
  );
  mocked.createStreams.mockImplementation(async requests =>
    requests.map((request, index) => ({
      id: `stream-${index}`,
      url: `http://127.0.0.1:9999/s/stream-${index}/file`,
      size: request.archive?.uncompressedSize ?? 0,
    })),
  );
  mocked.createComic.mockImplementation(async (_source, pages) => ({
    id: 'comic-book-0',
    baseUrl: 'http://127.0.0.1:9999/c/comic-book-0',
    pageCount: pages.length,
  }));
}

describe('listDirectory', () => {
  it('filters hidden entries and sorts folders first naturally', async () => {
    mocked.list.mockResolvedValue([
      {name: '.hidden', path: '/d/.hidden', isDirectory: false, size: 1, mtime: 0},
      {name: 'page10.jpg', path: '/d/page10.jpg', isDirectory: false, size: 3, mtime: 0},
      {name: '第10话.cbz', path: '/d/第10话.cbz', isDirectory: false, size: 4, mtime: 0},
      {name: '第2话.cbz', path: '/d/第2话.cbz', isDirectory: false, size: 5, mtime: 0},
      {name: 'Series', path: '/d/Series', isDirectory: true, size: 0, mtime: 0},
      {name: 'demo.srt', path: '/d/demo.srt', isDirectory: false, size: 6, mtime: 0},
      {name: 'note.txt', path: '/d/note.txt', isDirectory: false, size: 7, mtime: 0},
      {name: 'demo.mp4', path: '/d/demo.mp4', isDirectory: false, size: 8, mtime: 0},
    ]);
    const entries = await listDirectory({scheme: 'local', path: '/d'});
    expect(entries.map(entry => entry.name)).toEqual([
      'Series',
      'demo.mp4',
      'demo.srt',
      'note.txt',
      'page10.jpg',
      '第2话.cbz',
      '第10话.cbz',
    ]);
    expect(entries.map(entry => entry.kind)).toEqual([
      'folder',
      'video',
      'subtitle',
      'other',
      'other',
      'comic',
      'comic',
    ]);
  });
});

describe('openComic', () => {
  it('filters junk, sorts pages naturally and builds archive slices', async () => {
    const buffer = zipSync(
      {
        '__MACOSX/._page1.jpg': strToU8('junk'),
        'readme.txt': strToU8('ignore me'),
        'book/': new Uint8Array(0),
        'book/page10.jpg': strToU8('ten-image'),
        'book/page2.jpg': strToU8('two-image'),
        'book/page1.jpg': strToU8('one-image'),
        'book/.hidden.png': strToU8('hidden'),
      },
      {level: 6},
    );
    mockZip(buffer);
    const ref = {scheme: 'local' as const, path: '/comics/star.cbz'};
    const comic = await openComic(ref, 'star.cbz');
    expect(comic.title).toBe('star');
    expect(comic.pages.map(page => page.name)).toEqual([
      'page1.jpg',
      'page2.jpg',
      'page10.jpg',
    ]);
    expect(comic.pages.map(page => page.url)).toEqual([
      'http://127.0.0.1:9999/c/comic-book-0/0',
      'http://127.0.0.1:9999/c/comic-book-0/1',
      'http://127.0.0.1:9999/c/comic-book-0/2',
    ]);
    expect(comic.streamIds).toEqual(['comic-book-0']);
    const [source, pages] = mocked.createComic.mock.calls[0];
    expect(source).toEqual(ref);
    expect(pages).toHaveLength(3);
    for (const page of pages) {
      expect(page.method).toBe(8);
      expect(page.uncompressedSize).toBeGreaterThan(0);
      expect(page.localHeaderOffset).toBeGreaterThanOrEqual(0);
      expect(page.mime).toBe('image/jpeg');
    }
    expect(mocked.createStreams).not.toHaveBeenCalled();
    expect(mocked.readRangesAt).not.toHaveBeenCalled();
  });

  it('supports stored entries', async () => {
    const buffer = zipSync({'a.png': strToU8('png-bytes')}, {level: 0});
    mockZip(buffer);
    const comic = await openComic(
      {scheme: 'local', path: '/c/a.cbz'},
      'a.cbz',
    );
    expect(comic.pages).toHaveLength(1);
    expect(mocked.createComic.mock.calls[0][1][0].method).toBe(0);
  });

  it('maps archive failures to stable codes', async () => {
    const empty = zipSync({'readme.txt': strToU8('no images')});
    mockZip(empty);
    await expect(
      openComic({scheme: 'local', path: '/c/empty.zip'}, 'empty.zip'),
    ).rejects.toMatchObject({code: 'ARCHIVE_EMPTY'});

    const garbage = new Uint8Array(64).fill(3);
    mockZip(garbage);
    await expect(
      openComic({scheme: 'local', path: '/c/broken.cbz'}, 'broken.cbz'),
    ).rejects.toMatchObject({code: 'ARCHIVE_INVALID'});

    const encrypted = zipSync({'p1.jpg': strToU8('secret')});
    for (let i = 0; i + 4 <= encrypted.length; i++) {
      if (
        encrypted[i] === 0x50 &&
        encrypted[i + 1] === 0x4b &&
        encrypted[i + 2] === 0x01 &&
        encrypted[i + 3] === 0x02
      ) {
        encrypted[i + 8] |= 0x01;
        break;
      }
    }
    mockZip(encrypted);
    await expect(
      openComic({scheme: 'local', path: '/c/secret.cbz'}, 'secret.cbz'),
    ).rejects.toMatchObject({code: 'ARCHIVE_ENCRYPTED'});

    mockZip(zipSync({'p1.jpg': strToU8('x')}));
    mocked.stat.mockResolvedValue({
      exists: false,
      isDirectory: false,
      size: 0,
      mtime: 0,
    });
    await expect(
      openComic({scheme: 'local', path: '/c/missing.cbz'}, 'missing.cbz'),
    ).rejects.toMatchObject({code: 'NOT_FOUND'});
  });
});

describe('discoverSubtitles', () => {
  it('finds matching subtitles in the same directory and creates utf-8 streams', async () => {
    mocked.list.mockResolvedValue([
      {name: 'movie.mp4', path: '/v/movie.mp4', isDirectory: false, size: 10, mtime: 0},
      {name: 'movie.zh.srt', path: '/v/movie.zh.srt', isDirectory: false, size: 5, mtime: 0},
      {name: 'movie.en.vtt', path: '/v/movie.en.vtt', isDirectory: false, size: 5, mtime: 0},
      {name: 'other.srt', path: '/v/other.srt', isDirectory: false, size: 5, mtime: 0},
    ]);
    mocked.createStreams.mockImplementation(async requests =>
      requests.map((request, index) => ({
        id: `sub-${index}`,
        url: `http://127.0.0.1:9999/s/sub-${index}/sub`,
        size: 10,
      })),
    );
    const fileRef = {scheme: 'local' as const, path: '/v/movie.mp4'};
    const tracks = await discoverSubtitles(fileRef, 'movie.mp4');
    expect(tracks.map(track => track.name)).toEqual([
      'movie.en.vtt',
      'movie.zh.srt',
    ]);
    expect(tracks[0].languageLabel).toBe('English');
    expect(tracks[1].languageLabel).toBe('中文');
    expect(tracks[1].textTrackType).toBe('application/x-subrip');
    expect(tracks[0].textTrackType).toBe('text/vtt');
    expect(tracks.map(track => track.origin)).toEqual(['auto', 'auto']);
    expect(tracks[0].key).toBe('/v/movie.en.vtt');
    expect(tracks[0].path).toBe('/v/movie.en.vtt');
    const requests = mocked.createStreams.mock.calls[0][0];
    expect(requests.map(request => request.textConversion)).toEqual([
      'auto-utf8',
      'auto-utf8',
    ]);
    const listedRef = mocked.list.mock.calls[0][0];
    expect(listedRef).toEqual({scheme: 'local', path: '/v'});
  });

  it('derives the parent share path for SMB files', async () => {
    mocked.list.mockResolvedValue([]);
    const fileRef = {
      scheme: 'smb' as const,
      connectionId: 'c1',
      host: 'nas',
      port: 445,
      username: 'u',
      password: 'p',
      anonymous: false,
      share: 'media',
      path: 'Movies/demo.mp4',
    };
    expect(await discoverSubtitles(fileRef, 'demo.mp4')).toEqual([]);
    expect(mocked.list.mock.calls[0][0]).toMatchObject({
      scheme: 'smb',
      path: 'Movies',
      share: 'media',
    });
  });

  it('swallows subtitle failures so playback continues', async () => {
    mocked.list.mockRejectedValue({code: 'SMB_UNREACHABLE'});
    await expect(
      discoverSubtitles({scheme: 'local', path: '/v/movie.mp4'}, 'movie.mp4'),
    ).resolves.toEqual([]);
  });
});

describe('manual subtitle selection', () => {
  it('lists folders and all subtitle files regardless of video stem', async () => {
    mocked.list.mockResolvedValue([
      {name: 'movie.mp4', path: '/v/movie.mp4', isDirectory: false, size: 10, mtime: 0},
      {name: 'readme.txt', path: '/v/readme.txt', isDirectory: false, size: 2, mtime: 0},
      {name: '.hidden.srt', path: '/v/.hidden.srt', isDirectory: false, size: 2, mtime: 0},
      {name: '中文字幕.srt', path: '/v/中文字幕.srt', isDirectory: false, size: 3, mtime: 0},
      {name: 'extras', path: '/v/extras', isDirectory: true, size: 0, mtime: 0},
      {name: 'captions', path: '/v/captions', isDirectory: true, size: 0, mtime: 0},
      {name: 'movie.en.vtt', path: '/v/movie.en.vtt', isDirectory: false, size: 3, mtime: 0},
    ]);
    const entries = await listSubtitleDirectory({
      scheme: 'local',
      path: '/v',
    });
    expect(entries.map(entry => entry.name)).toEqual([
      'captions',
      'extras',
      'movie.en.vtt',
      '中文字幕.srt',
    ]);
    expect(
      entries.every(entry => entry.isDirectory || entry.kind === 'subtitle'),
    ).toBe(true);
  });

  it('propagates directory listing failures for manual picker', async () => {
    mocked.list.mockRejectedValue({code: 'SMB_UNREACHABLE'});
    await expect(
      listSubtitleDirectory({
        scheme: 'local',
        path: '/v',
      }),
    ).rejects.toMatchObject({code: 'SMB_UNREACHABLE'});
  });

  it('creates a manual track for an arbitrary local subtitle name', async () => {
    mocked.createStreams.mockResolvedValueOnce([
      {id: 'sub-9', url: 'http://127.0.0.1:9999/s/sub-9/x.srt', size: 8},
    ]);
    const fileRef = {scheme: 'local' as const, path: '/v/中文字幕.srt'};
    const track = await createSubtitleTrack(fileRef, '中文字幕.srt');
    expect(track).toMatchObject({
      key: '/v/中文字幕.srt',
      name: '中文字幕.srt',
      path: '/v/中文字幕.srt',
      origin: 'manual',
      format: 'SRT',
      textTrackType: 'application/x-subrip',
      streamId: 'sub-9',
      url: 'http://127.0.0.1:9999/s/sub-9/x.srt',
    });
    expect(track.languageLabel).toBeUndefined();
    expect(mocked.createStreams.mock.calls[0][0]).toEqual([
      {
        source: fileRef,
        mime: 'application/x-subrip',
        name: '中文字幕.srt',
        textConversion: 'auto-utf8',
      },
    ]);
  });

  it('infers language suffix and builds SMB file refs', async () => {
    mocked.createStreams.mockResolvedValueOnce([
      {id: 'sub-10', url: 'http://127.0.0.1:9999/s/sub-10/sub.zh.srt', size: 8},
    ]);
    const fileRef = {
      scheme: 'smb' as const,
      connectionId: 'c1',
      host: 'nas',
      port: 445,
      username: 'u',
      password: 'p',
      anonymous: false,
      share: 'media',
      path: 'Movies/Subs/sub.zh.srt',
    };
    const track = await createSubtitleTrack(fileRef, 'sub.zh.srt');
    expect(track).toMatchObject({
      key: 'smb:media:Movies/Subs/sub.zh.srt',
      path: 'Movies/Subs/sub.zh.srt',
      languageTag: 'zh',
      languageLabel: '中文',
      origin: 'manual',
    });
    expect(mocked.createStreams.mock.calls[0][0][0].source).toEqual(fileRef);
  });

  it('rejects unsupported extensions and stream creation failures', async () => {
    await expect(
      createSubtitleTrack({scheme: 'local', path: '/v/note.txt'}, 'note.txt'),
    ).rejects.toMatchObject({code: 'INVALID_ARGUMENT'});
    expect(mocked.createStreams).not.toHaveBeenCalled();

    mocked.createStreams.mockRejectedValueOnce({code: 'SMB_UNREACHABLE'});
    await expect(
      createSubtitleTrack({scheme: 'local', path: '/v/bad.srt'}, 'bad.srt'),
    ).rejects.toMatchObject({code: 'SMB_UNREACHABLE'});

    mocked.createStreams.mockResolvedValueOnce([]);
    await expect(
      createSubtitleTrack({scheme: 'local', path: '/v/empty.srt'}, 'empty.srt'),
    ).rejects.toMatchObject({code: 'STREAM_FAILED'});
  });
});
