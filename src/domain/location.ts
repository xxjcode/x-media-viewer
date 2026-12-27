import {AppError} from './errors';

export type Location =
  | {scheme: 'local'; path: string}
  | {scheme: 'smb'; connectionId: string; share: string; path: string};

export function buildLocalUri(path: string): string {
  return 'local://' + encodeURI(path);
}

export function buildSmbUri(
  connectionId: string,
  share: string,
  path: string,
): string {
  const base = `smb://${connectionId}/${encodeURIComponent(share)}`;
  if (!path) {
    return base;
  }
  return `${base}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export function buildLocationUri(location: Location): string {
  return location.scheme === 'local'
    ? buildLocalUri(location.path)
    : buildSmbUri(location.connectionId, location.share, location.path);
}

export function parseLocationUri(uri: string): Location {
  try {
    if (uri.startsWith('local://')) {
      const path = decodeURIComponent(uri.slice('local://'.length));
      if (!path.startsWith('/')) {
        throw new AppError('INVALID_ARGUMENT', '无效的本地地址');
      }
      return {scheme: 'local', path: normalizeLocalPath(path)};
    }
    if (uri.startsWith('smb://')) {
      const parts = uri.slice('smb://'.length).split('/');
      const connectionId = decodeURIComponent(parts[0] ?? '');
      const share = decodeURIComponent(parts[1] ?? '');
      if (!connectionId || !share) {
        throw new AppError('INVALID_ARGUMENT', '无效的 SMB 地址');
      }
      const path = parts
        .slice(2)
        .map(part => decodeURIComponent(part))
        .filter(part => part.length > 0)
        .join('/');
      return {
        scheme: 'smb',
        connectionId,
        share,
        path: normalizeRelativePath(path),
      };
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError('INVALID_ARGUMENT', '无效的媒体地址');
  }
  throw new AppError('INVALID_ARGUMENT', '无效的媒体地址');
}

export function normalizeRelativePath(raw: string): string {
  const parts = raw
    .replace(/\\/g, '/')
    .split('/')
    .filter(part => part.length > 0 && part !== '.');
  if (parts.some(part => part === '..')) {
    throw new AppError('INVALID_ARGUMENT', '路径不能包含 ..');
  }
  return parts.join('/');
}

export function normalizeLocalPath(raw: string): string {
  if (!raw.startsWith('/')) {
    throw new AppError('INVALID_ARGUMENT', '本地路径必须为绝对路径');
  }
  const parts = raw
    .split('/')
    .filter(part => part.length > 0 && part !== '.');
  if (parts.some(part => part === '..')) {
    throw new AppError('INVALID_ARGUMENT', '路径不能包含 ..');
  }
  return '/' + parts.join('/');
}

export function joinLocalPath(dir: string, name: string): string {
  return dir === '/' ? `/${name}` : `${dir.replace(/\/+$/, '')}/${name}`;
}

export function joinRelativePath(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

export function parentLocalPath(path: string): string {
  const norm = normalizeLocalPath(path);
  const index = norm.lastIndexOf('/');
  return index <= 0 ? '/' : norm.slice(0, index);
}

export function parentRelativePath(path: string): string {
  const norm = normalizeRelativePath(path);
  const index = norm.lastIndexOf('/');
  return index < 0 ? '' : norm.slice(0, index);
}

export function baseName(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? path : path.slice(index + 1);
}

export function extName(name: string): string {
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(index + 1).toLowerCase() : '';
}

export function stemName(name: string): string {
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(0, index) : name;
}

/** Natural, case-insensitive comparison: "page2" sorts before "page10". */
export function naturalCompare(a: string, b: string): number {
  const tokenA = a.match(/\d+|\D+/g) ?? [];
  const tokenB = b.match(/\d+|\D+/g) ?? [];
  const count = Math.min(tokenA.length, tokenB.length);
  for (let i = 0; i < count; i++) {
    const partA = tokenA[i];
    const partB = tokenB[i];
    const digitA = partA.charCodeAt(0) >= 48 && partA.charCodeAt(0) <= 57;
    const digitB = partB.charCodeAt(0) >= 48 && partB.charCodeAt(0) <= 57;
    if (digitA && digitB) {
      const normA = partA.replace(/^0+/, '') || '0';
      const normB = partB.replace(/^0+/, '') || '0';
      if (normA.length !== normB.length) {
        return normA.length - normB.length;
      }
      if (normA !== normB) {
        return normA < normB ? -1 : 1;
      }
    } else {
      const lowA = partA.toLowerCase();
      const lowB = partB.toLowerCase();
      if (lowA !== lowB) {
        return lowA < lowB ? -1 : 1;
      }
    }
  }
  return tokenA.length - tokenB.length;
}
