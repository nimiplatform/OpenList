export interface OpenListServerInfo {
  readonly baseUrl: string;
  readonly guiPath: string;
  readonly port: number;
  readonly dataDir: string;
  readonly defaultFilesDir: string;
  readonly dbPath: string;
  readonly version: string;
  readonly status: 'ready';
}

export interface OpenListMountSummary {
  readonly id: number;
  readonly mountPath: string;
  readonly driver: string;
  readonly status: string;
  readonly disabled: boolean;
  readonly remark: string;
  readonly order: number;
  readonly cacheExpiration: number;
  readonly webProxy: boolean;
  readonly webdavPolicy: string;
  readonly modified: string;
  readonly totalSpace: number | null;
  readonly usedSpace: number | null;
  readonly freeSpace: number | null;
}

export interface OpenListFileItem {
  readonly name: string;
  readonly path: string;
  readonly size: number;
  readonly isDir: boolean;
  readonly modified: string;
  readonly created: string;
  readonly type: number;
}

export interface OpenListFsListResult {
  readonly path: string;
  readonly provider: string;
  readonly total: number;
  readonly write: boolean;
  readonly items: readonly OpenListFileItem[];
}

export interface OpenListStorageSnapshot {
  readonly capturedAt: string;
  readonly version: string;
  readonly dataDir: string;
  readonly defaultFilesDir: string;
  readonly port: number;
  readonly activePath: string;
  readonly mounts: readonly OpenListMountSummary[];
  readonly activeListing: OpenListFsListResult;
  readonly listingError: string | null;
}

export interface OpenListHostBridge {
  readonly getServerInfo: () => Promise<OpenListServerInfo>;
  readonly getStorageSnapshot: (activePath?: string) => Promise<OpenListStorageSnapshot>;
  readonly listFiles: (virtualPath: string) => Promise<OpenListFsListResult>;
  readonly openDataDir: () => Promise<boolean>;
  readonly openDefaultFilesDir: () => Promise<boolean>;
  readonly invokeStorageOperation: (operation: string, inputJson: string) => Promise<unknown>;
}

export function getOpenListHostBridge(): OpenListHostBridge | null {
  const win = typeof window !== 'undefined'
    ? (window as unknown as { openlistHost?: OpenListHostBridge })
    : undefined;
  return win?.openlistHost ?? null;
}

export async function fetchOpenListServerInfo(): Promise<OpenListServerInfo> {
  const host = getOpenListHostBridge();
  if (!host) {
    throw new Error('OpenList desktop host bridge is unavailable.');
  }
  return host.getServerInfo();
}

export async function fetchOpenListStorageSnapshot(activePath = '/'): Promise<OpenListStorageSnapshot> {
  const host = getOpenListHostBridge();
  if (!host) {
    throw new Error('OpenList desktop host bridge is unavailable.');
  }
  return host.getStorageSnapshot(activePath);
}

export async function openOpenListDataDirectory(): Promise<boolean> {
  const host = getOpenListHostBridge();
  if (!host) {
    return false;
  }
  return host.openDataDir();
}

export async function openOpenListDefaultFilesDirectory(): Promise<boolean> {
  const host = getOpenListHostBridge();
  if (!host) {
    return false;
  }
  return host.openDefaultFilesDir();
}
