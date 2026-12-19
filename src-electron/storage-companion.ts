import {
  sanitizeVirtualPath,
  type OpenListBackend,
  type OpenListFsListResult,
  type OpenListMountSummary,
} from './backend.js';

export const OPENLIST_STORAGE_INTEGRATION_ID = 'io.github.nimiplatform.openlist.storage.v1';
export const OPENLIST_STORAGE_DISPLAY_NAME = 'OpenList · Unified Storage';

export interface StorageListMountsOutput {
  readonly version: string;
  readonly mounts: readonly OpenListMountSummary[];
}

export type StorageListFilesOutput = OpenListFsListResult;

export class OpenListStorageCompanion {
  constructor(private readonly backend: OpenListBackend) {}

  async listMounts(): Promise<StorageListMountsOutput> {
    const [info, mounts] = await Promise.all([
      this.backend.waitForReady(),
      this.backend.listMounts(),
    ]);
    return {
      version: info.version,
      mounts,
    };
  }

  async listFiles(input: {
    readonly path?: unknown;
    readonly page?: unknown;
    readonly perPage?: unknown;
    readonly refresh?: unknown;
  }): Promise<StorageListFilesOutput> {
    const cleanPath = sanitizeVirtualPath(input.path, { allowUndefined: true });

    let page = 1;
    if (input.page !== undefined) {
      if (typeof input.page !== 'number' || !Number.isInteger(input.page) || input.page < 1 || input.page > 1000) {
        throw new Error('OPENLIST_INVALID_INPUT');
      }
      page = input.page;
    }

    let perPage = 50;
    if (input.perPage !== undefined) {
      if (
        typeof input.perPage !== 'number'
        || !Number.isInteger(input.perPage)
        || input.perPage < 1
        || input.perPage > 200
      ) {
        throw new Error('OPENLIST_INVALID_INPUT');
      }
      perPage = input.perPage;
    }

    let refresh = false;
    if (input.refresh !== undefined) {
      if (typeof input.refresh !== 'boolean') {
        throw new Error('OPENLIST_INVALID_INPUT');
      }
      refresh = input.refresh;
    }

    return this.backend.listFiles(cleanPath, { page, perPage, refresh });
  }
}

function parseJsonObject(inputJson: string): Record<string, unknown> {
  if (!inputJson || !inputJson.trim()) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(inputJson);
  } catch {
    throw new Error('OPENLIST_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('OPENLIST_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

export async function dispatchStorageIntegrationOperation(
  companion: OpenListStorageCompanion,
  operation: string,
  inputJson: string,
): Promise<unknown> {
  const input = parseJsonObject(inputJson);

  if (operation === 'storage.list_mounts') {
    const unknownKeys = Object.keys(input);
    if (unknownKeys.length > 0) {
      throw new Error('OPENLIST_INVALID_INPUT');
    }
    return companion.listMounts();
  }

  if (operation === 'storage.list_files') {
    const allowedKeys = new Set(['path', 'page', 'perPage', 'refresh']);
    for (const key of Object.keys(input)) {
      if (!allowedKeys.has(key)) {
        throw new Error('OPENLIST_INVALID_INPUT');
      }
    }
    return companion.listFiles({
      path: input.path,
      page: input.page,
      perPage: input.perPage,
      refresh: input.refresh,
    });
  }

  throw new Error('OPENLIST_UNSUPPORTED_OPERATION');
}
