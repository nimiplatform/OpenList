import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiScopeChangeReason,
} from '@nimiplatform/app-shell';

export const OPENLIST_APP_ID = 'io.github.nimiplatform.openlist';

/**
 * Canonical revocation / pause reason codes from `@nimiplatform/app-shell@0.27.0`.
 */
export const REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

export interface NimiScopeChangeDetail {
  readonly scope: NimiAppScope | null;
  readonly viewKey?: string | null;
  readonly retained?: boolean;
  readonly reason?: NimiScopeChangeReason | string;
  readonly reasonCode?: string;
}

export type OpenListShellLifecyclePhase =
  | 'connected'
  | 'transient-disconnect'
  | 'disconnected'
  | 'signed-out'
  | 'revoked';

export interface OpenListShellLifecycleState {
  readonly phase: OpenListShellLifecyclePhase;
  readonly scope: NimiAppScope | null;
  readonly viewKey: string | null;
  readonly retained: boolean;
  readonly revocationLatched: boolean;
  readonly reasonCode: string | null;
}

export interface OpenListScopeLifecycleHandlers {
  readonly onConnected?: (detail: NimiScopeChangeDetail, state: OpenListShellLifecycleState) => void;
  readonly onTransientDisconnect?: (detail: NimiScopeChangeDetail, state: OpenListShellLifecycleState) => void;
  readonly onDisconnected?: (detail: NimiScopeChangeDetail, state: OpenListShellLifecycleState) => void;
  readonly onAccountRevoked?: (detail: NimiScopeChangeDetail, state: OpenListShellLifecycleState) => void;
  readonly onStateChange?: (state: OpenListShellLifecycleState) => void;
}

export interface OpenListShellLifecycleController {
  readonly getState: () => OpenListShellLifecycleState;
  readonly destroy: () => void;
}

interface ShellLikeTarget extends EventTarget {
  readonly scope?: NimiAppScope | null;
  readonly snapshot?: NimiAppSessionSnapshot | null;
}

/**
 * Unified `viewKey` resolution precedence for `@nimiplatform/app-shell@0.27.0`.
 * Never compares `scope.viewKey` (`connection-*`) against `webView.viewKey` or `identity.viewKey`.
 */
export function resolveNimiViewKey(input: {
  readonly detailViewKey?: string | null;
  readonly snapshot?: NimiAppSessionSnapshot | null;
  readonly scope?: { readonly viewKey?: string | null } | null;
}): string | null {
  return input.detailViewKey
    ?? input.snapshot?.webView?.viewKey
    ?? input.scope?.viewKey
    ?? null;
}

export function isRevocationReasonCode(reasonCode: unknown): boolean {
  return typeof reasonCode === 'string' && REVOCATION_REASON_CODES.has(reasonCode);
}

export function isSnapshotRevoked(snapshot: NimiAppSessionSnapshot | null | undefined): boolean {
  if (!snapshot) {
    return false;
  }
  return snapshot.pendingRevocation === true || isRevocationReasonCode(snapshot.issue?.reasonCode);
}

export function isExplicitSignOutSnapshot(snapshot: NimiAppSessionSnapshot | null | undefined): boolean {
  if (!snapshot) {
    return false;
  }
  return (
    snapshot.runtime.status === 'disconnected'
    && snapshot.runtime.reason === 'signed-out'
    && snapshot.pendingRevocation !== true
    && !isRevocationReasonCode(snapshot.issue?.reasonCode)
  );
}

function readShellSnapshot(target: EventTarget): NimiAppSessionSnapshot | null {
  const candidate = (target as ShellLikeTarget).snapshot;
  if (candidate && typeof candidate === 'object' && 'identity' in candidate && 'runtime' in candidate) {
    return candidate;
  }
  return null;
}

function readShellScope(target: EventTarget): NimiAppScope | null {
  const candidate = (target as ShellLikeTarget).scope;
  return candidate ?? null;
}

function isSameLifecycleState(a: OpenListShellLifecycleState, b: OpenListShellLifecycleState): boolean {
  return (
    a.phase === b.phase
    && a.scope === b.scope
    && a.viewKey === b.viewKey
    && a.retained === b.retained
    && a.revocationLatched === b.revocationLatched
    && a.reasonCode === b.reasonCode
  );
}

/**
 * Attaches `@nimiplatform/app-shell@0.27.0`-compliant passive lifecycle handling to `<nimi-shell>`.
 *
 * - Unified `viewKey` precedence (`ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`).
 * - Revocation-first (`snapshot.pendingRevocation` + all 6 canonical `REVOCATION_REASON_CODES`).
 * - Preserves active `revocationLatched` across same-tick non-explicit `identity: signed-out`
 *   snapshots (`runtime.reason !== 'signed-out'`), and only clears the latch on explicit
 *   `runtime.reason === 'signed-out'` (with `pendingRevocation === false` and no revocation
 *   `issue.reasonCode`) or genuine fresh connected re-admission.
 * - Keeps Desktop `webView === null` state consistent across `nimi:scope-change` and same-tick
 *   `nimi:state-change`.
 */
export function createOpenListShellLifecycleController(
  shellElement: EventTarget | null,
  handlers: OpenListScopeLifecycleHandlers,
): OpenListShellLifecycleController {
  let state: OpenListShellLifecycleState = Object.freeze({
    phase: 'disconnected',
    scope: null,
    viewKey: null,
    retained: false,
    revocationLatched: false,
    reasonCode: null,
  });

  if (!shellElement) {
    return {
      getState: () => state,
      destroy: () => undefined,
    };
  }

  let accountClearedForState = false;
  let lastConnectedScope: NimiAppScope | null = null;

  const commitState = (next: OpenListShellLifecycleState): boolean => {
    const frozen = Object.freeze(next);
    if (isSameLifecycleState(state, frozen)) {
      return false;
    }
    state = frozen;
    handlers.onStateChange?.(state);
    return true;
  };

  const enterRevoked = (reasonCode: string | null): void => {
    const shouldNotify = !accountClearedForState || state.phase !== 'revoked';
    accountClearedForState = true;
    lastConnectedScope = null;
    commitState({
      phase: 'revoked',
      scope: null,
      viewKey: null,
      retained: false,
      revocationLatched: true,
      reasonCode: reasonCode ?? state.reasonCode,
    });
    if (shouldNotify) {
      handlers.onAccountRevoked?.(
        {
          scope: null,
          viewKey: null,
          retained: false,
          reason: 'revoked',
          ...(state.reasonCode ? { reasonCode: state.reasonCode } : {}),
        },
        state,
      );
    }
  };

  const enterExplicitSignedOut = (): void => {
    const shouldNotify = !accountClearedForState || (state.phase !== 'signed-out' && state.phase !== 'revoked');
    accountClearedForState = true;
    lastConnectedScope = null;
    commitState({
      phase: 'signed-out',
      scope: null,
      viewKey: null,
      retained: false,
      revocationLatched: false,
      reasonCode: null,
    });
    if (shouldNotify) {
      handlers.onAccountRevoked?.(
        {
          scope: null,
          viewKey: null,
          retained: false,
          reason: 'signed-out',
        },
        state,
      );
    }
  };

  const enterConnected = (scope: NimiAppScope, viewKey: string | null): void => {
    const isNewScope = lastConnectedScope !== scope;
    accountClearedForState = false;
    lastConnectedScope = scope;
    commitState({
      phase: 'connected',
      scope,
      viewKey,
      retained: false,
      revocationLatched: false,
      reasonCode: null,
    });
    if (isNewScope) {
      handlers.onConnected?.(
        {
          scope,
          viewKey,
          retained: false,
          reason: 'connected',
        },
        state,
      );
    }
  };

  const applySnapshot = (snapshot: NimiAppSessionSnapshot): void => {
    // 1. Revocation-first: pendingRevocation or any canonical REVOCATION_REASON_CODES latches immediately.
    if (isSnapshotRevoked(snapshot)) {
      enterRevoked(snapshot.issue?.reasonCode ?? null);
      return;
    }

    // 2. Explicit sign-out (`runtime.reason === 'signed-out'` with no pendingRevocation or revocation issue)
    //    is the only disconnected path that clears an active `revocationLatched`.
    if (isExplicitSignOutSnapshot(snapshot)) {
      enterExplicitSignedOut();
      return;
    }

    // 3. Non-explicit `identity.status === 'signed-out'` (`runtime.reason !== 'signed-out'`):
    //    MUST preserve an active `revocationLatched` and latch unexpected session loss from a live session.
    if (snapshot.identity.status === 'signed-out') {
      const hadLiveSession = state.phase === 'connected' || state.phase === 'transient-disconnect';
      lastConnectedScope = null;
      if (state.revocationLatched || hadLiveSession) {
        enterRevoked(state.reasonCode ?? snapshot.issue?.reasonCode ?? null);
        return;
      }
      commitState({
        phase: 'signed-out',
        scope: null,
        viewKey: null,
        retained: false,
        revocationLatched: false,
        reasonCode: snapshot.issue?.reasonCode ?? null,
      });
      return;
    }

    const snapshotScope = snapshot.runtime.status === 'connected'
      ? snapshot.runtime.scope
      : snapshot.webView?.scope ?? null;
    const viewKey = resolveNimiViewKey({ snapshot, scope: snapshotScope });

    // 4. Genuine connected session re-admits cleanly.
    if (
      snapshotScope
      && !snapshotScope.signal.aborted
      && snapshot.runtime.status === 'connected'
      && snapshot.identity.status === 'signed-in'
    ) {
      enterConnected(snapshotScope, viewKey);
      return;
    }

    // 5. While disconnected/checking/unavailable, preserve active revocationLatched.
    lastConnectedScope = null;
    if (state.revocationLatched) {
      commitState({
        phase: 'revoked',
        scope: null,
        viewKey: null,
        retained: false,
        revocationLatched: true,
        reasonCode: state.reasonCode,
      });
      return;
    }

    // 6. Retained webView vs Desktop `webView === null` consistency.
    if (snapshot.webView !== null) {
      const wasTransient = state.phase === 'transient-disconnect' && state.viewKey === viewKey;
      commitState({
        phase: 'transient-disconnect',
        scope: null,
        viewKey,
        retained: true,
        revocationLatched: false,
        reasonCode: snapshot.issue?.reasonCode ?? null,
      });
      if (!wasTransient) {
        handlers.onTransientDisconnect?.(
          {
            scope: null,
            viewKey,
            retained: true,
            reason: 'transient-disconnect',
          },
          state,
        );
      }
      return;
    }

    // Desktop (`webView === null`): consistent non-retained disconnected state.
    const wasDisconnected = state.phase === 'disconnected' && state.viewKey === null && !state.retained;
    commitState({
      phase: 'disconnected',
      scope: null,
      viewKey: null,
      retained: false,
      revocationLatched: false,
      reasonCode: snapshot.issue?.reasonCode ?? null,
    });
    if (!wasDisconnected) {
      handlers.onDisconnected?.(
        {
          scope: null,
          viewKey: null,
          retained: false,
          reason: snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'manual-disconnect'
            ? 'manual-disconnect'
            : 'session-changed',
        },
        state,
      );
    }
  };

  const handleScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<NimiScopeChangeDetail>).detail;
    if (!detail) {
      return;
    }

    const snapshot = readShellSnapshot(shellElement);
    const viewKey = resolveNimiViewKey({
      detailViewKey: detail.viewKey,
      snapshot,
      scope: detail.scope,
    });

    // Revocation-first across both event reason and shell snapshot.
    if (detail.reason === 'revoked' || isRevocationReasonCode(detail.reasonCode) || isSnapshotRevoked(snapshot)) {
      enterRevoked(detail.reasonCode ?? snapshot?.issue?.reasonCode ?? null);
      return;
    }

    if (
      detail.scope
      && !detail.scope.signal?.aborted
      && (!snapshot || (snapshot.identity.status === 'signed-in' && snapshot.runtime.status === 'connected'))
    ) {
      enterConnected(detail.scope, viewKey);
      return;
    }

    if (detail.reason === 'signed-out' && detail.retained !== true) {
      if (snapshot) {
        if (isExplicitSignOutSnapshot(snapshot)) {
          enterExplicitSignedOut();
          return;
        }
        if (state.revocationLatched) {
          enterRevoked(state.reasonCode ?? snapshot.issue?.reasonCode ?? null);
          return;
        }
      } else if (state.revocationLatched) {
        enterRevoked(state.reasonCode);
        return;
      }
      enterExplicitSignedOut();
      return;
    }

    if (state.revocationLatched) {
      enterRevoked(state.reasonCode);
      return;
    }

    lastConnectedScope = null;
    const isDesktopNullWebView = snapshot !== null && snapshot.webView === null;
    const isRetained = detail.retained === true && !isDesktopNullWebView;

    if (isRetained) {
      const wasTransient = state.phase === 'transient-disconnect' && state.viewKey === viewKey;
      commitState({
        phase: 'transient-disconnect',
        scope: null,
        viewKey,
        retained: true,
        revocationLatched: false,
        reasonCode: snapshot?.issue?.reasonCode ?? null,
      });
      if (!wasTransient) {
        handlers.onTransientDisconnect?.(
          {
            scope: null,
            viewKey,
            retained: true,
            reason: detail.reason ?? 'transient-disconnect',
          },
          state,
        );
      }
      return;
    }

    const disconnectedViewKey = isDesktopNullWebView ? null : viewKey;
    const wasDisconnected =
      state.phase === 'disconnected'
      && state.viewKey === disconnectedViewKey
      && !state.retained;
    commitState({
      phase: 'disconnected',
      scope: null,
      viewKey: disconnectedViewKey,
      retained: false,
      revocationLatched: false,
      reasonCode: snapshot?.issue?.reasonCode ?? null,
    });
    if (!wasDisconnected) {
      handlers.onDisconnected?.(
        {
          scope: null,
          viewKey: disconnectedViewKey,
          retained: false,
          reason: detail.reason ?? 'session-changed',
        },
        state,
      );
      if (detail.reason === 'transient-disconnect') {
        handlers.onTransientDisconnect?.(
          {
            scope: null,
            viewKey: disconnectedViewKey,
            retained: false,
            reason: 'transient-disconnect',
          },
          state,
        );
      }
    }
  };

  const handleStateChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ readonly snapshot?: NimiAppSessionSnapshot }>).detail;
    const snapshot = detail?.snapshot ?? readShellSnapshot(shellElement);
    if (!snapshot) {
      return;
    }
    applySnapshot(snapshot);
  };

  const handleRevoked = (event: Event): void => {
    const detail = (event as CustomEvent<{ readonly reasonCode?: string }>).detail;
    enterRevoked(detail?.reasonCode ?? readShellSnapshot(shellElement)?.issue?.reasonCode ?? null);
  };

  // Sync initial state if shell is already attached with a snapshot or scope.
  const initialSnapshot = readShellSnapshot(shellElement);
  if (initialSnapshot) {
    applySnapshot(initialSnapshot);
  } else {
    const initialScope = readShellScope(shellElement);
    if (initialScope && !initialScope.signal?.aborted) {
      enterConnected(initialScope, resolveNimiViewKey({ scope: initialScope }));
    }
  }

  shellElement.addEventListener('nimi:scope-change', handleScopeChange);
  shellElement.addEventListener('nimi:state-change', handleStateChange);
  shellElement.addEventListener('nimi:revoked', handleRevoked);

  return {
    getState: () => state,
    destroy: () => {
      shellElement.removeEventListener('nimi:scope-change', handleScopeChange);
      shellElement.removeEventListener('nimi:state-change', handleStateChange);
      shellElement.removeEventListener('nimi:revoked', handleRevoked);
    },
  };
}

/**
 * Attaches passive lifecycle handling to `<nimi-shell>` and returns a cleanup callback.
 */
export function attachOpenListScopeLifecycle(
  shellElement: EventTarget | null,
  handlers: OpenListScopeLifecycleHandlers,
): () => void {
  return createOpenListShellLifecycleController(shellElement, handlers).destroy;
}
