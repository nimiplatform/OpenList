import { registerNimiShellElements } from '@nimiplatform/app-shell/runtime';

export {
  attachOpenListScopeLifecycle,
  createOpenListShellLifecycleController,
  isExplicitSignOutSnapshot,
  isRevocationReasonCode,
  isSnapshotRevoked,
  OPENLIST_APP_ID,
  resolveNimiViewKey,
  REVOCATION_REASON_CODES,
  type NimiScopeChangeDetail,
  type OpenListScopeLifecycleHandlers,
  type OpenListShellLifecycleController,
  type OpenListShellLifecyclePhase,
  type OpenListShellLifecycleState,
} from './shell-lifecycle.js';

let initialized = false;

/**
 * Registers `<nimi-shell>` and `<nimi-model-pill>` once for the native Electron
 * renderer and ensures `#nimi-shell-bootstrap` is present. Passive startup only —
 * never opens Nimi Center or interrupts the local OpenList server or Web UI.
 */
export function initNimiShellForNativeRenderer(): void {
  if (initialized || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  if (
    !document.getElementById('nimi-shell-bootstrap')
    && typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== 'undefined'
  ) {
    const script = document.createElement('script');
    script.type = 'application/json';
    script.id = 'nimi-shell-bootstrap';
    script.textContent = JSON.stringify(__NIMI_APP_SHELL_BOOTSTRAP__);
    document.head.appendChild(script);
  }

  registerNimiShellElements();
}
