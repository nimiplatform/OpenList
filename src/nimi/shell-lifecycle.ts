import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiScopeChangeReason,
} from '@nimiplatform/app-shell';

export const OPENLIST_APP_ID = 'io.github.nimiplatform.openlist';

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

/** Keep the local OpenList viewport alive while the Nimi storage provider is detached. */
export function createOpenListShellLifecycleController(
  shellElement: EventTarget | null,
  handlers: OpenListScopeLifecycleHandlers,
): OpenListShellLifecycleController {
  let state: OpenListShellLifecycleState = {
    phase: 'disconnected', scope: null, viewKey: null, retained: false,
    revocationLatched: false, reasonCode: null,
  };
  const getState = () => state;
  if (!shellElement) return { getState, destroy: () => undefined };
  const shell = shellElement as EventTarget & { readonly snapshot?: NimiAppSessionSnapshot };
  let identityKey: string | null = null;

  const sync = () => {
    if (!shell.snapshot) return;
    const { identity, runtime, revoked, issue, view } = shell.snapshot;
    const nextIdentity = identity.status === 'signed-in' ? identity.viewKey : null;
    const hadIdentity = identityKey !== null;
    const replaced = identityKey !== null && nextIdentity !== null && identityKey !== nextIdentity;
    identityKey = nextIdentity;
    const scope = revoked ? null : view?.scope ?? null;
    const viewKey = revoked ? null : view?.viewKey ?? null;
    const phase = revoked ? 'revoked' : identity.status === 'signed-out' ? 'signed-out'
      : scope ? 'connected' : view ? 'transient-disconnect' : 'disconnected';
    const before = state;
    if (!replaced && before.phase === phase && before.scope === scope && before.viewKey === viewKey) return;
    const retained = phase === 'transient-disconnect';
    const reasonCode = issue?.reasonCode ?? null;
    state = { phase, viewKey, scope, retained, revocationLatched: revoked, reasonCode };
    handlers.onStateChange?.(state);
    if (replaced) {
      handlers.onAccountRevoked?.({ scope: null, viewKey: null, retained: false, reason: 'session-changed' }, state);
    }
    if (phase === 'revoked' || phase === 'signed-out') {
      if (phase === 'signed-out' && (!hadIdentity || before.phase === 'revoked')) return;
      handlers.onAccountRevoked?.({ scope: null, viewKey: null, retained: false, reason: phase,
        ...(reasonCode ? { reasonCode } : {}) }, state);
    } else if (scope) {
      handlers.onConnected?.({ scope, viewKey, retained: false, reason: 'connected' }, state);
    } else if (retained) {
      handlers.onTransientDisconnect?.({ scope, viewKey, retained, reason: 'transient-disconnect' }, state);
    } else {
      const reason = runtime.status === 'disconnected' && runtime.reason === 'manual-disconnect'
        ? 'manual-disconnect' : 'session-changed';
      handlers.onDisconnected?.({ scope, viewKey, retained, reason }, state);
    }
  };

  shell.addEventListener('nimi:ready', sync);
  shell.addEventListener('nimi:state-change', sync);
  sync();
  return {
    getState,
    destroy() {
      shell.removeEventListener('nimi:ready', sync);
      shell.removeEventListener('nimi:state-change', sync);
    },
  };
}

export function attachOpenListScopeLifecycle(
  shellElement: EventTarget | null,
  handlers: OpenListScopeLifecycleHandlers,
): () => void {
  return createOpenListShellLifecycleController(shellElement, handlers).destroy;
}
