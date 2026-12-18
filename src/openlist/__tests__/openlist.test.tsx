import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiShellElement } from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { App } from '@/App';
import { attachPassiveNimiLifecycle, SLOT_DRIVE_ASSISTANT } from '@/nimi/adapter';
import {
  applyOrganizationPlanToState,
  parseOrganizationPlan,
  SAMPLE_ORGANIZER_PROMPT,
} from '@/nimi/drive-organizer';
import {
  dispatchOpenListFilesOperation,
  OPENLIST_FILES_INTEGRATION_ID,
  OPENLIST_FILES_OPERATIONS,
  OPENLIST_LIST_MOUNTS_OP,
  OPENLIST_SEARCH_FILES_OP,
  requestOpenListIntegrationRuntime,
  resolveIntegrationProviderFromScope,
  serveOpenListIntegrationScope,
} from '@/nimi/files-provider';
import {
  addMountToState,
  buildBreadcrumbs,
  computeMountQuota,
  computeTotalQuota,
  createFolderInState,
  deleteNodeInState,
  getParentVirtualPath,
  joinVirtualPath,
  moveNodeInState,
  normalizeVirtualPath,
  parseCsvRows,
  renameNodeInState,
  resolveMountForPath,
  selectExplorerNodes,
  splitVirtualPath,
} from '@/openlist/fs-engine';
import {
  createSeedState,
  loadOpenListState,
  OPENLIST_STORAGE_KEY,
  saveOpenListState,
} from '@/openlist/seed';

describe('OpenList Virtual Path & Breadcrumb Math', () => {
  it('normalizes duplicate slashes, backslashes, dot, and parent segments', () => {
    expect(normalizeVirtualPath('')).toBe('/');
    expect(normalizeVirtualPath('/')).toBe('/');
    expect(normalizeVirtualPath('/local//projects/./spec.md')).toBe('/local/projects/spec.md');
    expect(normalizeVirtualPath('\\local\\projects\\..\\finance\\q1.csv')).toBe(
      '/local/finance/q1.csv',
    );
    expect(normalizeVirtualPath('/local/../../..')).toBe('/');
    expect(joinVirtualPath('/local/', '/projects/', 'notes.md')).toBe('/local/projects/notes.md');
    expect(splitVirtualPath('/webdav/configs/sync-worker.ts')).toEqual([
      'webdav',
      'configs',
      'sync-worker.ts',
    ]);
    expect(getParentVirtualPath('/local/projects/spec.md')).toBe('/local/projects');
    expect(getParentVirtualPath('/local')).toBe('/');
  });

  it('builds localized breadcrumbs for root, mount roots, and nested directories', () => {
    const state = createSeedState();
    expect(buildBreadcrumbs('/', state.mounts, 'en')).toEqual([
      { label: 'All Mounts', path: '/', mountId: null },
    ]);

    const nestedEn = buildBreadcrumbs('/study-docs/chinese', state.mounts, 'en');
    expect(nestedEn.map((c) => c.label)).toEqual(['All Mounts', 'Study & Docs Mount', 'chinese']);
    expect(nestedEn.map((c) => c.path)).toEqual(['/', '/study-docs', '/study-docs/chinese']);

    const nestedZh = buildBreadcrumbs('/local/projects', state.mounts, 'zh');
    expect(nestedZh.map((c) => c.label)).toEqual(['全部挂载点', '本地保险库', 'projects']);
  });

  it('resolves mounts deterministically by longest matching virtual prefix', () => {
    const state = createSeedState();
    const added = addMountToState(state, {
      name: 'Local Backup',
      mountPath: '/local-extra',
      driver: 'local',
      endpointLabel: 'local://extra',
      quotaGb: 2,
      cacheEnabled: true,
      readOnly: false,
    });
    expect(added.ok).toBe(true);
    expect(resolveMountForPath(added.state.mounts, '/local/projects')?.id).toBe('mnt-local');
    expect(resolveMountForPath(added.state.mounts, '/local-extra/file.txt')?.mountPath).toBe(
      '/local-extra',
    );
    expect(resolveMountForPath(added.state.mounts, '/')).toBeNull();
  });
});

describe('OpenList Storage Quota Rollups & Seed State', () => {
  it('seeds exactly 18 realistic files across 4 storage mounts and persists in localStorage', () => {
    window.localStorage.clear();
    const seed = createSeedState();
    const files = seed.nodes.filter((n) => n.kind === 'file');
    expect(seed.mounts).toHaveLength(4);
    expect(files).toHaveLength(18);

    saveOpenListState({ ...seed, locale: 'zh', viewMode: 'grid' });
    const reloaded = loadOpenListState();
    expect(reloaded.locale).toBe('zh');
    expect(reloaded.viewMode).toBe('grid');
    expect(reloaded.nodes.filter((n) => n.kind === 'file')).toHaveLength(18);
  });

  it('computes accurate per-mount and aggregate storage quotas across moves and disabled mounts', () => {
    const seed = createSeedState();
    const localMount = seed.mounts.find((m) => m.id === 'mnt-local')!;
    const webdavMount = seed.mounts.find((m) => m.id === 'mnt-webdav')!;

    const beforeLocal = computeMountQuota(localMount, seed.nodes);
    const beforeWebdav = computeMountQuota(webdavMount, seed.nodes);
    const beforeTotal = computeTotalQuota(seed.mounts, seed.nodes);

    expect(beforeLocal.fileCount).toBe(6);
    expect(beforeWebdav.fileCount).toBe(4);
    expect(beforeTotal.totalFiles).toBe(18);

    // Move file-01 from /local to /webdav/configs
    const moved = moveNodeInState(seed, 'file-01', '/webdav/configs');
    expect(moved.ok).toBe(true);

    const afterLocal = computeMountQuota(localMount, moved.state.nodes);
    const afterWebdav = computeMountQuota(webdavMount, moved.state.nodes);
    const movedFile = seed.nodes.find((n) => n.id === 'file-01')!;

    expect(afterLocal.fileCount).toBe(5);
    expect(afterWebdav.fileCount).toBe(5);
    expect(afterLocal.usedBytes).toBe(beforeLocal.usedBytes - movedFile.sizeBytes);
    expect(afterWebdav.usedBytes).toBe(beforeWebdav.usedBytes + movedFile.sizeBytes);

    // Disabling a mount excludes its files and quota from aggregate totals
    const disabledState = {
      ...moved.state,
      mounts: moved.state.mounts.map((m) => (m.id === 'mnt-s3' ? { ...m, enabled: false } : m)),
    };
    const disabledTotal = computeTotalQuota(disabledState.mounts, disabledState.nodes);
    expect(disabledTotal.activeMounts).toBe(3);
    expect(disabledTotal.totalFiles).toBe(14);
  });
});

describe('OpenList Explorer Search, Sort, CSV & File Operations', () => {
  it('filters by search query, tag, and starred flag and sorts folders first', () => {
    const seed = createSeedState();

    // Directory browsing inside /local shows folders first, then files sorted by size desc
    const localItems = selectExplorerNodes(seed.mounts, seed.nodes, {
      currentPath: '/local',
      sortField: 'size',
      sortDirection: 'desc',
    });
    expect(localItems[0]!.kind).toBe('folder');
    expect(localItems[1]!.kind).toBe('folder');
    expect(localItems[2]!.kind).toBe('folder');
    expect(localItems[3]!.kind).toBe('file');
    expect(localItems[3]!.sizeBytes).toBeGreaterThanOrEqual(localItems[4]!.sizeBytes);

    // Cross-mount full-text search for "invoice" finds both invoice CSVs plus the retro note referencing invoices
    const invoicesFullText = selectExplorerNodes(seed.mounts, seed.nodes, {
      currentPath: '/',
      query: 'invoice',
      sortField: 'name',
      sortDirection: 'asc',
    });
    expect(invoicesFullText.map((f) => f.id)).toEqual(['file-02', 'file-04', 'file-03']);

    // Filtering by exact tag "invoice" returns strictly the two CSV invoices
    const invoiceTagged = selectExplorerNodes(seed.mounts, seed.nodes, {
      currentPath: '/',
      activeTag: 'invoice',
      sortField: 'name',
      sortDirection: 'asc',
    });
    expect(invoiceTagged.map((f) => f.id)).toEqual(['file-02', 'file-03']);

    // Tag & Starred filtering
    const starredDocs = selectExplorerNodes(seed.mounts, seed.nodes, {
      currentPath: '/',
      starredOnly: true,
      activeTag: 'docs',
      sortField: 'name',
      sortDirection: 'asc',
    });
    expect(starredDocs).toHaveLength(2);
    expect(new Set(starredDocs.map((f) => f.id))).toEqual(new Set(['file-15', 'file-16']));
  });

  it('creates folders, renames folders with cascading child paths, and deletes recursively', () => {
    const seed = createSeedState();
    const created = createFolderInState(seed, '/local', 'archive-2026');
    expect(created.ok).toBe(true);
    expect(created.affectedNode?.path).toBe('/local/archive-2026');

    // Rename /local/projects -> /local/engineering and verify child path cascades
    const renamed = renameNodeInState(created.state, 'fld-local-projects', 'engineering');
    expect(renamed.ok).toBe(true);
    const child = renamed.state.nodes.find((n) => n.id === 'file-05');
    expect(child?.path).toBe('/local/engineering/openlist-sync-spec.md');
    expect(child?.parentPath).toBe('/local/engineering');

    // Recursive delete removes both folder and descendants
    const deleted = deleteNodeInState(renamed.state, 'fld-local-projects');
    expect(deleted.ok).toBe(true);
    expect(deleted.state.nodes.some((n) => n.id === 'fld-local-projects')).toBe(false);
    expect(deleted.state.nodes.some((n) => n.id === 'file-05')).toBe(false);
  });

  it('enforces read-only mount protection and prevents moving a folder into itself', () => {
    const seed = createSeedState();

    // Study & Docs mount is read-only
    const blockedCreate = createFolderInState(seed, '/study-docs', 'new-dir');
    expect(blockedCreate.ok).toBe(false);

    const blockedMoveIn = moveNodeInState(seed, 'file-01', '/study-docs/guides');
    expect(blockedMoveIn.ok).toBe(false);

    const blockedMoveOut = moveNodeInState(seed, 'file-15', '/local/projects');
    expect(blockedMoveOut.ok).toBe(false);

    // Self-move cycle guard
    const cycleMove = moveNodeInState(seed, 'fld-local-projects', '/local/projects/sub');
    expect(cycleMove.ok).toBe(false);
  });

  it('parses RFC-4180 CSV rows with quoted commas accurately', () => {
    const rows = parseCsvRows('Name,Amount,Note\n"Cloud, S3",48.60,"April ""Q2"" Bill"\nCDN,19.25,OK');
    expect(rows).toEqual([
      ['Name', 'Amount', 'Note'],
      ['Cloud, S3', '48.60', 'April "Q2" Bill'],
      ['CDN', '19.25', 'OK'],
    ]);
  });
});

describe('AI Drive Organizer Parser & Plan Application', () => {
  it('parses grounded JSON organization plans, strips hallucinated IDs, and skips read-only moves', () => {
    const seed = createSeedState();
    const aiResponse = [
      'Here is your organization plan:',
      '```json',
      JSON.stringify({
        summary: 'Grouped loose roadmap notes into /local/projects and invoices into /local/finance.',
        matchedFileIds: ['file-01', 'file-02', 'file-999-hallucinated'],
        moves: [
          {
            fileId: 'file-01',
            targetFolderPath: '/local/projects',
            reason: 'Place Q2 roadmap with project specs',
          },
          {
            fileId: 'file-02',
            targetFolderPath: '/local/finance/2026',
            reason: 'File April cloud invoice under finance/2026',
          },
          {
            fileId: 'file-15',
            targetFolderPath: '/local/projects',
            reason: 'Should be ignored because /study-docs is read-only',
          },
        ],
        tagUpdates: [
          { fileId: 'file-01', addTags: ['Q2-2026', '#planning'] },
          { fileId: 'file-02', addTags: ['ap-east', 'audited'] },
        ],
        summaryDocument: {
          folderPath: '/local/projects',
          fileName: 'workspace-index.md',
          content: '# Workspace Index\n\n- Q2 Roadmap moved to `/local/projects`.',
        },
      }),
      '```',
    ].join('\n');

    const parsed = parseOrganizationPlan(aiResponse, seed);
    expect(parsed.valid).toBe(true);
    expect(parsed.plan).not.toBeNull();
    expect(parsed.plan!.matchedFileIds).toEqual(['file-01', 'file-02']);
    expect(parsed.plan!.skippedUnknownIds).toEqual(['file-999-hallucinated']);
    // Read-only file-15 move must be excluded
    expect(parsed.plan!.moves.map((m) => m.fileId)).toEqual(['file-01', 'file-02']);
    expect(parsed.plan!.tagUpdates[0]!.addTags).toEqual(['q2-2026', 'planning']);
    expect(parsed.plan!.summaryDocument?.fileName).toBe('workspace-index.md');

    const applied = applyOrganizationPlanToState(seed, parsed.plan!);
    expect(applied.movedCount).toBe(2);
    expect(applied.taggedCount).toBe(2);
    expect(applied.createdSummaryPath).toBe('/local/projects/workspace-index.md');

    const movedRoadmap = applied.state.nodes.find((n) => n.id === 'file-01');
    expect(movedRoadmap?.path).toBe('/local/projects/q2-roadmap-notes.md');
    expect(movedRoadmap?.tags).toContain('planning');
    expect(movedRoadmap?.tags).not.toContain('loose');

    // Missing nested folder /local/finance/2026 was auto-created
    expect(
      applied.state.nodes.some((n) => n.kind === 'folder' && n.path === '/local/finance/2026'),
    ).toBe(true);
    expect(
      applied.state.nodes.some((n) => n.kind === 'file' && n.path === '/local/projects/workspace-index.md'),
    ).toBe(true);
  });

  it('rejects malformed or empty AI responses cleanly', () => {
    const seed = createSeedState();
    expect(parseOrganizationPlan('No JSON here at all.', seed).valid).toBe(false);
    expect(parseOrganizationPlan('```json\n{ broken json\n```', seed).valid).toBe(false);
    expect(
      parseOrganizationPlan('{"summary":"Empty","matchedFileIds":[],"moves":[]}', seed).valid,
    ).toBe(false);
  });
});

describe('Cross-App Integration Provider (io.github.nimiplatform.openlist.files.v1)', () => {
  it('declares files.list_mounts and files.search with retryPolicy none and supportsCancel false', () => {
    expect(OPENLIST_FILES_INTEGRATION_ID).toBe('io.github.nimiplatform.openlist.files.v1');
    expect(OPENLIST_FILES_OPERATIONS).toHaveLength(2);
    for (const op of OPENLIST_FILES_OPERATIONS) {
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
      expect(op.effect).toBe('read');
    }
    expect(OPENLIST_FILES_OPERATIONS.map((o) => o.name)).toEqual([
      OPENLIST_LIST_MOUNTS_OP,
      OPENLIST_SEARCH_FILES_OP,
    ]);
  });

  it('dispatches files.list_mounts and files.search accurately and rejects invalid inputs', () => {
    const seed = createSeedState();
    const reader = { readState: () => seed };

    const mountsRes = dispatchOpenListFilesOperation(
      reader,
      OPENLIST_LIST_MOUNTS_OP,
      JSON.stringify({ enabledOnly: true }),
    ) as { totalMounts: number; mounts: { mountPath: string; fileCount: number }[] };
    expect(mountsRes.totalMounts).toBe(4);
    expect(mountsRes.mounts.find((m) => m.mountPath === '/local')?.fileCount).toBe(6);

    const searchRes = dispatchOpenListFilesOperation(
      reader,
      OPENLIST_SEARCH_FILES_OP,
      JSON.stringify({ mountPath: '/s3-media', ext: 'svg', limit: 5 }),
    ) as { totalMatches: number; files: { path: string }[] };
    expect(searchRes.totalMatches).toBe(3);
    expect(searchRes.files.every((f) => f.path.startsWith('/s3-media/'))).toBe(true);

    expect(() =>
      dispatchOpenListFilesOperation(reader, OPENLIST_SEARCH_FILES_OP, '{bad-json'),
    ).toThrow('OPENLIST_INVALID_INPUT');
    expect(() => dispatchOpenListFilesOperation(reader, 'files.unknown', '{}')).toThrow(
      'OPENLIST_UNSUPPORTED_OPERATION',
    );
  });

  it('serves registerProvider -> pollProvider -> completeProvider -> unregisterProvider lifecycle', async () => {
    const seed = createSeedState();
    const controller = new AbortController();
    const completed: { callId: string; resultJson: string; errorCode: string }[] = [];
    const unregistered: string[] = [];

    let pollCount = 0;
    const mockProvider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn(async () => ({
        targetRef: 'target-openlist-1',
        integrationId: OPENLIST_FILES_INTEGRATION_ID,
        kind: 'local-app',
        displayName: 'OpenList',
        accountLabel: '',
        available: true,
        skill: 'List mounts and search files',
        operations: [],
        permittedOperations: [],
      })),
      pollProvider: vi.fn(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-1',
                targetRef: 'target-openlist-1',
                operation: OPENLIST_LIST_MOUNTS_OP,
                inputJson: '{}',
                consumerDisplayName: 'Test Consumer',
                consumerRef: 'app:test-consumer',
                inputAssets: [],
              },
            ],
            canceledCallIds: [],
          };
        }
        controller.abort();
        return { calls: [], canceledCallIds: [] };
      }),
      completeProvider: vi.fn(async (req) => {
        completed.push(req);
        return { accepted: true };
      }),
      unregisterProvider: vi.fn(async (req) => {
        unregistered.push(req.targetRef);
        return { removed: true };
      }),
    };

    await serveOpenListIntegrationScope(mockProvider, { readState: () => seed }, controller.signal);

    expect(completed).toHaveLength(1);
    expect(completed[0]!.errorCode).toBe('');
    expect(JSON.parse(completed[0]!.resultJson).totalMounts).toBe(4);
    expect(unregistered).toEqual(['target-openlist-1']);
  });

  it('resolves provider from scope.client.integration and omits action in requireNimiRuntime helper', async () => {
    const fakeProvider = {
      registerProvider: vi.fn(),
      unregisterProvider: vi.fn(),
      pollProvider: vi.fn(),
      completeProvider: vi.fn(),
    };
    const fakeScope = {
      client: { integration: fakeProvider },
      signal: new AbortController().signal,
    } as unknown as NimiAppScope;

    expect(resolveIntegrationProviderFromScope(fakeScope)).toBe(fakeProvider);

    const capturedCalls: Record<string, unknown>[] = [];
    const spy = vi.fn(async (opts?: Record<string, unknown>) => {
      if (opts) capturedCalls.push(opts);
      return { ok: false as const, reasonCode: 'CONNECTION_REQUIRED' as const };
    });
    await requestOpenListIntegrationRuntime({
      feature: 'OpenList Files Integration',
      silent: true,
      requireRuntimeFn: spy as never,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(capturedCalls[0]).toBeDefined();
    expect(capturedCalls[0]).not.toHaveProperty('action');
  });
});

describe('Passive Lifecycle & Transient Disconnect Retention', () => {
  it('aborts in-flight AI work without clearing local drives on transient scope-change (retained: true)', () => {
    const fakeShell = document.createElement('div') as unknown as NimiShellElement;
    const onAbort = vi.fn();
    const onCleared = vi.fn();

    const detach = attachPassiveNimiLifecycle(
      { onAbortInFlightWork: onAbort, onAccountSessionCleared: onCleared },
      { shell: fakeShell },
    );

    // Transient disconnect: retained === true -> abort AI, NEVER clear local workspace
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'reconnect-pending' },
      }),
    );
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(onCleared).toHaveBeenCalledTimes(0);

    // Explicit sign-out: retained === false
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: false, reason: 'signed-out' },
      }),
    );
    expect(onAbort).toHaveBeenCalledTimes(2);
    expect(onCleared).toHaveBeenCalledTimes(1);

    detach();
  });
});

describe('OpenList UI & Deterministic Test Hooks', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders immediately with zero login wall, 18 files, and switches List/Grid + Mounts + ZH/EN', () => {
    render(<App />);

    expect(screen.getByTestId('openlist-file-count')).toHaveTextContent('18 files');
    expect(screen.getByTestId('openlist-list-table')).toBeInTheDocument();

    // Switch to Thumbnail Grid view
    fireEvent.click(screen.getByTestId('openlist-view-grid'));
    expect(screen.getByTestId('openlist-thumbnail-grid')).toBeInTheDocument();

    // Switch back to List view
    fireEvent.click(screen.getByTestId('openlist-view-list'));
    expect(screen.getByTestId('openlist-list-table')).toBeInTheDocument();

    // Switch to Storage Mounts Manager
    fireEvent.click(screen.getByTestId('openlist-nav-mounts'));
    expect(screen.getByTestId('openlist-mount-card-mnt-local')).toBeInTheDocument();
    expect(screen.getByTestId('openlist-mount-card-mnt-study')).toBeInTheDocument();

    // Return to Explorer and toggle bilingual Chinese UI
    fireEvent.click(screen.getByTestId('openlist-nav-files'));
    fireEvent.click(screen.getByTestId('openlist-lang-toggle'));
    expect(screen.getByTestId('openlist-file-count')).toHaveTextContent('18 个文件');
    const persisted = JSON.parse(window.localStorage.getItem(OPENLIST_STORAGE_KEY) || '{}');
    expect(persisted.locale).toBe('zh');
  });

  it('mounts <nimi-model-pill slot-id="drive_assistant"> ONLY inside the open AI drawer and handles sample + validation', () => {
    const { container } = render(<App />);

    // ZERO permanent model pill before opening AI drawer
    expect(container.querySelector('nimi-model-pill')).toBeNull();
    expect(screen.queryByTestId('openlist-ai-drawer')).not.toBeInTheDocument();

    // Open AI Drive Organizer drawer
    fireEvent.click(screen.getByTestId('openlist-open-ai-btn'));
    expect(screen.getByTestId('openlist-ai-drawer')).toBeInTheDocument();

    const pill = container.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe(SLOT_DRIVE_ASSISTANT);

    // Running with empty prompt displays openlist-ai-error
    fireEvent.click(screen.getByTestId('openlist-ai-run-btn'));
    expect(screen.getByTestId('openlist-ai-error')).toBeInTheDocument();

    // Clicking sample button populates the prompt and clears the error
    fireEvent.click(screen.getByTestId('openlist-ai-sample-btn'));
    expect(screen.getByTestId('openlist-ai-input')).toHaveValue(SAMPLE_ORGANIZER_PROMPT);
    expect(screen.queryByTestId('openlist-ai-error')).not.toBeInTheDocument();
  });

  it('preserves all 18 local files across transient nimi:scope-change({ scope: null, retained: true })', () => {
    const shell = document.createElement('nimi-shell');
    document.body.appendChild(shell);
    try {
      render(<App />);
      expect(screen.getByTestId('openlist-file-count')).toHaveTextContent('18 files');

      shell.dispatchEvent(
        new CustomEvent('nimi:scope-change', {
          detail: { scope: null, retained: true, reason: 'network-blip' },
        }),
      );

      expect(screen.getByTestId('openlist-file-count')).toHaveTextContent('18 files');
    } finally {
      shell.remove();
    }
  });

  it('opens the rich inline Markdown preview modal, toggles raw source, and adds a tag inline', () => {
    render(<App />);

    // Click q2-roadmap-notes.md to open rich preview
    fireEvent.click(screen.getByText('q2-roadmap-notes.md'));
    expect(screen.getByTestId('openlist-preview-modal')).toBeInTheDocument();
    expect(screen.getByText('Q2 2026 Multi-Storage Roadmap Notes')).toBeInTheDocument();

    // Toggle to Raw Source and back
    fireEvent.click(screen.getByText('Raw Source'));
    expect(screen.getByText(/Status: Draft sitting in/)).toBeInTheDocument();

    // Add a custom tag inline
    const tagInput = screen.getByPlaceholderText('Add tag + Enter');
    fireEvent.change(tagInput, { target: { value: 'priority-p0' } });
    fireEvent.keyDown(tagInput, { key: 'Enter' });
    expect(screen.getByText('#priority-p0')).toBeInTheDocument();
  });

  it('renders CSV files as formatted data tables inside the inline preview modal', () => {
    render(<App />);

    fireEvent.click(screen.getByText('cloud-invoice-2026-04.csv'));
    expect(screen.getByTestId('openlist-preview-modal')).toBeInTheDocument();
    expect(screen.getByText('INV-2026-401')).toBeInTheDocument();
    expect(screen.getByText('CloudObject S3')).toBeInTheDocument();
  });

  it('allows adding a custom storage mount in Storage Mounts Manager and updating mount count', () => {
    render(<App />);

    fireEvent.click(screen.getByTestId('openlist-nav-mounts'));
    fireEvent.click(screen.getByTestId('openlist-add-mount-btn'));

    const nameInput = screen.getByPlaceholderText('e.g. Cloud Backup OSS');
    const pathInput = screen.getByPlaceholderText('/backup-oss');
    fireEvent.change(nameInput, { target: { value: 'Aliyun Cold OSS' } });
    fireEvent.change(pathInput, { target: { value: '/aliyun-oss' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    // Newly added mount appears immediately in both the Sidebar and Storage Mounts Manager
    expect(screen.getAllByText('Aliyun Cold OSS')).toHaveLength(2);
    expect(screen.getAllByText('/aliyun-oss')).toHaveLength(2);
  });
});
