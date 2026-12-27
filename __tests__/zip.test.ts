import {strToU8, zipSync} from 'fflate';

import {
  languageTagFromSubtitleName,
  matchSubtitleCandidates,
} from '../src/domain/subtitles';
import {parseZipDirectory, type RangeReader} from '../src/domain/zip';

function readerFor(buffer: Uint8Array): RangeReader {
  return {
    read: async (offset, length) =>
      buffer.slice(offset, Math.min(buffer.length, offset + length)),
  };
}

describe('subtitle matching', () => {
  const entries = [
    {name: 'movie.mp4', isDirectory: false},
    {name: 'movie.zh.srt', isDirectory: false},
    {name: 'movie.en.vtt', isDirectory: false},
    {name: 'movie.ass', isDirectory: false},
    {name: 'movie.forced.ssa', isDirectory: false},
    {name: 'another.srt', isDirectory: false},
    {name: 'movie2.srt', isDirectory: false},
    {name: 'movie_x.srt', isDirectory: false},
    {name: 'movie.zh.txt', isDirectory: false},
    {name: 'movie.ttml', isDirectory: false},
    {name: 'folder.srt', isDirectory: true},
  ];

  it('matches exact, language-suffixed and ttml sidecars in natural order', () => {
    const result = matchSubtitleCandidates('movie.mp4', entries);
    expect(result.map(item => item.name)).toEqual([
      'movie.ass',
      'movie.en.vtt',
      'movie.forced.ssa',
      'movie.ttml',
      'movie.zh.srt',
    ]);
    expect(result.map(item => item.format)).toEqual([
      'ASS',
      'VTT',
      'SSA',
      'TTML',
      'SRT',
    ]);
    expect(result.find(item => item.name === 'movie.zh.srt')?.languageLabel).toBe(
      '中文',
    );
    expect(result.find(item => item.name === 'movie.en.vtt')?.languageLabel).toBe(
      'English',
    );
    expect(result.find(item => item.name === 'movie.ass')?.languageTag).toBeUndefined();
    expect(result.find(item => item.name === 'movie.forced.ssa')?.languageLabel).toBe(
      'forced',
    );
  });

  it('is case-insensitive for stems and extensions', () => {
    const result = matchSubtitleCandidates('MOVIE.MP4', [
      {name: 'Movie.ZH.SRT', isDirectory: false},
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].languageLabel).toBe('中文');
    expect(result[0].mime).toBe('application/x-subrip');
  });

  it('returns empty when the video stem has no matches', () => {
    expect(matchSubtitleCandidates('other.mp4', entries)).toEqual([]);
    expect(matchSubtitleCandidates('.mp4', entries)).toEqual([]);
  });

  it('infers recognized language tags from arbitrary manual subtitle names', () => {
    expect(languageTagFromSubtitleName('中文字幕.srt')).toBeUndefined();
    expect(languageTagFromSubtitleName('Some.Subtitle.zh.srt')).toBe('zh');
    expect(languageTagFromSubtitleName('captions.zh-CN.ass')).toBe('zh-CN');
    expect(languageTagFromSubtitleName('captions.eng.vtt')).toBe('eng');
    expect(languageTagFromSubtitleName('movie.forced.ssa')).toBeUndefined();
    expect(languageTagFromSubtitleName('plain.srt')).toBeUndefined();
  });
});

describe('parseZipDirectory', () => {
  it('parses stored and deflated entries including directories', async () => {
    const stored = zipSync(
      {
        'ch1/': new Uint8Array(0),
        'ch1/page1.jpg': strToU8('one'),
        'ch1/page10.jpg': strToU8('ten-ten-ten'),
        'readme.txt': strToU8('hello'),
      },
      {level: 0},
    );
    const storedEntries = await parseZipDirectory(
      readerFor(stored),
      stored.length,
    );
    expect(storedEntries.map(entry => entry.name)).toEqual([
      'ch1/',
      'ch1/page1.jpg',
      'ch1/page10.jpg',
      'readme.txt',
    ]);
    expect(storedEntries[0].isDirectory).toBe(true);
    expect(storedEntries[1].method).toBe(0);
    expect(storedEntries[1].uncompressedSize).toBe(3);
    expect(storedEntries[1].encrypted).toBe(false);

    const deflated = zipSync(
      {'中文 目录/第1话.jpg': strToU8('x'.repeat(500))},
      {level: 6},
    );
    const deflatedEntries = await parseZipDirectory(
      readerFor(deflated),
      deflated.length,
    );
    expect(deflatedEntries).toHaveLength(1);
    expect(deflatedEntries[0].name).toBe('中文 目录/第1话.jpg');
    expect(deflatedEntries[0].method).toBe(8);
    expect(deflatedEntries[0].compressedSize).toBeLessThan(500);
    expect(deflatedEntries[0].uncompressedSize).toBe(500);
  });

  it('rejects random bytes and truncated archives', async () => {
    const garbage = new Uint8Array(100).fill(7);
    await expect(parseZipDirectory(readerFor(garbage), garbage.length)).rejects.toMatchObject({
      code: 'ARCHIVE_INVALID',
    });
    await expect(
      parseZipDirectory(readerFor(new Uint8Array(10)), 10),
    ).rejects.toMatchObject({code: 'ARCHIVE_INVALID'});
    const zip = zipSync({'a.txt': strToU8('a')});
    await expect(
      parseZipDirectory(readerFor(zip.slice(0, zip.length - 10)), zip.length - 10),
    ).rejects.toMatchObject({code: 'ARCHIVE_INVALID'});
  });

  it('parses Zip64 EOCD and zip64 extra sizes', async () => {
    const zip64 = buildZip64SingleEntry('第1话.jpg', strToU8('image-bytes'));
    const entries = await parseZipDirectory(readerFor(zip64), zip64.length);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('第1话.jpg');
    expect(entries[0].localHeaderOffset).toBe(0);
    expect(entries[0].compressedSize).toBe(11);
    expect(entries[0].uncompressedSize).toBe(11);
    expect(entries[0].method).toBe(0);
  });
});

function writeU64(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value % 0x100000000, true);
  view.setUint32(offset + 4, Math.floor(value / 0x100000000), true);
}

/** Minimal single stored-entry Zip64 archive with sentinel fields in CD/EOCD. */
function buildZip64SingleEntry(name: string, data: Uint8Array): Uint8Array {
  const nameBytes = strToU8(name);
  const crc = crc32(data);
  const bits: number[] = [];
  const push = (bytes: Uint8Array) => {
    for (const byte of bytes) {
      bits.push(byte);
    }
  };
  const buffer = (size: number, fill: (view: DataView) => void) => {
    const arr = new Uint8Array(size);
    fill(new DataView(arr.buffer));
    return arr;
  };

  push(
    buffer(30, view => {
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 45, true);
      view.setUint16(6, 0x0800, true);
      view.setUint16(8, 0, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, data.length, true);
      view.setUint32(22, data.length, true);
      view.setUint16(26, nameBytes.length, true);
      view.setUint16(28, 0, true);
    }),
  );
  push(nameBytes);
  push(data);

  const centralOffset = bits.length;
  const central = buffer(46 + nameBytes.length + 4 + 24, view => {
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 45, true);
    view.setUint16(6, 45, true);
    view.setUint16(8, 0x0800, true);
    view.setUint16(10, 0, true);
    view.setUint32(16, crc, true);
    view.setUint32(20, 0xffffffff, true);
    view.setUint32(24, 0xffffffff, true);
    view.setUint16(28, nameBytes.length, true);
    view.setUint16(30, 4 + 24, true);
    view.setUint32(42, 0xffffffff, true);
    const extra = 46 + nameBytes.length;
    view.setUint16(extra, 0x0001, true);
    view.setUint16(extra + 2, 24, true);
    writeU64(view, extra + 4, data.length);
    writeU64(view, extra + 12, data.length);
    writeU64(view, extra + 20, 0);
  });
  central.set(nameBytes, 46);
  push(central);

  const centralSize = central.length;
  const zip64EocdOffset = bits.length;
  push(
    buffer(56, view => {
      view.setUint32(0, 0x06064b50, true);
      writeU64(view, 4, 44);
      view.setUint16(12, 45, true);
      view.setUint16(14, 45, true);
      writeU64(view, 24, 1);
      writeU64(view, 32, 1);
      writeU64(view, 40, centralSize);
      writeU64(view, 48, centralOffset);
    }),
  );
  push(
    buffer(20, view => {
      view.setUint32(0, 0x07064b50, true);
      writeU64(view, 8, zip64EocdOffset);
      view.setUint32(16, 1, true);
    }),
  );
  push(
    buffer(22, view => {
      view.setUint32(0, 0x06054b50, true);
      view.setUint16(8, 0xffff, true);
      view.setUint16(10, 0xffff, true);
      view.setUint32(12, 0xffffffff, true);
      view.setUint32(16, 0xffffffff, true);
      view.setUint16(20, 0, true);
    }),
  );
  return Uint8Array.from(bits);
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
