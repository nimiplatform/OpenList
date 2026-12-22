import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import {
  getLocalIntegrationProvider,
  type NimiAppIntegrationProvider,
  type NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { getOpenListHostBridge } from './openlist-api.js';
import {
  createOpenListShellLifecycleController,
  type OpenListShellLifecycleController,
} from './shell-lifecycle.js';

export const OPENLIST_STORAGE_INTEGRATION_ID = 'io.github.nimiplatform.openlist.storage.v1';
export const OPENLIST_STORAGE_DISPLAY_NAME = 'OpenList · Unified Storage';

const LIST_MOUNTS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {},
});

const LIST_MOUNTS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    version: { type: 'string' },
    mounts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          mountPath: { type: 'string' },
          driver: { type: 'string' },
          status: { type: 'string' },
          disabled: { type: 'boolean' },
          remark: { type: 'string' },
          order: { type: 'number' },
          cacheExpiration: { type: 'number' },
          webProxy: { type: 'boolean' },
          webdavPolicy: { type: 'string' },
          modified: { type: 'string' },
          totalSpace: { type: ['number', 'null'] },
          usedSpace: { type: ['number', 'null'] },
          freeSpace: { type: ['number', 'null'] },
        },
        required: ['id', 'mountPath', 'driver', 'status', 'disabled'],
      },
    },
  },
  required: ['version', 'mounts'],
});

const LIST_FILES_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 1024 },
    page: { type: 'integer', minimum: 1, maximum: 1000 },
    perPage: { type: 'integer', minimum: 1, maximum: 200 },
    refresh: { type: 'boolean' },
  },
});

const LIST_FILES_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    path: { type: 'string' },
    provider: { type: 'string' },
    total: { type: 'number' },
    write: { type: 'boolean' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          path: { type: 'string' },
          size: { type: 'number' },
          isDir: { type: 'boolean' },
          modified: { type: 'string' },
          created: { type: 'string' },
          type: { type: 'number' },
        },
        required: ['name', 'path', 'size', 'isDir'],
      },
    },
  },
  required: ['path', 'provider', 'total', 'write', 'items'],
});

export const OPENLIST_STORAGE_OPERATIONS: readonly NimiIntegrationProviderOperation[] = Object.freeze([
  {
    name: 'storage.list_mounts',
    displayName: 'List mounted OpenList storages',
    description: 'Return sanitized metadata for all live storage mounts configured in the local OpenList server.',
    inputSchemaJson: LIST_MOUNTS_INPUT_SCHEMA,
    outputSchemaJson: LIST_MOUNTS_OUTPUT_SCHEMA,
    effect: 'read',
    supportsCancel: false,
    retryPolicy: 'none',
  },
  {
    name: 'storage.list_files',
    displayName: 'List files at an OpenList virtual path',
    description: 'List files and directories at a sanitized POSIX virtual path via the live OpenList /api/fs/list endpoint.',
    inputSchemaJson: LIST_FILES_INPUT_SCHEMA,
    outputSchemaJson: LIST_FILES_OUTPUT_SCHEMA,
    effect: 'read',
    supportsCancel: false,
    retryPolicy: 'none',
  },
]);

export type StorageOperationExecutor = (
  operation: string,
  inputJson: string,
) => Promise<unknown>;

async function defaultExecutor(operation: string, inputJson: string): Promise<unknown> {
  const host = getOpenListHostBridge();
  if (!host) {
    throw new Error('OPENLIST_HOST_UNAVAILABLE');
  }
  return host.invokeStorageOperation(operation, inputJson);
}

export async function serveOpenListIntegrationScope(
  provider: NimiAppIntegrationProvider,
  executor: StorageOperationExecutor,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: OPENLIST_STORAGE_INTEGRATION_ID,
    displayName: OPENLIST_STORAGE_DISPLAY_NAME,
    skill: 'Inspect live OpenList storage mounts and list files at sanitized POSIX virtual paths via the embedded local OpenList server.',
    operations: [...OPENLIST_STORAGE_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25_000 });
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
          const payload = await executor(call.operation, call.inputJson);
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          const message = cause instanceof Error ? cause.message : '';
          const codeMatch = message.match(/OPENLIST_[A-Z_]+/u);
          errorCode = codeMatch ? codeMatch[0] : 'OPENLIST_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider.completeProvider({
            callId: call.callId,
            resultJson,
            errorCode,
          }).catch(() => undefined);
        }
      }
    }
  } finally {
    await provider.unregisterProvider({ targetRef: target.targetRef }).catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers OpenList as a local
 * `integration.provide` provider whenever the Runtime scope is connected.
 * Never opens Nimi Center or interrupts local OpenList operations.
 */
export function attachOpenListStorageProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly executor?: StorageOperationExecutor;
  } = {},
): () => void {
  const executor = options.executor ?? defaultExecutor;

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;
  let lifecycleController: OpenListShellLifecycleController | null = null;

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

    const provider = getLocalIntegrationProvider(scope.client);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveOpenListIntegrationScope(provider, executor, controller.signal)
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

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    lifecycleController = createOpenListShellLifecycleController(shell, {
      onConnected: (detail) => {
        startForScope(detail.scope);
      },
      onTransientDisconnect: () => {
        stopCurrent();
      },
      onDisconnected: () => {
        stopCurrent();
      },
      onAccountRevoked: () => {
        stopCurrent();
      },
    });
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
    lifecycleController?.destroy();
    lifecycleController = null;
    boundShell = null;
  };
}
