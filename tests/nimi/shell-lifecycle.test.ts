// @vitest-environment happy-dom
import type { NimiAppScope, NimiAppSessionSnapshot, NimiShellElement } from '@nimiplatform/app-shell';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createOpenListShellLifecycleController,
  isExplicitSignOutSnapshot,
  isSnapshotRevoked,
  resolveNimiViewKey,
  REVOCATION_REASON_CODES,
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
    pendingRevocation: false,
    webView: null,
  };
}

class FakeShellElement extends EventTarget {
  scope: NimiAppScope | null = null;
  snapshot: NimiAppSessionSnapshot | null = null;

  emitRevoked(reasonCode?: string): void {
    this.dispatchEvent(new CustomEvent('nimi:revoked', { detail: { reasonCode } }));
  }

  emitScopeChange(detail: {
    scope: NimiAppScope | null;
    viewKey: string | null;
    retained: boolean;
    reason: string;
  }): void {
    this.scope = detail.scope;
    this.dispatchEvent(new CustomEvent('nimi:scope-change', { detail }));
  }

  emitStateChange(snapshot: NimiAppSessionSnapshot): void {
    this.snapshot = snapshot;
    this.scope = snapshot.runtime.status === 'connected'
      ? snapshot.runtime.scope
      : snapshot.webView?.scope ?? null;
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

describe('OpenList @nimiplatform/app-shell@0.27.0 Desktop lifecycle', () => {
  it('enforces unified viewKey precedence without comparing scope.viewKey vs webView.viewKey or identity.viewKey', () => {
    const scope = makeScope('connection-7');
    const desktopConnected = makeDesktopConnectedSnapshot(scope);
    const webRetained: NimiAppSessionSnapshot = {
      ...desktopConnected,
      runtime: { status: 'recovering' },
      webView: { viewKey: 'web-1-3', scope: null },
    };

    // 1. ev.detail.viewKey wins when present.
    expect(resolveNimiViewKey({ detailViewKey: 'explicit-key', snapshot: webRetained, scope })).toBe('explicit-key');
    // 2. snapshot.webView.viewKey wins over scope.viewKey.
    expect(resolveNimiViewKey({ detailViewKey: null, snapshot: webRetained, scope })).toBe('web-1-3');
    // 3. scope.viewKey is used on Desktop when webView is null.
    expect(resolveNimiViewKey({ detailViewKey: null, snapshot: desktopConnected, scope })).toBe('connection-7');
    // 4. Null when none present (never falls back to identity.viewKey!).
    expect(resolveNimiViewKey({ detailViewKey: null, snapshot: desktopConnected, scope: null })).toBeNull();
  });

  it('treats pendingRevocation and all 6 canonical REVOCATION_REASON_CODES as revocation-first', () => {
    const expectedCodes = [
      'RUNTIME_CLIENT_SOURCE_PAUSED',
      'RUNTIME_CLIENT_NOT_ADMITTED',
      'SOURCE_NOT_ALLOWED',
      'RUNTIME_CLIENT_CONTEXT_INVALID',
      'PRIMARY_RUNTIME_BINDING_CHANGED',
      'RUNTIME_CLIENT_SOURCE_CHANGED',
    ];
    expect([...REVOCATION_REASON_CODES].sort()).toEqual([...expectedCodes].sort());

    for (const reasonCode of expectedCodes) {
      const shell = new FakeShellElement();
      const onAccountRevoked = vi.fn();
      const controller = createOpenListShellLifecycleController(shell, { onAccountRevoked });

      const scope = makeScope('connection-1');
      const connectedSnap = makeDesktopConnectedSnapshot(scope);
      shell.snapshot = connectedSnap;
      shell.emitScopeChange({ scope, viewKey: scope.viewKey, retained: false, reason: 'connected' });
      shell.emitStateChange(connectedSnap);
      expect(controller.getState().phase).toBe('connected');

      const revokedSnap: NimiAppSessionSnapshot = {
        identity: { status: 'signed-out' },
        runtime: { status: 'unavailable' },
        busy: 'none',
        issue: {
          area: 'runtime',
          message: `Revoked: ${reasonCode}`,
          reasonCode,
        },
        pendingRevocation: false,
        webView: null,
      };
      expect(isSnapshotRevoked(revokedSnap)).toBe(true);
      shell.emitStateChange(revokedSnap);

      expect(controller.getState()).toMatchObject({
        phase: 'revoked',
        scope: null,
        viewKey: null,
        retained: false,
        revocationLatched: true,
        reasonCode,
      });
      expect(onAccountRevoked).toHaveBeenCalledTimes(1);
      controller.destroy();
    }

    // Also test pendingRevocation: true even when issue is null and runtime looks connected.
    const pendingShell = new FakeShellElement();
    const pendingRevoked = vi.fn();
    const pendingController = createOpenListShellLifecycleController(pendingShell, {
      onAccountRevoked: pendingRevoked,
    });
    const pendingSnap: NimiAppSessionSnapshot = {
      ...makeDesktopConnectedSnapshot(makeScope('connection-2')),
      pendingRevocation: true,
    };
    expect(isSnapshotRevoked(pendingSnap)).toBe(true);
    pendingShell.emitStateChange(pendingSnap);
    expect(pendingController.getState()).toMatchObject({
      phase: 'revoked',
      scope: null,
      revocationLatched: true,
    });
    expect(pendingRevoked).toHaveBeenCalledTimes(1);
    pendingController.destroy();
  });

  it('preserves active revocationLatched on non-explicit identity: signed-out and clears ONLY on explicit runtime.reason === signed-out', () => {
    const shell = new FakeShellElement();
    const onAccountRevoked = vi.fn();
    const controller = createOpenListShellLifecycleController(shell, { onAccountRevoked });

    // Start connected on Desktop.
    const scope = makeScope('connection-1');
    const connectedSnap = makeDesktopConnectedSnapshot(scope);
    shell.snapshot = connectedSnap;
    shell.emitScopeChange({ scope, viewKey: scope.viewKey, retained: false, reason: 'connected' });
    shell.emitStateChange(connectedSnap);
    expect(controller.getState().phase).toBe('connected');
    expect(controller.getState().revocationLatched).toBe(false);

    // Same-tick Desktop unexpected sign-out sequence emitted by app-shell@0.27.0:
    // 1. nimi:revoked -> 2. nimi:scope-change(reason: 'revoked') -> 3. nimi:state-change(identity: 'signed-out', runtime.reason !== 'signed-out').
    const unexpectedSignOutSnap: NimiAppSessionSnapshot = {
      identity: { status: 'signed-out' },
      runtime: { status: 'unavailable' },
      busy: 'none',
      issue: {
        area: 'runtime',
        message: 'Check your Nimi Home account and App access.',
        reasonCode: 'LOCAL_APP_SESSION_UNBOUND',
      },
      pendingRevocation: false,
      webView: null,
    };
    shell.snapshot = unexpectedSignOutSnap;
    shell.emitRevoked('LOCAL_APP_SESSION_UNBOUND');
    shell.emitScopeChange({ scope: null, viewKey: null, retained: false, reason: 'revoked' });
    shell.emitStateChange(unexpectedSignOutSnap);

    // Latch MUST survive same-tick non-explicit identity: signed-out!
    expect(controller.getState()).toMatchObject({
      phase: 'revoked',
      scope: null,
      viewKey: null,
      retained: false,
      revocationLatched: true,
    });
    expect(onAccountRevoked).toHaveBeenCalledTimes(1);

    // Another non-explicit signed-out (runtime: disconnected, reason undefined) MUST preserve latch.
    shell.emitStateChange({
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected' },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      webView: null,
    });
    expect(controller.getState().revocationLatched).toBe(true);
    expect(controller.getState().phase).toBe('revoked');

    // Explicit runtime.reason === 'signed-out' WITH pendingRevocation: true MUST NOT clear latch.
    const explicitWithPending: NimiAppSessionSnapshot = {
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      busy: 'none',
      issue: null,
      pendingRevocation: true,
      webView: null,
    };
    expect(isExplicitSignOutSnapshot(explicitWithPending)).toBe(false);
    shell.emitStateChange(explicitWithPending);
    expect(controller.getState().revocationLatched).toBe(true);
    expect(controller.getState().phase).toBe('revoked');

    // Explicit runtime.reason === 'signed-out' WITH revocation issue.reasonCode MUST NOT clear latch.
    const explicitWithRevocationIssue: NimiAppSessionSnapshot = {
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      busy: 'none',
      issue: {
        area: 'runtime',
        message: 'Source not allowed',
        reasonCode: 'SOURCE_NOT_ALLOWED',
      },
      pendingRevocation: false,
      webView: null,
    };
    expect(isExplicitSignOutSnapshot(explicitWithRevocationIssue)).toBe(false);
    shell.emitStateChange(explicitWithRevocationIssue);
    expect(controller.getState().revocationLatched).toBe(true);
    expect(controller.getState().phase).toBe('revoked');

    // ONLY explicit runtime.reason === 'signed-out' with pendingRevocation === false and no revocation issue clears latch!
    const cleanExplicitSignOut: NimiAppSessionSnapshot = {
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      webView: null,
    };
    expect(isExplicitSignOutSnapshot(cleanExplicitSignOut)).toBe(true);
    shell.emitStateChange(cleanExplicitSignOut);
    expect(controller.getState()).toMatchObject({
      phase: 'signed-out',
      scope: null,
      viewKey: null,
      retained: false,
      revocationLatched: false,
    });

    controller.destroy();
  });

  it('keeps Desktop webView === null consistent across nimi:scope-change and same-tick nimi:state-change', () => {
    const shell = new FakeShellElement();
    const stateLog: Array<{ phase: string; viewKey: string | null; retained: boolean }> = [];
    const controller = createOpenListShellLifecycleController(shell, {
      onStateChange: (s) => {
        stateLog.push({ phase: s.phase, viewKey: s.viewKey, retained: s.retained });
      },
    });

    // Connected on Desktop (webView === null, viewKey === 'connection-1').
    const scope = makeScope('connection-1');
    const connectedSnap = makeDesktopConnectedSnapshot(scope);
    shell.snapshot = connectedSnap;
    shell.emitScopeChange({ scope, viewKey: 'connection-1', retained: false, reason: 'connected' });
    const afterScopeConnect = controller.getState();
    shell.emitStateChange(connectedSnap);
    const afterStateConnect = controller.getState();
    expect(afterScopeConnect).toEqual(afterStateConnect);
    expect(afterStateConnect).toMatchObject({
      phase: 'connected',
      viewKey: 'connection-1',
      retained: false,
      revocationLatched: false,
    });

    // Desktop disconnect with webView === null (manual-disconnect): identical across scope-change & state-change.
    const disconnectedSnap: NimiAppSessionSnapshot = {
      identity: connectedSnap.identity,
      runtime: { status: 'disconnected', reason: 'manual-disconnect' },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      webView: null,
    };
    shell.snapshot = disconnectedSnap;
    shell.emitScopeChange({ scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' });
    const afterScopeDisconnect = controller.getState();
    shell.emitStateChange(disconnectedSnap);
    const afterStateDisconnect = controller.getState();
    expect(afterScopeDisconnect).toEqual(afterStateDisconnect);
    expect(afterStateDisconnect).toMatchObject({
      phase: 'disconnected',
      scope: null,
      viewKey: null,
      retained: false,
      revocationLatched: false,
    });

    // Retained webView transient disconnect (webView !== null): identical across scope-change & state-change.
    const retainedSnap: NimiAppSessionSnapshot = {
      identity: connectedSnap.identity,
      runtime: { status: 'recovering' },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      webView: { viewKey: 'web-1-2', scope: null },
    };
    shell.snapshot = retainedSnap;
    shell.emitScopeChange({ scope: null, viewKey: 'web-1-2', retained: true, reason: 'transient-disconnect' });
    const afterScopeRetained = controller.getState();
    shell.emitStateChange(retainedSnap);
    const afterStateRetained = controller.getState();
    expect(afterScopeRetained).toEqual(afterStateRetained);
    expect(afterStateRetained).toMatchObject({
      phase: 'transient-disconnect',
      scope: null,
      viewKey: 'web-1-2',
      retained: true,
      revocationLatched: false,
    });

    // Zero duplicate oscillation transitions!
    expect(stateLog).toEqual([
      { phase: 'connected', viewKey: 'connection-1', retained: false },
      { phase: 'disconnected', viewKey: null, retained: false },
      { phase: 'transient-disconnect', viewKey: 'web-1-2', retained: true },
    ]);

    controller.destroy();
  });

  it('preserves Copilot output on transient disconnect and clears private account output on revocation/sign-out', async () => {
    document.body.innerHTML = '<div id="app"></div><nimi-shell app-id="io.github.nimiplatform.openlist"></nimi-shell>';
    const appMount = document.getElementById('app')!;
    const shell = document.querySelector('nimi-shell')!;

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

    // Transient disconnect (retained: true) MUST preserve Copilot output.
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, viewKey: 'web-1-1', retained: true, reason: 'transient-disconnect' },
      }),
    );
    expect(controller.getOutputText()).toContain('Grounded Plan');

    // Genuine revocation MUST clear private Copilot output while keeping the OpenList viewport intact.
    shell.dispatchEvent(new CustomEvent('nimi:revoked', { detail: { reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' } }));
    expect(controller.getOutputText()).toBe('');
    expect(document.querySelector('[data-testid="openlist-viewport"]')?.tagName).toBe('IFRAME');

    controller.destroy();
  });

  it('blocks storage.v1 provider registration when snapshot is revoked or pendingRevocation', () => {
    const shell = new FakeShellElement();
    const registerProvider = vi.fn();
    const fakeScope = makeScope('connection-1', {
      localIntegrationProvider: { registerProvider },
    });
    shell.scope = fakeScope;
    shell.snapshot = {
      ...makeDesktopConnectedSnapshot(fakeScope),
      pendingRevocation: true,
    };

    const detach = attachOpenListStorageProvider({
      shell: shell as unknown as NimiShellElement,
      executor: vi.fn(),
    });

    expect(registerProvider).not.toHaveBeenCalled();
    detach();
  });
});
