export interface DestroyableWindowLike {
  destroy(): void;
}

export interface StoppableBackendLike {
  waitForReady(): Promise<unknown>;
  stopAsync(): Promise<void>;
}

export interface OpenListSessionLifecycleDeps<
  TBackend extends StoppableBackendLike,
  TCompanion,
> {
  readonly createBackend: () => TBackend;
  readonly createCompanion: (backend: TBackend) => TCompanion;
  readonly getAllWindows: () => readonly DestroyableWindowLike[];
  readonly createMainWindow: () => Promise<void>;
  readonly onError?: (tag: string, error: unknown) => void;
}

export interface OpenListSessionLifecycle<
  TBackend extends StoppableBackendLike,
  TCompanion,
> {
  readonly getBackend: () => TBackend | undefined;
  readonly getStorageCompanion: () => TCompanion | undefined;
  readonly isResettingRenderer: () => boolean;
  readonly isQuitting: () => boolean;
  readonly startBackend: () => Promise<TBackend>;
  readonly ensureBackend: () => TBackend;
  readonly handleSessionInvalidated: (cause?: unknown) => Promise<void>;
  readonly handleBeforeQuit: () => Promise<void>;
}

/**
 * Coordinates Electron host teardown/recreation for OpenList.
 *
 * `handleSessionInvalidated` is unconditionally destructive: it NEVER inspects
 * `cause.retryable`, immediately detaches the active Go backend and companion,
 * destroys all renderer windows, cleanly stops the embedded Go child process,
 * and (unless quitting or superseded) brings up a fresh backend and window.
 */
export function createOpenListSessionLifecycle<
  TBackend extends StoppableBackendLike,
  TCompanion,
>(
  deps: OpenListSessionLifecycleDeps<TBackend, TCompanion>,
): OpenListSessionLifecycle<TBackend, TCompanion> {
  let activeBackend: TBackend | undefined;
  let activeCompanion: TCompanion | undefined;
  let resettingRenderer = false;
  let quitting = false;
  let invalidationEpoch = 0;
  let pendingWindowRecreate = false;
  let teardownQueue: Promise<void> = Promise.resolve();

  const logError = (tag: string, error: unknown): void => {
    if (deps.onError) {
      deps.onError(tag, error);
      return;
    }
    process.stderr.write(`[${tag}] ${error instanceof Error ? error.message : String(error)}\n`);
  };

  const ensureBackend = (): TBackend => {
    if (activeBackend) {
      return activeBackend;
    }
    const created = deps.createBackend();
    activeBackend = created;
    activeCompanion = deps.createCompanion(created);
    return created;
  };

  const startBackend = async (): Promise<TBackend> => {
    const instance = ensureBackend();
    try {
      await instance.waitForReady();
    } catch (error) {
      logError('openlist-backend', error);
    }
    return instance;
  };

  const handleSessionInvalidated = (_cause?: unknown): Promise<void> => {
    // Unconditional teardown: never retain renderer state or the Go backend on retryable causes.
    const myEpoch = ++invalidationEpoch;
    const stoppingBackend = activeBackend;
    activeBackend = undefined;
    activeCompanion = undefined;

    const windows = deps.getAllWindows();
    const hadWindows = windows.length > 0;
    if (!quitting && hadWindows) {
      pendingWindowRecreate = true;
    }
    if (!quitting && pendingWindowRecreate) {
      resettingRenderer = true;
    }

    for (const win of windows) {
      win.destroy();
    }

    const run = teardownQueue.then(async () => {
      try {
        if (stoppingBackend) {
          await stoppingBackend.stopAsync();
        }
        if (quitting || myEpoch !== invalidationEpoch || !pendingWindowRecreate) {
          return;
        }
        pendingWindowRecreate = false;
        await startBackend();
        if (quitting || myEpoch !== invalidationEpoch) {
          return;
        }
        await deps.createMainWindow();
      } catch (error) {
        logError('nimi-app-session-reset', error);
      } finally {
        if (myEpoch === invalidationEpoch) {
          resettingRenderer = false;
        }
      }
    });

    teardownQueue = run.catch(() => undefined);
    return run;
  };

  const handleBeforeQuit = (): Promise<void> => {
    quitting = true;
    invalidationEpoch += 1;
    pendingWindowRecreate = false;
    resettingRenderer = false;

    const stoppingBackend = activeBackend;
    activeBackend = undefined;
    activeCompanion = undefined;

    const run = teardownQueue.then(async () => {
      if (stoppingBackend) {
        await stoppingBackend.stopAsync();
      }
    });

    teardownQueue = run.catch(() => undefined);
    return run;
  };

  return {
    getBackend: () => activeBackend,
    getStorageCompanion: () => activeCompanion,
    isResettingRenderer: () => resettingRenderer,
    isQuitting: () => quitting,
    startBackend,
    ensureBackend,
    handleSessionInvalidated,
    handleBeforeQuit,
  };
}
