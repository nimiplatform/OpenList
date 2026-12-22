import {
  ASSISTANT_SLOT_ID,
  runStorageCopilotStream,
  type OpenListCopilotMode,
} from '../nimi/storage-copilot.js';
import {
  fetchOpenListServerInfo,
  fetchOpenListStorageSnapshot,
  openOpenListDataDirectory,
  openOpenListDefaultFilesDirectory,
  type OpenListStorageSnapshot,
} from '../nimi/openlist-api.js';
import { attachOpenListScopeLifecycle } from '../nimi/shell-lifecycle.js';

const SPARK_ICON_SVG = `<svg class="openlist-ai-trigger-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/>
  <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>
</svg>`;

const MODE_PRESETS: Record<OpenListCopilotMode, ReadonlyArray<{ readonly label: string; readonly prompt: string }>> = {
  organize: [
    {
      label: 'Folder Taxonomy',
      prompt: 'Propose a clean top-level folder taxonomy and naming convention for the files currently in this path.',
    },
    {
      label: 'Tagging & Naming Plan',
      prompt: 'Recommend canonical filename prefixes (dates, projects, versions) and lightweight tag categories for these items.',
    },
    {
      label: 'Cleanup Candidates',
      prompt: 'Identify likely duplicates, temporary artifacts, or oversized items in this listing and suggest safe archive rules.',
    },
  ],
  diagnostics: [
    {
      label: 'Full Mount Audit',
      prompt: 'Audit all configured storage mounts for errors, disabled states, cache settings, and disk usage risks.',
    },
    {
      label: 'WebDAV & Proxy Check',
      prompt: 'Review my current mount WebDAV and proxy policies and flag potential streaming or download bottlenecks.',
    },
  ],
  rules: [
    {
      label: 'Multi-Cloud Mount Map',
      prompt: 'Design a clean mount-path naming convention for local folders, WebDAV shares, S3 buckets, and cloud drives.',
    },
    {
      label: 'Cache & Access Rules',
      prompt: 'Recommend OpenList cache expiration, read-only meta rules, and guest/user permission hygiene for my mounts.',
    },
  ],
};

export interface OpenListOverlayController {
  readonly openDrawer: (mode?: OpenListCopilotMode) => void;
  readonly closeDrawer: () => void;
  readonly isDrawerOpen: () => boolean;
  readonly getMode: () => OpenListCopilotMode;
  readonly getOutputText: () => string;
  readonly destroy: () => void;
}

/**
 * Safely renders lightweight markdown prose (headings, bullets, fenced code blocks,
 * paragraphs) into DOM nodes without ever assigning untrusted raw HTML.
 */
function renderSafeMarkdownInto(container: HTMLElement, text: string, emptyHint: string): void {
  container.replaceChildren();
  const trimmed = text.trim();
  if (!trimmed) {
    const p = document.createElement('p');
    p.className = 'openlist-ai-output-empty';
    p.textContent = emptyHint;
    container.appendChild(p);
    return;
  }

  const lines = trimmed.split(/\r?\n/u);
  let activeList: HTMLUListElement | null = null;
  let inCodeBlock = false;
  let codeLines: string[] = [];

  const flushList = (): void => {
    activeList = null;
  };

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith('```')) {
      flushList();
      if (inCodeBlock) {
        const pre = document.createElement('pre');
        pre.textContent = codeLines.join('\n');
        container.appendChild(pre);
        codeLines = [];
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(rawLine);
      continue;
    }

    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/u);
    if (headingMatch?.[1]) {
      flushList();
      const h = document.createElement('h4');
      h.textContent = headingMatch[1].replace(/\*\*/gu, '');
      container.appendChild(h);
      continue;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/u);
    if (bulletMatch?.[1]) {
      if (!activeList) {
        activeList = document.createElement('ul');
        container.appendChild(activeList);
      }
      const li = document.createElement('li');
      li.textContent = bulletMatch[1].replace(/\*\*/gu, '');
      activeList.appendChild(li);
      continue;
    }

    flushList();
    const p = document.createElement('p');
    p.textContent = line.replace(/\*\*/gu, '');
    container.appendChild(p);
  }

  if (inCodeBlock && codeLines.length > 0) {
    const pre = document.createElement('pre');
    pre.textContent = codeLines.join('\n');
    container.appendChild(pre);
  }
}

export function mountOpenListOverlayApp(
  mountPoint: HTMLElement,
  options: {
    readonly skipIframeBoot?: boolean;
    readonly fetchSnapshot?: (activePath?: string) => Promise<OpenListStorageSnapshot>;
    readonly requireRuntime?: Parameters<typeof runStorageCopilotStream>[0]['requireRuntime'];
  } = {},
): OpenListOverlayController {
  mountPoint.replaceChildren();

  const loadSnapshot = options.fetchSnapshot ?? fetchOpenListStorageSnapshot;

  const root = document.createElement('div');
  root.className = 'openlist-shell-root';

  const iframe = document.createElement('iframe');
  iframe.className = 'openlist-viewport';
  iframe.dataset.testid = 'openlist-viewport';
  iframe.title = 'OpenList Web UI';

  const bootOverlay = document.createElement('div');
  bootOverlay.className = 'openlist-boot-overlay';
  if (options.skipIframeBoot) {
    bootOverlay.classList.add('is-hidden');
  }
  const spinner = document.createElement('div');
  spinner.className = 'openlist-boot-spinner';
  const bootText = document.createElement('span');
  bootText.textContent = 'Starting embedded OpenList server…';
  bootOverlay.append(spinner, bootText);

  // Subtle floating on-demand entry point (zero permanent status bar or model pills)
  const triggerBtn = document.createElement('button');
  triggerBtn.type = 'button';
  triggerBtn.className = 'openlist-ai-trigger';
  triggerBtn.dataset.testid = 'nimi-openlist-copilot-btn';
  triggerBtn.setAttribute('aria-label', 'Open Storage Copilot (Alt+O)');
  triggerBtn.setAttribute('aria-expanded', 'false');
  triggerBtn.title = 'Storage Copilot (Alt+O)';
  triggerBtn.innerHTML = `${SPARK_ICON_SVG}<span>Storage Copilot</span>`;

  // Slide-over drawer backdrop + panel
  const backdrop = document.createElement('div');
  backdrop.className = 'openlist-ai-backdrop';

  const drawer = document.createElement('aside');
  drawer.className = 'openlist-ai-drawer';
  drawer.dataset.testid = 'nimi-openlist-copilot-drawer';
  drawer.setAttribute('aria-label', 'Storage Copilot');
  drawer.setAttribute('aria-hidden', 'true');

  // Header
  const header = document.createElement('div');
  header.className = 'openlist-ai-header';
  const headerLeft = document.createElement('div');
  headerLeft.className = 'openlist-ai-header-left';
  const titleEl = document.createElement('h2');
  titleEl.className = 'openlist-ai-title';
  titleEl.textContent = 'Storage Copilot';
  const modelPill = document.createElement('nimi-model-pill');
  modelPill.setAttribute('slot-id', ASSISTANT_SLOT_ID);
  headerLeft.append(titleEl, modelPill);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'openlist-ai-close';
  closeBtn.dataset.testid = 'nimi-openlist-copilot-close';
  closeBtn.setAttribute('aria-label', 'Close drawer');
  closeBtn.textContent = '×';
  header.append(headerLeft, closeBtn);

  // Live server telemetry summary inside drawer
  const liveBar = document.createElement('div');
  liveBar.className = 'openlist-live-summary';
  const liveMeta = document.createElement('div');
  liveMeta.className = 'openlist-live-summary-meta';
  const livePill = document.createElement('span');
  livePill.className = 'openlist-live-pill';
  livePill.dataset.testid = 'nimi-live-summary';
  livePill.textContent = 'Connecting to local OpenList server…';
  liveMeta.appendChild(livePill);

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'openlist-btn openlist-btn-ghost';
  refreshBtn.textContent = 'Refresh';
  liveBar.append(liveMeta, refreshBtn);

  // Mode Tabs
  const tabs = document.createElement('div');
  tabs.className = 'openlist-ai-tabs';
  tabs.setAttribute('role', 'tablist');

  const organizeTabBtn = document.createElement('button');
  organizeTabBtn.type = 'button';
  organizeTabBtn.className = 'openlist-ai-tab is-active';
  organizeTabBtn.dataset.testid = 'nimi-mode-organize';
  organizeTabBtn.setAttribute('role', 'tab');
  organizeTabBtn.setAttribute('aria-selected', 'true');
  organizeTabBtn.textContent = 'Organize & Tag';

  const diagnosticsTabBtn = document.createElement('button');
  diagnosticsTabBtn.type = 'button';
  diagnosticsTabBtn.className = 'openlist-ai-tab';
  diagnosticsTabBtn.dataset.testid = 'nimi-mode-diagnostics';
  diagnosticsTabBtn.setAttribute('role', 'tab');
  diagnosticsTabBtn.setAttribute('aria-selected', 'false');
  diagnosticsTabBtn.textContent = 'Diagnostics';

  const rulesTabBtn = document.createElement('button');
  rulesTabBtn.type = 'button';
  rulesTabBtn.className = 'openlist-ai-tab';
  rulesTabBtn.dataset.testid = 'nimi-mode-rules';
  rulesTabBtn.setAttribute('role', 'tab');
  rulesTabBtn.setAttribute('aria-selected', 'false');
  rulesTabBtn.textContent = 'Mount Rules';

  tabs.append(organizeTabBtn, diagnosticsTabBtn, rulesTabBtn);

  // Body
  const body = document.createElement('div');
  body.className = 'openlist-ai-body';

  const inputGroup = document.createElement('div');
  inputGroup.className = 'openlist-ai-input-group';

  const pathRow = document.createElement('div');
  pathRow.className = 'openlist-field-row';
  const pathLabel = document.createElement('label');
  pathLabel.className = 'openlist-field-label';
  pathLabel.textContent = 'Inspect path';
  const pathSelect = document.createElement('select');
  pathSelect.className = 'openlist-select';
  pathSelect.dataset.testid = 'nimi-openlist-path-select';
  pathSelect.setAttribute('aria-label', 'Mounted OpenList path to inspect');
  pathRow.append(pathLabel, pathSelect);

  const promptTextarea = document.createElement('textarea');
  promptTextarea.className = 'openlist-ai-textarea';
  promptTextarea.dataset.testid = 'nimi-copilot-prompt';
  promptTextarea.placeholder = 'Ask about your live mounted folders, naming/tagging plans, or storage health…';

  const chipsRow = document.createElement('div');
  chipsRow.className = 'openlist-ai-chips';

  const actionsRow = document.createElement('div');
  actionsRow.className = 'openlist-ai-actions';

  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.className = 'openlist-btn openlist-btn-primary';
  runBtn.dataset.testid = 'nimi-copilot-run';
  runBtn.textContent = 'Run Copilot';

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'openlist-btn is-hidden';
  stopBtn.textContent = 'Stop';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'openlist-btn openlist-btn-ghost';
  copyBtn.textContent = 'Copy Advice';
  copyBtn.disabled = true;

  actionsRow.append(runBtn, stopBtn, copyBtn);
  inputGroup.append(pathRow, promptTextarea, chipsRow, actionsRow);

  const statusLine = document.createElement('div');
  statusLine.className = 'openlist-status-line';
  statusLine.dataset.testid = 'nimi-copilot-status';

  const outputPanel = document.createElement('div');
  outputPanel.className = 'openlist-ai-output';
  outputPanel.dataset.testid = 'nimi-copilot-output';

  body.append(inputGroup, statusLine, outputPanel);

  // Footer
  const footer = document.createElement('div');
  footer.className = 'openlist-drawer-footer';

  const openFilesBtn = document.createElement('button');
  openFilesBtn.type = 'button';
  openFilesBtn.className = 'openlist-btn openlist-btn-ghost';
  openFilesBtn.textContent = 'Open Local Files';

  const openDataBtn = document.createElement('button');
  openDataBtn.type = 'button';
  openDataBtn.className = 'openlist-btn openlist-btn-ghost';
  openDataBtn.textContent = 'Open Data Folder';

  footer.append(openFilesBtn, openDataBtn);

  drawer.append(header, liveBar, tabs, body, footer);
  root.append(iframe, bootOverlay, triggerBtn, backdrop, drawer);
  mountPoint.appendChild(root);

  // State
  let mode: OpenListCopilotMode = 'organize';
  let isOpen = false;
  let isStreaming = false;
  let activeAbort: AbortController | null = null;
  let selectedPath = '/';
  const outputs: Record<OpenListCopilotMode, string> = {
    organize: '',
    diagnostics: '',
    rules: '',
  };

  const setStatus = (message: string, tone: 'neutral' | 'error' | 'success' = 'neutral'): void => {
    statusLine.textContent = message;
    statusLine.classList.toggle('is-error', tone === 'error');
    statusLine.classList.toggle('is-success', tone === 'success');
  };

  const renderPresetChips = (): void => {
    chipsRow.replaceChildren();
    for (const preset of MODE_PRESETS[mode]) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'openlist-ai-chip';
      chip.textContent = preset.label;
      chip.addEventListener('click', () => {
        promptTextarea.value = preset.prompt;
        promptTextarea.focus();
      });
      chipsRow.appendChild(chip);
    }
  };

  const renderPathSelect = (snapshot: OpenListStorageSnapshot | null): void => {
    const previous = selectedPath || '/';
    pathSelect.replaceChildren();

    const seen = new Set<string>();
    const addOption = (value: string, label: string): void => {
      if (seen.has(value)) return;
      seen.add(value);
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      pathSelect.appendChild(opt);
    };

    addOption('/', '/ (All Mounts Root)');
    if (snapshot) {
      for (const mount of snapshot.mounts) {
        const badge = mount.disabled ? 'disabled' : mount.status || 'active';
        addOption(mount.mountPath, `${mount.mountPath} (${mount.driver} · ${badge})`);
      }
      for (const item of snapshot.activeListing.items) {
        if (item.isDir) {
          addOption(item.path, `${item.path} (folder)`);
        }
      }
    }

    if (seen.has(previous)) {
      pathSelect.value = previous;
    } else if (snapshot && snapshot.mounts.length > 0 && snapshot.mounts[0]) {
      pathSelect.value = snapshot.mounts[0].mountPath;
      selectedPath = snapshot.mounts[0].mountPath;
    } else {
      pathSelect.value = '/';
      selectedPath = '/';
    }
  };

  const refreshLiveSnapshot = async (silent = false): Promise<OpenListStorageSnapshot | null> => {
    try {
      const snapshot = await loadSnapshot(selectedPath);
      const activeCount = snapshot.mounts.filter((m) => !m.disabled).length;
      const issueCount = snapshot.mounts.filter(
        (m) => !m.disabled && m.status.toLowerCase() !== 'work',
      ).length;
      livePill.textContent = `${snapshot.version} · ${activeCount}/${snapshot.mounts.length} mounts · ${snapshot.activeListing.total} items in ${snapshot.activePath}${issueCount > 0 ? ` · ${issueCount} issue${issueCount === 1 ? '' : 's'}` : ''}`;
      renderPathSelect(snapshot);
      if (!silent) {
        setStatus(`Live OpenList snapshot updated (${snapshot.mounts.length} mount${snapshot.mounts.length === 1 ? '' : 's'}).`);
      }
      return snapshot;
    } catch (error) {
      livePill.textContent = 'Waiting for local OpenList server…';
      if (!silent) {
        setStatus(error instanceof Error ? error.message : 'Unable to reach OpenList server.', 'error');
      }
      return null;
    }
  };

  const syncModeUi = (): void => {
    organizeTabBtn.classList.toggle('is-active', mode === 'organize');
    organizeTabBtn.setAttribute('aria-selected', String(mode === 'organize'));
    diagnosticsTabBtn.classList.toggle('is-active', mode === 'diagnostics');
    diagnosticsTabBtn.setAttribute('aria-selected', String(mode === 'diagnostics'));
    rulesTabBtn.classList.toggle('is-active', mode === 'rules');
    rulesTabBtn.setAttribute('aria-selected', String(mode === 'rules'));

    const placeholders: Record<OpenListCopilotMode, string> = {
      organize: 'Optional focus (e.g. "Organize my project docs and propose date-prefixed naming rules")…',
      diagnostics: 'Optional question (e.g. "Check mount health, WebDAV settings, and storage space")…',
      rules: 'Describe your mounts (e.g. "Best WebDAV & cache settings for local + S3 archive")…',
    };
    const emptyHints: Record<OpenListCopilotMode, string> = {
      organize: 'Click "Run Copilot" to analyze live directory entries and generate a grounded folder organization and tagging plan.',
      diagnostics: 'Click "Run Copilot" to audit live storage mount statuses, driver policies, and reported space usage.',
      rules: 'Click "Run Copilot" for concrete OpenList mount-path, WebDAV policy, cache, and meta rule recommendations.',
    };

    promptTextarea.placeholder = placeholders[mode];
    renderPresetChips();
    const currentText = outputs[mode];
    copyBtn.disabled = !currentText.trim();
    renderSafeMarkdownInto(outputPanel, currentText, emptyHints[mode]);
  };

  const setStreamingState = (streaming: boolean): void => {
    isStreaming = streaming;
    runBtn.disabled = streaming;
    stopBtn.classList.toggle('is-hidden', !streaming);
    copyBtn.disabled = streaming || !outputs[mode].trim();
  };

  const openDrawer = (nextMode?: OpenListCopilotMode): void => {
    if (nextMode) {
      mode = nextMode;
    }
    isOpen = true;
    backdrop.classList.add('is-open');
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    triggerBtn.setAttribute('aria-expanded', 'true');
    syncModeUi();
    void refreshLiveSnapshot(true);
  };

  const closeDrawer = (): void => {
    isOpen = false;
    backdrop.classList.remove('is-open');
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    triggerBtn.setAttribute('aria-expanded', 'false');
  };

  triggerBtn.addEventListener('click', () => {
    if (isOpen) {
      closeDrawer();
    } else {
      openDrawer();
    }
  });
  closeBtn.addEventListener('click', closeDrawer);
  backdrop.addEventListener('click', closeDrawer);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && (event.key.toLowerCase() === 'o' || event.code === 'KeyO')) {
      event.preventDefault();
      if (isOpen) {
        closeDrawer();
      } else {
        openDrawer();
      }
      return;
    }
    if (event.key === 'Escape' && isOpen) {
      closeDrawer();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  organizeTabBtn.addEventListener('click', () => {
    mode = 'organize';
    syncModeUi();
  });
  diagnosticsTabBtn.addEventListener('click', () => {
    mode = 'diagnostics';
    syncModeUi();
  });
  rulesTabBtn.addEventListener('click', () => {
    mode = 'rules';
    syncModeUi();
  });

  pathSelect.addEventListener('change', () => {
    selectedPath = pathSelect.value || '/';
    void refreshLiveSnapshot(true);
  });

  refreshBtn.addEventListener('click', () => {
    void refreshLiveSnapshot(false);
  });

  stopBtn.addEventListener('click', () => {
    activeAbort?.abort();
  });

  copyBtn.addEventListener('click', async () => {
    const content = outputs[mode].trim();
    if (!content) return;
    try {
      await navigator.clipboard.writeText(`${content}\n`);
      setStatus('Copied Storage Copilot advice to clipboard.', 'success');
    } catch {
      setStatus('Clipboard write failed — select text from the output box directly.', 'error');
    }
  });

  runBtn.addEventListener('click', async () => {
    if (isStreaming) return;
    const currentMode = mode;
    const promptText = promptTextarea.value.trim();

    setStatus('Reading live OpenList storages and directory listing…');
    const snapshot = await refreshLiveSnapshot(true);
    if (!snapshot) {
      setStatus('Local OpenList server is not ready yet.', 'error');
      return;
    }

    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;
    setStreamingState(true);
    setStatus('Analyzing live OpenList storage state…');

    try {
      const result = await runStorageCopilotStream({
        mode: currentMode,
        promptText,
        snapshot,
        signal: controller.signal,
        requireRuntime: options.requireRuntime,
        onDelta: (text) => {
          outputs[currentMode] = text;
          if (mode === currentMode) {
            renderSafeMarkdownInto(outputPanel, text, '');
          }
        },
      });

      if (result.status === 'connection-required') {
        setStatus('Connect Nimi Runtime or select a model in Nimi Center to run Storage Copilot.', 'neutral');
      } else if (result.status === 'canceled') {
        setStatus('Generation stopped.');
      } else if (result.status === 'failed') {
        setStatus(result.message, 'error');
      } else {
        outputs[currentMode] = result.text;
        setStatus('Storage Copilot analysis complete.', 'success');
        if (mode === currentMode) {
          renderSafeMarkdownInto(outputPanel, result.text, '');
        }
      }
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
      setStreamingState(false);
    }
  });

  openFilesBtn.addEventListener('click', async () => {
    const opened = await openOpenListDefaultFilesDirectory();
    if (!opened) {
      setStatus('Unable to open default local files folder.', 'error');
    }
  });

  openDataBtn.addEventListener('click', async () => {
    const opened = await openOpenListDataDirectory();
    if (!opened) {
      setStatus('Unable to open OpenList data folder.', 'error');
    }
  });

  const detachLifecycle = attachOpenListScopeLifecycle(
    document.querySelector('nimi-shell'),
    {
      onAccountRevoked: (detail) => {
        activeAbort?.abort();
        outputs.organize = '';
        outputs.diagnostics = '';
        outputs.rules = '';
        syncModeUi();
        setStatus(
          detail.reason === 'signed-out'
            ? 'Signed out of Nimi. Previous Storage Copilot output was cleared.'
            : 'Nimi session access ended. Previous Storage Copilot output was cleared.',
          'neutral',
        );
      },
    },
  );

  // Boot the embedded real OpenList SolidJS Web UI inside the same-origin iframe
  if (!options.skipIframeBoot) {
    iframe.addEventListener('load', () => {
      bootOverlay.classList.add('is-hidden');
    });

    void fetchOpenListServerInfo()
      .then((info) => {
        iframe.src = info.guiPath || '/openlist/';
      })
      .catch((error: unknown) => {
        bootText.textContent = error instanceof Error
          ? `Failed to start OpenList server: ${error.message}`
          : 'Failed to start embedded OpenList server.';
      });
  }

  syncModeUi();

  return {
    openDrawer,
    closeDrawer,
    isDrawerOpen: () => isOpen,
    getMode: () => mode,
    getOutputText: () => outputs[mode],
    destroy: () => {
      activeAbort?.abort();
      detachLifecycle();
      document.removeEventListener('keydown', onKeyDown);
      mountPoint.replaceChildren();
    },
  };
}
