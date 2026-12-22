import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { OpenListBackend, OPENLIST_GUI_PREFIX } from '../../src-electron/backend.js';
import { OpenListStorageCompanion } from '../../src-electron/storage-companion.js';
import {
  createOpenListSessionLifecycle,
  type DestroyableWindowLike,
  type StoppableBackendLike,
} from '../../src-electron/session-lifecycle.js';

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function createDeferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('OpenList Electron host session invalidation lifecycle', () => {
  it('unconditionally tears down renderer and stops backend even when cause.retryable is true', async () => {
    const stopOrder: string[] = [];
    const firstStopGate = createDeferred();
    let backendSeq = 0;

    const createMockBackend = (): StoppableBackendLike & { readonly id: number } => {
      const id = ++backendSeq;
      return {
        id,
        waitForReady: vi.fn().mockResolvedValue({ port: 50000 + id }),
        stopAsync: vi.fn().mockImplementation(async () => {
          stopOrder.push(`stop-start:${id}`);
          if (id === 1) {
            await firstStopGate.promise;
          }
          stopOrder.push(`stop-done:${id}`);
        }),
      };
    };

    const windows: Array<DestroyableWindowLike & { readonly destroyed: { value: boolean } }> = [];
    const makeWindow = () => {
      const destroyed = { value: false };
      const win = {
        destroyed,
        destroy: vi.fn(() => {
          destroyed.value = true;
          const idx = windows.indexOf(win);
          if (idx >= 0) windows.splice(idx, 1);
        }),
      };
      windows.push(win);
      return win;
    };

    const firstWin = makeWindow();
    const createMainWindow = vi.fn().mockImplementation(async () => {
      stopOrder.push('create-window');
      makeWindow();
    });

    const lifecycle = createOpenListSessionLifecycle({
      createBackend: createMockBackend,
      createCompanion: (backend) => ({ backend }),
      getAllWindows: () => [...windows],
      createMainWindow,
      onError: vi.fn(),
    });

    const b1 = await lifecycle.startBackend();
    expect(b1.id).toBe(1);
    expect(lifecycle.getBackend()).toBe(b1);
    expect(lifecycle.getStorageCompanion()).toBeDefined();

    // Retryable invalidation must STILL tear down unconditionally (zero cause.retryable retention).
    const invalidationPromise = lifecycle.handleSessionInvalidated({
      reasonCode: 'runtime-unreachable',
      retryable: true,
    });

    // Synchronously detached & window destroyed, with resettingRenderer held true across async stopAsync.
    expect(lifecycle.getBackend()).toBeUndefined();
    expect(lifecycle.getStorageCompanion()).toBeUndefined();
    expect(firstWin.destroy).toHaveBeenCalledTimes(1);
    expect(lifecycle.isResettingRenderer()).toBe(true);
    expect(createMainWindow).not.toHaveBeenCalled();

    firstStopGate.resolve();
    await invalidationPromise;

    expect(lifecycle.isResettingRenderer()).toBe(false);
    expect(b1.stopAsync).toHaveBeenCalledTimes(1);
    expect(createMainWindow).toHaveBeenCalledTimes(1);
    expect(lifecycle.getBackend()?.id).toBe(2);
    expect(stopOrder).toEqual(['stop-start:1', 'stop-done:1', 'create-window']);
  });

  it('unconditionally stops backend even when no windows are open and never spawns a stray window', async () => {
    const stopAsync = vi.fn().mockResolvedValue(undefined);
    const createMainWindow = vi.fn().mockResolvedValue(undefined);

    const lifecycle = createOpenListSessionLifecycle({
      createBackend: () => ({
        waitForReady: vi.fn().mockResolvedValue({}),
        stopAsync,
      }),
      createCompanion: (backend) => ({ backend }),
      getAllWindows: () => [],
      createMainWindow,
      onError: vi.fn(),
    });

    await lifecycle.startBackend();
    await lifecycle.handleSessionInvalidated({ reasonCode: 'session-revoked', retryable: false });

    expect(stopAsync).toHaveBeenCalledTimes(1);
    expect(lifecycle.getBackend()).toBeUndefined();
    expect(lifecycle.getStorageCompanion()).toBeUndefined();
    expect(createMainWindow).not.toHaveBeenCalled();
  });

  it('preserves pending window recreation across rapid double invalidation and cancels cleanly on before-quit', async () => {
    const stop1Gate = createDeferred();
    let backendSeq = 0;
    const stopSpies: Array<ReturnType<typeof vi.fn>> = [];

    const windows: DestroyableWindowLike[] = [];
    const pushWindow = () => {
      const win: DestroyableWindowLike = {
        destroy: vi.fn(() => {
          const idx = windows.indexOf(win);
          if (idx >= 0) windows.splice(idx, 1);
        }),
      };
      windows.push(win);
      return win;
    };

    const createMainWindow = vi.fn().mockImplementation(async () => {
      pushWindow();
    });

    const lifecycle = createOpenListSessionLifecycle({
      createBackend: () => {
        const id = ++backendSeq;
        const stopAsync = vi.fn().mockImplementation(async () => {
          if (id === 1) {
            await stop1Gate.promise;
          }
        });
        stopSpies.push(stopAsync);
        return {
          waitForReady: vi.fn().mockResolvedValue({ id }),
          stopAsync,
        };
      },
      createCompanion: (backend) => ({ backend }),
      getAllWindows: () => [...windows],
      createMainWindow,
      onError: vi.fn(),
    });

    pushWindow();
    await lifecycle.startBackend();

    // Two rapid invalidations while stop 1 is still pending.
    const first = lifecycle.handleSessionInvalidated({ reasonCode: 'runtime-unreachable', retryable: true });
    const second = lifecycle.handleSessionInvalidated({ reasonCode: 'session-invalid', retryable: false });
    expect(lifecycle.isResettingRenderer()).toBe(true);

    stop1Gate.resolve();
    await Promise.all([first, second]);

    // Exactly ONE replacement backend and ONE replacement window were created.
    expect(stopSpies[0]).toHaveBeenCalledTimes(1);
    expect(backendSeq).toBe(2);
    expect(createMainWindow).toHaveBeenCalledTimes(1);
    expect(windows).toHaveLength(1);
    expect(lifecycle.isResettingRenderer()).toBe(false);

    // Now before-quit stops active backend cleanly and prevents any further recreation.
    await lifecycle.handleBeforeQuit();
    expect(stopSpies[1]).toHaveBeenCalledTimes(1);
    expect(lifecycle.isQuitting()).toBe(true);
    expect(lifecycle.getBackend()).toBeUndefined();

    await lifecycle.handleSessionInvalidated({ reasonCode: 'session-invalid', retryable: false });
    expect(createMainWindow).toHaveBeenCalledTimes(1);
    expect(lifecycle.getBackend()).toBeUndefined();
  });

  it('cleanly stops the real embedded Go openlist.exe process on retryable onSessionInvalidated and leaves zero orphans', async () => {
    const repoRoot = process.cwd();
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'openlist-nimi-invalidation-'));
    const tempDataDir = path.join(tempRoot, 'openlist-data');

    const windows: DestroyableWindowLike[] = [];
    const pushWindow = () => {
      const win: DestroyableWindowLike = {
        destroy: vi.fn(() => {
          const idx = windows.indexOf(win);
          if (idx >= 0) windows.splice(idx, 1);
        }),
      };
      windows.push(win);
      return win;
    };

    const lifecycle = createOpenListSessionLifecycle({
      createBackend: () =>
        new OpenListBackend(repoRoot, tempRoot, false, {
          dataDir: tempDataDir,
          siteUrl: OPENLIST_GUI_PREFIX,
          preferredPort: 0,
          autoMountDefaultLocal: true,
          startupTimeoutMs: 30_000,
        }),
      createCompanion: (backend) => new OpenListStorageCompanion(backend),
      getAllWindows: () => [...windows],
      createMainWindow: async () => {
        pushWindow();
      },
      onError: vi.fn(),
    });

    try {
      pushWindow();
      const firstBackend = await lifecycle.startBackend();
      const firstPid = firstBackend.getPid();
      expect(firstPid).toBeGreaterThan(0);
      expect(isPidAlive(firstPid!)).toBe(true);

      // Trigger unconditional invalidation with retryable: true.
      await lifecycle.handleSessionInvalidated({
        reasonCode: 'runtime-unreachable',
        retryable: true,
      });

      // The first Go process MUST be stopped cleanly (no orphan).
      expect(isPidAlive(firstPid!)).toBe(false);

      // A clean fresh Go process was started for the fresh window with a distinct PID.
      const secondBackend = lifecycle.getBackend();
      expect(secondBackend).toBeDefined();
      const secondPid = secondBackend!.getPid();
      expect(secondPid).toBeGreaterThan(0);
      expect(secondPid).not.toBe(firstPid);
      expect(isPidAlive(secondPid!)).toBe(true);

      // Clean shutdown on quit terminates the replacement Go process too.
      await lifecycle.handleBeforeQuit();
      expect(isPidAlive(secondPid!)).toBe(false);
    } finally {
      await lifecycle.handleBeforeQuit();
      await new Promise((resolve) => setTimeout(resolve, 400));
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 60_000);
});
