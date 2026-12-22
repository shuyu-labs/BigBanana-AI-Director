type StorageManagerLike = StorageManager & {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
};

export type StoragePressureLevel = 'normal' | 'warning' | 'critical' | 'unsupported';

export interface StoragePressureSnapshot {
  supported: boolean;
  persistenceSupported: boolean;
  usage: number | null;
  quota: number | null;
  available: number | null;
  usageRatio: number | null;
  persisted: boolean | null;
  level: StoragePressureLevel;
  shouldRecommendBackup: boolean;
  shouldRecommendPersistence: boolean;
}

export interface PersistentStorageRequestResult {
  supported: boolean;
  granted: boolean;
  persisted: boolean;
  secureContext: boolean;
  reason: 'unsupported' | 'already-persistent' | 'granted' | 'denied-by-browser-policy';
}

const MB = 1024 * 1024;
const WARNING_USAGE_RATIO = 0.7;
const CRITICAL_USAGE_RATIO = 0.85;
const WARNING_AVAILABLE_BYTES = 512 * MB;
const CRITICAL_AVAILABLE_BYTES = 256 * MB;

const getStorageManager = (): StorageManagerLike | null => {
  if (typeof navigator === 'undefined' || !navigator.storage) return null;
  return navigator.storage as StorageManagerLike;
};

const safeNumber = (value: unknown): number | null => {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
};

const resolvePressureLevel = (
  usageRatio: number | null,
  available: number | null,
): StoragePressureLevel => {
  if (usageRatio === null || available === null) return 'normal';
  if (usageRatio >= CRITICAL_USAGE_RATIO || available <= CRITICAL_AVAILABLE_BYTES) return 'critical';
  if (usageRatio >= WARNING_USAGE_RATIO || available <= WARNING_AVAILABLE_BYTES) return 'warning';
  return 'normal';
};

export const formatStorageBytes = (value: number | null | undefined): string => {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return '未知';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  const digits = size >= 100 || unitIndex === 0 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(digits)} ${units[unitIndex]}`;
};

export const getStoragePressureSnapshot = async (): Promise<StoragePressureSnapshot> => {
  const storage = getStorageManager();
  if (!storage?.estimate) {
    return {
      supported: false,
      persistenceSupported: false,
      usage: null,
      quota: null,
      available: null,
      usageRatio: null,
      persisted: null,
      level: 'unsupported',
      shouldRecommendBackup: false,
      shouldRecommendPersistence: false,
    };
  }

  const estimate = await storage.estimate();
  const usage = safeNumber(estimate.usage);
  const quota = safeNumber(estimate.quota);
  const available = usage !== null && quota !== null ? Math.max(quota - usage, 0) : null;
  const usageRatio = usage !== null && quota !== null && quota > 0 ? usage / quota : null;
  const persisted = storage.persisted ? await storage.persisted().catch(() => false) : null;
  const level = resolvePressureLevel(usageRatio, available);

  return {
    supported: true,
    persistenceSupported: typeof storage.persist === 'function' && typeof storage.persisted === 'function',
    usage,
    quota,
    available,
    usageRatio,
    persisted,
    level,
    shouldRecommendBackup: level === 'warning' || level === 'critical',
    shouldRecommendPersistence: persisted === false,
  };
};

export const requestPersistentStorage = async (): Promise<PersistentStorageRequestResult> => {
  const storage = getStorageManager();
  const secureContext = typeof window !== 'undefined' ? window.isSecureContext : false;

  if (!storage?.persist || !storage.persisted) {
    return {
      supported: false,
      granted: false,
      persisted: false,
      secureContext,
      reason: 'unsupported',
    };
  }

  const existing = await storage.persisted().catch(() => false);
  if (existing) {
    return {
      supported: true,
      granted: true,
      persisted: true,
      secureContext,
      reason: 'already-persistent',
    };
  }

  const granted = await storage.persist().catch(() => false);
  const persisted = granted ? true : await storage.persisted().catch(() => false);

  return {
    supported: true,
    granted,
    persisted,
    secureContext,
    reason: granted || persisted ? 'granted' : 'denied-by-browser-policy',
  };
};

export const buildPersistentStorageRequestMessage = (result: PersistentStorageRequestResult): string => {
  if (!result.supported) {
    return '当前浏览器或运行环境不支持站点持久存储申请，请继续依赖定期导出备份。';
  }

  if (result.reason === 'already-persistent' || result.reason === 'granted') {
    return '已启用站点持久存储。即便如此，仍建议继续保留周期性备份。';
  }

  const lines = [
    '已尝试申请站点持久存储，但浏览器没有批准。',
    '',
    result.secureContext
      ? '当前环境已经满足安全上下文要求，HTTPS 只是必要条件，不是保证条件。'
      : '当前环境不是安全上下文，浏览器通常不会授予持久存储。',
    '浏览器还会结合站点使用频率、安装状态、存储策略以及磁盘压力决定是否授予。',
    '这不是接口报错，而是浏览器仍将当前站点视为可被回收的普通存储。',
    '',
    '请尽快导出备份，把备份当作真正的硬兜底。',
  ];

  return lines.join('\n');
};

export const isQuotaExceededStorageError = (error: unknown): boolean => {
  if (!error) return false;

  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' || error.code === 22 || error.code === 1014;
  }

  if (error instanceof Error) {
    const message = `${error.name} ${error.message}`.toLowerCase();
    return message.includes('quotaexceeded') || message.includes('quota exceeded') || message.includes('dom_quota') || message.includes('disk full');
  }

  return false;
};

export const buildStoragePressureMessage = (
  snapshot: StoragePressureSnapshot,
  options?: {
    includePersistenceHint?: boolean;
    includeBackupHint?: boolean;
  },
): string => {
  if (!snapshot.supported) {
    return '当前浏览器不支持站点存储配额检测，请务必定期导出备份。';
  }

  const lines = [
    `当前浏览器站点存储已使用 ${formatStorageBytes(snapshot.usage)} / ${formatStorageBytes(snapshot.quota)}。`,
  ];

  if (snapshot.available !== null) {
    lines.push(`预估剩余可用空间约 ${formatStorageBytes(snapshot.available)}。`);
  }

  if (snapshot.usageRatio !== null) {
    lines.push(`当前占用率约 ${(snapshot.usageRatio * 100).toFixed(0)}%。`);
  }

  if (options?.includePersistenceHint && snapshot.persisted === false) {
    lines.push('当前浏览器未授予持久存储，磁盘空间紧张时本地 IndexedDB / OPFS 数据更容易被浏览器回收。');
  }

  if (options?.includeBackupHint && snapshot.shouldRecommendBackup) {
    lines.push('建议立即导出备份，避免后续写入失败或浏览器回收本地数据。');
  }

  return lines.join('\n');
};