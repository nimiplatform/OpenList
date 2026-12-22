// @vitest-environment happy-dom
import type { NimiAppScope, NimiAppSessionSnapshot, NimiShellElement } from '@nimiplatform/app-shell';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createOpenListShellLifecycleController,
} from '../../src/nimi/shell-lifecycle.js';
import { attachOpenListStorageProvider } from '../../src/nimi/storage-provider.js';
import { mountOpenListOverlayApp } from '../../src/overlay/app.js';
import type { OpenListStorageSnapshot } from '../../src/nimi/openlist-api.js';

function makeScope(viewKey = 'connection-1', client: unknown = {}): NimiAppScope {
  const ac = new AbortController();
  return {
    client: client as NimiAppScope['client'],
    features: {
      ai: true,
      modelSettings: true,
      localAgents: false,
      agentManagement: false,
    } as unknown as NimiAppScope['features'],
    signal: ac.signal,
    viewKey,
  };
}

function makeDesktopConnectedSnapshot(scope: NimiAppScope): NimiAppSessionSnapshot {
  const identityAc = new AbortController();
  return {
    webView: null,
    pendingRevocation: false,
    identity: {
      status: 'signed-in',
      user: { displayName: 'Tester', accountId: 'acc-1' },
      viewKey: 'identity-1',
      signal: identityAc.signal,
    },
    runtime: {
      status: 'connected',
      scope,
    },
    busy: 'none',
    issue: null,
    revoked: false,
    view: { viewKey: scope.viewKey, scope },
  };
}

class FakeShellElement extends EventTarget {
  scope: NimiAppScope | null = null;
  snapshot: NimiAppSessionSnapshot | null = null;

  emitStateChange(snapshot: NimiAppSessionSnapshot): void {
    this.snapshot = snapshot;
    this.scope = snapshot.view?.scope ?? null;
    this.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot } }));
  }
}

const MOCK_OPENLIST_SNAPSHOT: OpenListStorageSnapshot = {
  capturedAt: '2026-12-22T02:00:00.000Z',
  version: 'v4.2.10',
  dataDir: 'C:\\temp\\openlist-data',
  defaultFilesDir: 'C:\\temp\\openlist-data\\files',
  port: 54321,
  activePath: '/local-files',
  mounts: [
    {
      id: 1,
      mountPath: '/local-files',
      driver: 'Local',
      status: 'work',
      disabled: false,
      remark: 'Default local folder',
      order: 0,
      cacheExpiration: 30,
      webProxy: false,
      webdavPolicy: 'native_proxy',
      modified: '2026-12-22T02:00:00Z',
      totalSpace: null,
      usedSpace: null,
      freeSpace: null,
    },
  ],
  activeListing: {
    path: '/local-files',
    provider: 'Local',
    total: 0,
    write: true,
    items: [],
  },
  listingError: null,
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('OpenList @nimiplatform/app-shell@0.28.0 Desktop lifecycle', () => {
  it('keeps a cold signed-out startup quiet', () => {
    const shell = new FakeShellElement();
    shell.snapshot = {
      identity: { status: 'signed-out' }, runtime: { status: 'disconnected' }, busy: 'none',
      view: null, webView: null, revoked: false, pendingRevocation: false, issue: null,
    };
    const onAccountRevoked = vi.fn();
    const controller = createOpenListShellLifecycleController(shell, { onAccountRevoked });
    expect(controller.getState().phase).toBe('signed-out');
    expect(onAccountRevoked).not.toHaveBeenCalled();
    controller.destroy();
  });

  it('starts with an admitted Desktop scope and never duplicates same-view callbacks', () => {
    const shell = new FakeShellElement();
    const scope = makeScope();
    const initial = makeDesktopConnectedSnapshot(scope);
    shell.snapshot = initial;
    const onConnected = vi.fn();
    const onAccountRevoked = vi.fn();
    const controller = createOpenListShellLifecycleController(shell, { onConnected, onAccountRevoked });
    expect(controller.getState().viewKey).toBe(scope.viewKey);
    shell.emitStateChange(initial);
    expect(onConnected).toHaveBeenCalledTimes(1);
    shell.emitStateChange({ ...initial, view: null, runtime: { status: 'disconnected' } });
    expect(controller.getState().phase).toBe('disconnected');
    expect(onAccountRevoked).not.toHaveBeenCalled();
    shell.emitStateChange({ ...initial, view: null, revoked: true });
    expect(controller.getState().phase).toBe('revoked');
    shell.emitStateChange({ ...initial, view: null, revoked: true, identity: { status: 'signed-out' } });
    expect(onAccountRevoked).toHaveBeenCalledTimes(1);
    controller.destroy();
    shell.emitStateChange(initial);
    expect(controller.getState().scope).toBeNull();
  });

  it('preserves Copilot output on transient disconnect and clears private account output on revocation/sign-out', async () => {
    document.body.innerHTML = '<div id="app"></div><nimi-shell app-id="io.github.nimiplatform.openlist"></nimi-shell>';
    const appMount = document.getElementById('app')!;
    const shell = document.querySelector('nimi-shell')!;
    const initial = makeDesktopConnectedSnapshot(makeScope());
    Object.assign(shell, { snapshot: initial });

    const streamTurn = vi.fn().mockResolvedValue({
      cancel: vi.fn(),
      async *[Symbol.asyncIterator]() {
        yield { type: 'delta', text: '### Grounded Plan\n- Keep /local-files clean' };
        yield { type: 'completed' };
      },
    });

    const controller = mountOpenListOverlayApp(appMount, {
      skipIframeBoot: true,
      fetchSnapshot: vi.fn().mockResolvedValue(MOCK_OPENLIST_SNAPSHOT),
      requireRuntime: vi.fn().mockResolvedValue({
        ok: true,
        scope: makeScope('connection-1', { ai: { text: { streamTurn } } }),
      }) as never,
    });

    controller.openDrawer('organize');
    await new Promise((resolve) => setTimeout(resolve, 10));

    const runBtn = document.querySelector('[data-testid="nimi-copilot-run"]') as HTMLButtonElement;
    runBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(controller.getOutputText()).toContain('Grounded Plan');

    const view = { viewKey: 'web-1-1', scope: null };
    Object.assign(shell, { snapshot: { ...initial, runtime: { status: 'recovering' }, view, webView: view } });
    shell.dispatchEvent(new Event('nimi:state-change'));
    expect(controller.getOutputText()).toContain('Grounded Plan');

    // Genuine revocation MUST clear private Copilot output while keeping the OpenList viewport intact.
    Object.assign(shell, { snapshot: { ...initial, view: null, revoked: true } });
    shell.dispatchEvent(new Event('nimi:state-change'));
    expect(controller.getOutputText()).toBe('');
    expect(document.querySelector('[data-testid="openlist-viewport"]')?.tagName).toBe('IFRAME');

    controller.destroy();
  });

  it('blocks storage registration on revoked startup and registers exactly once after admission', async () => {
    const shell = new FakeShellElement();
    const registerProvider = vi.fn().mockResolvedValue({ targetRef: 'storage' });
    const unregisterProvider = vi.fn().mockResolvedValue({});
    const scope = makeScope('connection-1', {
      auth: {},
      integration: { registerProvider, unregisterProvider, pollProvider: vi.fn(), completeProvider: vi.fn() },
    });
    const connected = makeDesktopConnectedSnapshot(scope);
    shell.snapshot = { ...connected, revoked: true, view: null };
    const detach = attachOpenListStorageProvider({ shell: shell as unknown as NimiShellElement, executor: vi.fn() });
    expect(registerProvider).not.toHaveBeenCalled();
    shell.emitStateChange(connected);
    shell.emitStateChange(connected);
    expect(registerProvider).toHaveBeenCalledTimes(1);
    shell.emitStateChange({ ...connected, revoked: true, view: null, issue: null });
    await vi.waitFor(() => expect(unregisterProvider).toHaveBeenCalledWith({ targetRef: 'storage' }));
    detach();
  });
});
