import { describe, expect, it, vi } from 'vitest';
import {
  OPENLIST_STORAGE_DISPLAY_NAME,
  OPENLIST_STORAGE_INTEGRATION_ID,
  OPENLIST_STORAGE_OPERATIONS,
  serveOpenListIntegrationScope,
} from '../../src/nimi/storage-provider.js';

describe('OpenList Nimi Integration provider (io.github.nimiplatform.openlist.storage.v1)', () => {
  it('declares storage.list_mounts and storage.list_files read-only operations', () => {
    expect(OPENLIST_STORAGE_INTEGRATION_ID).toBe('io.github.nimiplatform.openlist.storage.v1');
    expect(OPENLIST_STORAGE_OPERATIONS.map((op) => op.name)).toEqual([
      'storage.list_mounts',
      'storage.list_files',
    ]);
    expect(OPENLIST_STORAGE_OPERATIONS.every((op) => op.effect === 'read')).toBe(true);
  });

  it('registers, dispatches calls, maps OPENLIST_* error codes, and unregisters cleanly on abort', async () => {
    const controller = new AbortController();
    let pollCount = 0;

    const provider = {
      registerProvider: vi.fn().mockResolvedValue({ targetRef: 'target-openlist-1' }),
      pollProvider: vi.fn().mockImplementation(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-1',
                targetRef: 'target-openlist-1',
                operation: 'storage.list_mounts',
                inputJson: '{}',
              },
              {
                callId: 'call-2',
                targetRef: 'target-openlist-1',
                operation: 'storage.list_files',
                inputJson: JSON.stringify({ path: '/../secret' }),
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }),
      completeProvider: vi.fn().mockResolvedValue(undefined),
      unregisterProvider: vi.fn().mockResolvedValue(undefined),
    };

    const executor = vi.fn().mockImplementation(async (operation: string) => {
      if (operation === 'storage.list_mounts') {
        return { version: 'v4.2.10', mounts: [] };
      }
      throw new Error('OPENLIST_INVALID_PATH');
    });

    await serveOpenListIntegrationScope(provider as never, executor, controller.signal);

    expect(provider.registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: OPENLIST_STORAGE_INTEGRATION_ID,
        displayName: OPENLIST_STORAGE_DISPLAY_NAME,
      }),
    );
    expect(provider.completeProvider).toHaveBeenNthCalledWith(1, {
      callId: 'call-1',
      resultJson: JSON.stringify({ version: 'v4.2.10', mounts: [] }),
      errorCode: '',
    });
    expect(provider.completeProvider).toHaveBeenNthCalledWith(2, {
      callId: 'call-2',
      resultJson: '',
      errorCode: 'OPENLIST_INVALID_PATH',
    });
    expect(provider.unregisterProvider).toHaveBeenCalledWith({ targetRef: 'target-openlist-1' });
  });
});
