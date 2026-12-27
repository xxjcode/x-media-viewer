/* eslint-disable no-bitwise */
import {strFromU8} from 'fflate';

import {AppError} from './errors';

export interface RangeReader {
  read(offset: number, length: number): Promise<Uint8Array>;
}

export interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  encrypted: boolean;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_CENTRAL = 0x02014b50;

const EOCD_MIN = 22;
const MAX_COMMENT = 65535;
const MAX_ENTRIES = 50000;
const CHUNK_SIZE = 4 * 1024 * 1024;
const SENTINEL_16 = 0xffff;
const SENTINEL_32 = 0xffffffff;

function u16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function u32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function u64(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true);
  const high = view.getUint32(offset + 4, true);
  if (high > 0x1fffff) {
    throw new AppError('ARCHIVE_INVALID');
  }
  return high * 0x100000000 + low;
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

async function readChunks(
  reader: RangeReader,
  offset: number,
  length: number,
): Promise<Uint8Array> {
  if (length <= 0) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(length);
  let written = 0;
  while (written < length) {
    const want = Math.min(CHUNK_SIZE, length - written);
    const part = await reader.read(offset + written, want);
    if (part.length === 0) {
      break;
    }
    out.set(part.subarray(0, want), written);
    written += Math.min(part.length, want);
  }
  if (written !== length) {
    throw new AppError('ARCHIVE_INVALID');
  }
  return out;
}

interface DirectoryInfo {
  entries: number;
  cdSize: number;
  cdOffset: number;
}

async function locateDirectory(
  reader: RangeReader,
  archiveSize: number,
): Promise<DirectoryInfo> {
  if (archiveSize < EOCD_MIN) {
    throw new AppError('ARCHIVE_INVALID');
  }
  const tailLength = Math.min(archiveSize, EOCD_MIN + MAX_COMMENT + 20);
  const tailStart = archiveSize - tailLength;
  const tail = await reader.read(tailStart, tailLength);
  if (tail.length < EOCD_MIN) {
    throw new AppError('ARCHIVE_INVALID');
  }

  let eocdIndex = -1;
  for (let i = tail.length - EOCD_MIN; i >= 0; i--) {
    if (
      tail[i] === 0x50 &&
      tail[i + 1] === 0x4b &&
      tail[i + 2] === 0x05 &&
      tail[i + 3] === 0x06
    ) {
      const view = viewOf(tail.subarray(i, i + EOCD_MIN));
      const commentLength = u16(view, 20);
      if (i + EOCD_MIN + commentLength === tail.length) {
        eocdIndex = i;
        break;
      }
    }
  }
  if (eocdIndex < 0) {
    throw new AppError('ARCHIVE_INVALID');
  }

  const eocd = viewOf(tail.subarray(eocdIndex, eocdIndex + EOCD_MIN));
  const entriesOnDisk = u16(eocd, 8);
  const totalEntries = u16(eocd, 10);
  let cdSize = u32(eocd, 12);
  let cdOffset = u32(eocd, 16);

  const needsZip64 =
    entriesOnDisk === SENTINEL_16 ||
    totalEntries === SENTINEL_16 ||
    cdSize === SENTINEL_32 ||
    cdOffset === SENTINEL_32;

  let entries = totalEntries;
  if (needsZip64) {
    const eocdAbsolute = tailStart + eocdIndex;
    if (eocdAbsolute < 20) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const locatorRelative = eocdIndex - 20;
    let locator: Uint8Array;
    if (locatorRelative >= 0) {
      locator = tail.subarray(locatorRelative, locatorRelative + 20);
    } else {
      locator = await reader.read(eocdAbsolute - 20, 20);
    }
    if (locator.length < 20) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const locatorView = viewOf(locator.subarray(0, 20));
    if (u32(locatorView, 0) !== SIG_ZIP64_LOCATOR) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const zip64Offset = u64(locatorView, 8);
    if (zip64Offset < 0 || zip64Offset + 56 > archiveSize) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const record = await reader.read(zip64Offset, 56);
    if (record.length < 56) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const recordView = viewOf(record.subarray(0, 56));
    if (u32(recordView, 0) !== SIG_ZIP64_EOCD) {
      throw new AppError('ARCHIVE_INVALID');
    }
    entries = u64(recordView, 32);
    cdSize = u64(recordView, 40);
    cdOffset = u64(recordView, 48);
  }

  if (
    !Number.isFinite(entries) ||
    entries < 0 ||
    entries > MAX_ENTRIES ||
    cdSize < 0 ||
    cdOffset < 0 ||
    cdOffset + cdSize > archiveSize
  ) {
    throw new AppError('ARCHIVE_INVALID');
  }
  return {entries, cdSize, cdOffset};
}

function applyZip64Extra(
  entry: ZipEntry,
  extra: Uint8Array,
): void {
  let pos = 0;
  while (pos + 4 <= extra.length) {
    const view = viewOf(extra);
    const headerId = u16(view, pos);
    const size = u16(view, pos + 2);
    const dataStart = pos + 4;
    const dataEnd = dataStart + size;
    if (dataEnd > extra.length) {
      break;
    }
    if (headerId === 0x0001) {
      let cursor = dataStart;
      if (entry.uncompressedSize === SENTINEL_32 && cursor + 8 <= dataEnd) {
        entry.uncompressedSize = u64(view, cursor);
        cursor += 8;
      }
      if (entry.compressedSize === SENTINEL_32 && cursor + 8 <= dataEnd) {
        entry.compressedSize = u64(view, cursor);
        cursor += 8;
      }
      if (entry.localHeaderOffset === SENTINEL_32 && cursor + 8 <= dataEnd) {
        entry.localHeaderOffset = u64(view, cursor);
      }
      break;
    }
    pos = dataEnd;
  }
}

export async function parseZipDirectory(
  reader: RangeReader,
  archiveSize: number,
): Promise<ZipEntry[]> {
  const info = await locateDirectory(reader, archiveSize);
  const directory = await readChunks(reader, info.cdOffset, info.cdSize);
  const entries: ZipEntry[] = [];

  let pos = 0;
  for (let index = 0; index < info.entries; index++) {
    if (pos + 46 > directory.length) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const header = viewOf(directory.subarray(pos, pos + 46));
    if (u32(header, 0) !== SIG_CENTRAL) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const flags = u16(header, 8);
    const method = u16(header, 10);
    const crc = u32(header, 16);
    let compressedSize = u32(header, 20);
    let uncompressedSize = u32(header, 24);
    const nameLength = u16(header, 28);
    const extraLength = u16(header, 30);
    const commentLength = u16(header, 32);
    let localHeaderOffset = u32(header, 42);

    const recordEnd =
      pos + 46 + nameLength + extraLength + commentLength;
    if (recordEnd > directory.length) {
      throw new AppError('ARCHIVE_INVALID');
    }
    const nameBytes = directory.subarray(
      pos + 46,
      pos + 46 + nameLength,
    );
    const extraBytes = directory.subarray(
      pos + 46 + nameLength,
      pos + 46 + nameLength + extraLength,
    );
    pos = recordEnd;

    const name = strFromU8(nameBytes);
    const entry: ZipEntry = {
      name,
      method,
      flags,
      encrypted: (flags & 0x0001) !== 0,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      isDirectory: name.endsWith('/'),
    };

    if (
      compressedSize === SENTINEL_32 ||
      uncompressedSize === SENTINEL_32 ||
      localHeaderOffset === SENTINEL_32
    ) {
      applyZip64Extra(entry, extraBytes);
    }
    entries.push(entry);
  }
  return entries;
}
