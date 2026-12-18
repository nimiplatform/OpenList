import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import {
  buildFilePreviewExcerpt,
  computeMountQuota,
  normalizeVirtualPath,
} from '@/openlist/fs-engine';
import { loadOpenListState } from '@/openlist/seed';
import type { OpenListState } from '@/openlist/types';

export const OPENLIST_FILES_INTEGRATION_ID = 'io.github.nimiplatform.openlist.files.v1';
export const OPENLIST_FILES_DISPLAY_NAME = 'OpenList · Unified Multi-Storage Files';
export const OPENLIST_LIST_MOUNTS_OP = 'files.list_mounts';
export const OPENLIST_SEARCH_FILES_OP = 'files.search';

export interface FilesListMountsInput {
  readonly enabledOnly?: boolean;
}

export interface FilesListMountsOutput {
  readonly totalMounts: number;
  readonly mounts: readonly {
    readonly id: string;
    readonly name: string;
    readonly nameZh: string;
    readonly mountPath: string;
    readonly driver: string;
    readonly endpointLabel: string;
    readonly enabled: boolean;
    readonly cacheEnabled: boolean;
    readonly readOnly: boolean;
    readonly usedBytes: number;
    readonly quotaBytes: number;
    readonly usagePercent: number;
    readonly fileCount: number;
    readonly folderCount: number;
  }[];
}

export interface FilesSearchInput {
  readonly query?: string;
  readonly mountPath?: string;
  readonly tag?: string;
  readonly starredOnly?: boolean;
  readonly ext?: string;
  readonly limit?: number;
}

export interface FilesSearchOutput {
  readonly totalMatches: number;
  readonly files: readonly {
    readonly id: string;
    readonly mountId: string;
    readonly mountPath: string;
    readonly path: string;
    readonly name: string;
    readonly ext: string;
    readonly mimeType: string;
    readonly sizeBytes: number;
    readonly modifiedAt: string;
    readonly starred: boolean;
    readonly tags: readonly string[];
    readonly excerpt: string;
  }[];
}

export interface OpenListIntegrationStateReader {
  readonly readState: () => OpenListState;
}

const LIST_MOUNTS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    enabledOnly: { type: 'boolean' },
  },
});

const LIST_MOUNTS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalMounts: { type: 'integer' },
    mounts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          nameZh: { type: 'string' },
          mountPath: { type: 'string' },
          driver: { type: 'string' },
          endpointLabel: { type: 'string' },
          enabled: { type: 'boolean' },
          cacheEnabled: { type: 'boolean' },
          readOnly: { type: 'boolean' },
          usedBytes: { type: 'integer' },
          quotaBytes: { type: 'integer' },
          usagePercent: { type: 'number' },
          fileCount: { type: 'integer' },
          folderCount: { type: 'integer' },
        },
        required: [
          'id',
          'name',
          'mountPath',
          'driver',
          'enabled',
          'cacheEnabled',
          'readOnly',
          'usedBytes',
          'quotaBytes',
          'usagePercent',
          'fileCount',
          'folderCount',
        ],
      },
    },
  },
  required: ['totalMounts', 'mounts'],
});

const SEARCH_FILES_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    query: { type: 'string', maxLength: 160 },
    mountPath: { type: 'string', maxLength: 128 },
    tag: { type: 'string', maxLength: 64 },
    starredOnly: { type: 'boolean' },
    ext: { type: 'string', maxLength: 16 },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  },
});

const SEARCH_FILES_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalMatches: { type: 'integer' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          mountId: { type: 'string' },
          mountPath: { type: 'string' },
          path: { type: 'string' },
          name: { type: 'string' },
          ext: { type: 'string' },
          mimeType: { type: 'string' },
          sizeBytes: { type: 'integer' },
          modifiedAt: { type: 'string' },
          starred: { type: 'boolean' },
          tags: { type: 'array', items: { type: 'string' } },
          excerpt: { type: 'string' },
        },
        required: [
          'id',
          'mountId',
          'mountPath',
          'path',
          'name',
          'ext',
          'mimeType',
          'sizeBytes',
          'modifiedAt',
          'starred',
          'tags',
          'excerpt',
        ],
      },
    },
  },
  required: ['totalMatches', 'files'],
});

export const OPENLIST_FILES_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: OPENLIST_LIST_MOUNTS_OP,
      displayName: 'List OpenList storage mounts and quota usage',
      description:
        'Return configured OpenList virtual storage mounts with driver types, mount paths, caching/read-only flags, file counts, and live quota usage.',
      inputSchemaJson: LIST_MOUNTS_INPUT_SCHEMA,
      outputSchemaJson: LIST_MOUNTS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: OPENLIST_SEARCH_FILES_OP,
      displayName: 'Search files across OpenList mounted drives',
      description:
        'Search files across enabled OpenList storage mounts by text query, mount path, tag, file extension, or starred status.',
      inputSchemaJson: SEARCH_FILES_INPUT_SCHEMA,
      outputSchemaJson: SEARCH_FILES_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export function selectMountsSnapshot(
  state: OpenListState,
  input: FilesListMountsInput = {},
): FilesListMountsOutput {
  const mounts = state.mounts
    .filter((m) => (input.enabledOnly ? m.enabled : true))
    .map((m) => {
      const quota = computeMountQuota(m, state.nodes);
      return {
        id: m.id,
        name: m.name,
        nameZh: m.nameZh,
        mountPath: m.mountPath,
        driver: m.driver,
        endpointLabel: m.endpointLabel,
        enabled: m.enabled,
        cacheEnabled: m.cacheEnabled,
        readOnly: m.readOnly,
        usedBytes: quota.usedBytes,
        quotaBytes: quota.quotaBytes,
        usagePercent: quota.usagePercent,
        fileCount: quota.fileCount,
        folderCount: quota.folderCount,
      };
    });

  return {
    totalMounts: mounts.length,
    mounts,
  };
}

export function selectFilesSearchSnapshot(
  state: OpenListState,
  input: FilesSearchInput = {},
): FilesSearchOutput {
  const mountMap = new Map(state.mounts.map((m) => [m.id, m]));
  const needle = input.query?.trim().toLowerCase() ?? '';
  const tagNeedle = input.tag?.trim().toLowerCase() ?? '';
  const extNeedle = input.ext?.trim().toLowerCase().replace(/^\./, '') ?? '';
  const mountPrefix = input.mountPath ? normalizeVirtualPath(input.mountPath) : '';
  const limit =
    typeof input.limit === 'number' && Number.isFinite(input.limit)
      ? Math.max(1, Math.min(100, Math.floor(input.limit)))
      : 50;

  const matched = state.nodes
    .filter((node) => {
      if (node.kind !== 'file') return false;
      const mount = mountMap.get(node.mountId);
      if (!mount || !mount.enabled) return false;
      if (mountPrefix && mountPrefix !== '/') {
        const nodePath = normalizeVirtualPath(node.path);
        if (nodePath !== mountPrefix && !nodePath.startsWith(`${mountPrefix}/`)) {
          return false;
        }
      }
      if (input.starredOnly && !node.starred) return false;
      if (tagNeedle && !node.tags.some((t) => t.toLowerCase() === tagNeedle)) return false;
      if (extNeedle && node.ext.toLowerCase() !== extNeedle) return false;
      if (needle) {
        const hay = [
          node.name,
          node.path,
          node.tags.join(' '),
          node.summary ?? '',
          (node.content ?? '').slice(0, 600),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));

  return {
    totalMatches: matched.length,
    files: matched.slice(0, limit).map((node) => ({
      id: node.id,
      mountId: node.mountId,
      mountPath: mountMap.get(node.mountId)?.mountPath ?? '/',
      path: node.path,
      name: node.name,
      ext: node.ext,
      mimeType: node.mimeType,
      sizeBytes: node.sizeBytes,
      modifiedAt: node.modifiedAt,
      starred: node.starred,
      tags: [...node.tags],
      excerpt: buildFilePreviewExcerpt(node, 180),
    })),
  };
}

export function dispatchOpenListFilesOperation(
  reader: OpenListIntegrationStateReader,
  operation: string,
  inputJson: string,
): unknown {
  let parsed: unknown = {};
  if (inputJson && inputJson.trim()) {
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('OPENLIST_INVALID_INPUT');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('OPENLIST_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === OPENLIST_LIST_MOUNTS_OP) {
    return selectMountsSnapshot(reader.readState(), {
      enabledOnly: typeof obj.enabledOnly === 'boolean' ? obj.enabledOnly : undefined,
    });
  }

  if (operation === OPENLIST_SEARCH_FILES_OP) {
    return selectFilesSearchSnapshot(reader.readState(), {
      query: typeof obj.query === 'string' ? obj.query : undefined,
      mountPath: typeof obj.mountPath === 'string' ? obj.mountPath : undefined,
      tag: typeof obj.tag === 'string' ? obj.tag : undefined,
      starredOnly: typeof obj.starredOnly === 'boolean' ? obj.starredOnly : undefined,
      ext: typeof obj.ext === 'string' ? obj.ext : undefined,
      limit: typeof obj.limit === 'number' ? obj.limit : undefined,
    });
  }

  throw new Error('OPENLIST_UNSUPPORTED_OPERATION');
}

export async function serveOpenListIntegrationScope(
  provider: NimiAppIntegrationProvider,
  reader: OpenListIntegrationStateReader,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: OPENLIST_FILES_INTEGRATION_ID,
    displayName: OPENLIST_FILES_DISPLAY_NAME,
    skill:
      'List OpenList mounted virtual storage drives with quota usage and search files across mounts by query, mount path, tag, extension, or starred flag.',
    operations: [...OPENLIST_FILES_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('OPENLIST_TARGET_MISMATCH');
          }
          const payload = dispatchOpenListFilesOperation(
            reader,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^OPENLIST_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'OPENLIST_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk`.
 */
export function resolveIntegrationProviderFromScope(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * Optional on-demand runtime helper for integration operations.
 * Intentionally omits `action` when calling `requireNimiRuntime` per Nimi integration rules.
 */
export async function requestOpenListIntegrationRuntime(
  options: {
    readonly feature?: string;
    readonly silent?: boolean;
    readonly signal?: AbortSignal;
    readonly requireRuntimeFn?: (
      opts?: NimiRequireRuntimeOptions,
    ) => Promise<NimiRequireRuntimeResult>;
  } = {},
): Promise<NimiRequireRuntimeResult> {
  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  return requireFn({
    feature: options.feature ?? 'OpenList Files Integration',
    silent: options.silent,
    signal: options.signal,
  });
}

/**
 * Passively attaches to `<nimi-shell>` and serves `io.github.nimiplatform.openlist.files.v1`
 * whenever a connected Runtime scope exposes `scope.client.integration`.
 */
export function attachOpenListIntegrationProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly reader?: OpenListIntegrationStateReader;
  } = {},
): () => void {
  const reader: OpenListIntegrationStateReader = options.reader ?? {
    readState: () => loadOpenListState(),
  };

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveIntegrationProviderFromScope(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveOpenListIntegrationScope(provider, reader, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
