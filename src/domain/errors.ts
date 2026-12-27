const MESSAGES: Record<string, string> = {
  PERMISSION_DENIED: '需要“所有文件访问”权限才能浏览设备存储',
  NOT_FOUND: '文件或目录不存在',
  SMB_UNREACHABLE: '无法连接服务器，请检查地址、端口与网络',
  SMB_AUTH_FAILED: '用户名或密码错误，请检查后重试',
  SMB_SHARE_NOT_FOUND: '共享不存在或当前账号无权访问',
  SMB_ROOT_NOT_FOUND: '根路径不存在或不是目录',
  SMB_ERROR: 'SMB 操作失败，请重试',
  IO_ERROR: '读取失败，请重试',
  INVALID_ARGUMENT: '参数不正确',
  ARCHIVE_INVALID: '压缩包损坏或格式不支持',
  ARCHIVE_EMPTY: '未找到可阅读的图片',
  ARCHIVE_ENCRYPTED: '暂不支持加密压缩包',
  ARCHIVE_UNSUPPORTED_METHOD: '暂不支持该压缩方式',
  STREAM_FAILED: '媒体流打开失败，请重试',
  PLAYBACK_FAILED: '播放失败，可能是不支持的文件格式',
  CONNECTION_DELETED: '连接已被删除',
  NATIVE_UNAVAILABLE: '原生能力不可用',
  UNKNOWN: '操作失败，请重试',
};

export function errorText(code: string, fallback?: string): string {
  return MESSAGES[code] ?? fallback ?? '操作失败，请重试';
}

export class AppError extends Error {
  code: string;
  detail?: string;

  constructor(code: string, message?: string, detail?: string) {
    super(message ?? errorText(code));
    this.name = 'AppError';
    this.code = code;
    this.detail = detail;
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error && typeof error === 'object') {
    const code = 'code' in error ? error.code : undefined;
    const message = 'message' in error ? error.message : undefined;
    const detail = typeof message === 'string' ? message : undefined;
    if (typeof code === 'string' && MESSAGES[code]) {
      return new AppError(code, MESSAGES[code], detail);
    }
    if (typeof code === 'string') {
      return new AppError(code, detail || errorText(code), detail);
    }
    if (typeof message === 'string' && message.length > 0) {
      return new AppError('UNKNOWN', message, message);
    }
  }
  return new AppError('UNKNOWN');
}
