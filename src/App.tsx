import { Languages, Moon, Sparkles, Sun } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiDriveDrawer, type AiDriveTab } from '@/components/AiDriveDrawer';
import { ExplorerView } from '@/components/ExplorerView';
import { FilePreviewModal } from '@/components/FilePreviewModal';
import { MountsView } from '@/components/MountsView';
import { Sidebar } from '@/components/Sidebar';
import { attachPassiveNimiLifecycle } from '@/nimi/adapter';
import {
  applyOrganizationPlanToState,
  type OrganizationPlan,
} from '@/nimi/drive-organizer';
import { attachOpenListIntegrationProvider } from '@/nimi/files-provider';
import {
  addMountToState,
  createFolderInState,
  deleteNodeInState,
  moveNodeInState,
  normalizeVirtualPath,
  readDroppedBrowserFile,
  renameNodeInState,
  resolveMountForPath,
  toggleStarInState,
  updateNodeTagsInState,
  upsertFileInState,
} from '@/openlist/fs-engine';
import { I18N } from '@/openlist/i18n';
import { loadOpenListState, saveOpenListState } from '@/openlist/seed';
import type {
  ActiveNavTab,
  OpenListState,
  SortField,
  StorageDriver,
  ThemePreference,
  ViewMode,
  VirtualNode,
} from '@/openlist/types';

function resolveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function App() {
  const [state, setState] = useState<OpenListState>(() => loadOpenListState());
  const [activeTab, setActiveTab] = useState<ActiveNavTab>('files');
  const [currentPath, setCurrentPath] = useState<string>('/');
  const [searchQuery, setSearchQuery] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);

  // On-demand AI Drawer
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiInitialTab, setAiInitialTab] = useState<AiDriveTab>('organizer');
  const [aiDigestFileId, setAiDigestFileId] = useState<string | null>(null);

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;

  const aiAbortHandlersRef = useRef(new Set<() => void>());
  const toastTimerRef = useRef<number | null>(null);

  const t = I18N[state.locale];

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  // Persist OpenList workspace locally whenever state changes
  useEffect(() => {
    saveOpenListState(state);
  }, [state]);

  // Apply light/dark surface tone
  useEffect(() => {
    const resolved = resolveTheme(state.theme);
    document.documentElement.dataset.theme = resolved;
  }, [state.theme]);

  // Passive Nimi lifecycle & cross-app files provider (zero startup prompts, preserves local state on transient disconnect)
  useEffect(() => {
    const detachLifecycle = attachPassiveNimiLifecycle({
      onAbortInFlightWork: () => {
        for (const abort of aiAbortHandlersRef.current) {
          abort();
        }
      },
    });
    const detachIntegration = attachOpenListIntegrationProvider({
      reader: {
        readState: () => stateRef.current,
      },
    });
    return () => {
      detachLifecycle();
      detachIntegration();
    };
  }, []);

  const registerAiAbortHandler = useCallback((abort: () => void) => {
    aiAbortHandlersRef.current.add(abort);
    return () => {
      aiAbortHandlersRef.current.delete(abort);
    };
  }, []);

  const previewFile = useMemo(
    () =>
      previewFileId
        ? state.nodes.find((n) => n.id === previewFileId && n.kind === 'file') ?? null
        : null,
    [previewFileId, state.nodes],
  );

  const previewMount = useMemo(
    () =>
      previewFile ? state.mounts.find((m) => m.id === previewFile.mountId) ?? null : null,
    [previewFile, state.mounts],
  );

  const handleToggleLocale = () => {
    setState((prev) => ({
      ...prev,
      locale: prev.locale === 'en' ? 'zh' : 'en',
    }));
  };

  const handleToggleTheme = () => {
    const current = resolveTheme(state.theme);
    setState((prev) => ({
      ...prev,
      theme: current === 'dark' ? 'light' : 'dark',
    }));
  };

  const handleChangeViewMode = (mode: ViewMode) => {
    setState((prev) => ({ ...prev, viewMode: mode }));
  };

  const handleChangeSort = (field: SortField) => {
    setState((prev) => ({
      ...prev,
      sortField: field,
      sortDirection:
        prev.sortField === field && prev.sortDirection === 'asc' ? 'desc' : 'asc',
    }));
  };

  const handleToggleStar = (nodeId: string) => {
    setState((prev) => toggleStarInState(prev, nodeId));
  };

  const handleUpdateTags = (nodeId: string, tags: readonly string[]) => {
    setState((prev) => updateNodeTagsInState(prev, nodeId, tags));
  };

  const handleCreateFolder = (parentPath: string, name: string) => {
    const res = createFolderInState(stateRef.current, parentPath, name);
    if (!res.ok) {
      showToast(res.error ?? t.toastReadOnlyBlocked);
      return;
    }
    setState(res.state);
    showToast(t.toastFolderCreated(name));
  };

  const handleCreateMarkdownNote = (
    mountId: string,
    folderPath: string,
    fileName: string,
    content: string,
  ) => {
    const res = upsertFileInState(stateRef.current, {
      mountId,
      folderPath,
      fileName,
      content,
      tags: ['notes'],
    });
    if (!res.ok || !res.affectedNode) {
      showToast(res.error ?? t.toastReadOnlyBlocked);
      return;
    }
    setState(res.state);
    setPreviewFileId(res.affectedNode.id);
  };

  const handleRenameNode = (nodeId: string, newName: string) => {
    const res = renameNodeInState(stateRef.current, nodeId, newName);
    if (!res.ok) {
      showToast(res.error ?? t.toastReadOnlyBlocked);
      return;
    }
    setState(res.state);
    showToast(t.toastRenamed(newName));
  };

  const handleMoveNode = (nodeId: string, destinationFolderPath: string) => {
    const res = moveNodeInState(stateRef.current, nodeId, destinationFolderPath);
    if (!res.ok || !res.affectedNode) {
      showToast(res.error ?? t.toastReadOnlyBlocked);
      return;
    }
    setState(res.state);
    showToast(t.toastMoved(res.affectedNode.name));
  };

  const handleDeleteNode = (nodeId: string) => {
    const res = deleteNodeInState(stateRef.current, nodeId);
    if (!res.ok || !res.affectedNode) {
      showToast(res.error ?? t.toastReadOnlyBlocked);
      return;
    }
    if (previewFileId === nodeId) {
      setPreviewFileId(null);
    }
    setState(res.state);
    showToast(t.toastDeleted(res.affectedNode.name));
  };

  const handleCopyPath = (virtualPath: string) => {
    void navigator.clipboard?.writeText(virtualPath).catch(() => {});
    showToast(t.toastPathCopied);
  };

  const handleDownloadFile = (file: VirtualNode) => {
    try {
      let href = '';
      let shouldRevoke = false;
      if (file.dataUrl) {
        href = file.dataUrl;
      } else {
        const blob = new Blob([file.content ?? ''], {
          type: file.mimeType || 'text/plain;charset=utf-8',
        });
        href = URL.createObjectURL(blob);
        shouldRevoke = true;
      }
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.download = file.name;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      if (shouldRevoke) {
        window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      }
    } catch {
      // Ignore synthetic download errors in headless environments
    }
  };

  const handleImportFiles = async (
    fileList: FileList | readonly File[],
    targetFolderPath: string,
  ) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const mount =
      resolveMountForPath(stateRef.current.mounts, targetFolderPath) ??
      stateRef.current.mounts.find((m) => m.enabled && !m.readOnly);
    if (!mount || mount.readOnly) {
      showToast(t.toastReadOnlyBlocked);
      return;
    }

    const folderPath = normalizeVirtualPath(targetFolderPath).startsWith(mount.mountPath)
      ? normalizeVirtualPath(targetFolderPath)
      : normalizeVirtualPath(mount.mountPath);

    const payloads = await Promise.all(files.map((f) => readDroppedBrowserFile(f)));
    let importedCount = 0;

    setState((prev) => {
      let working = prev;
      for (const item of payloads) {
        const res = upsertFileInState(working, {
          mountId: mount.id,
          folderPath,
          fileName: item.fileName,
          content: item.content,
          dataUrl: item.dataUrl,
          sizeBytes: item.sizeBytes,
          mimeType: item.mimeType,
          tags: ['imported'],
        });
        if (res.ok) {
          working = res.state;
          importedCount += 1;
        }
      }
      return working;
    });

    showToast(t.toastImported(importedCount || payloads.length));
  };

  const handleToggleMountFlag = (
    mountId: string,
    flag: 'enabled' | 'cacheEnabled' | 'readOnly',
  ) => {
    setState((prev) => ({
      ...prev,
      mounts: prev.mounts.map((m) =>
        m.id === mountId
          ? {
              ...m,
              [flag]: !m[flag],
              ...(flag === 'cacheEnabled' ? { cacheTtlSec: !m.cacheEnabled ? 300 : 0 } : {}),
            }
          : m,
      ),
    }));
  };

  const handleAddMount = (draft: {
    readonly name: string;
    readonly nameZh?: string;
    readonly mountPath: string;
    readonly driver: StorageDriver;
    readonly endpointLabel: string;
    readonly quotaGb: number;
    readonly cacheEnabled: boolean;
    readonly readOnly: boolean;
    readonly description?: string;
  }) => {
    const res = addMountToState(stateRef.current, draft);
    if (!res.ok) return { ok: false, error: res.error };
    setState(res.state);
    showToast(t.toastMountAdded(draft.name));
    return { ok: true };
  };

  const handleUpdateMount = (
    mountId: string,
    patch: {
      readonly name: string;
      readonly endpointLabel: string;
      readonly quotaBytes: number;
      readonly cacheEnabled: boolean;
      readonly readOnly: boolean;
      readonly enabled: boolean;
    },
  ) => {
    setState((prev) => ({
      ...prev,
      mounts: prev.mounts.map((m) => (m.id === mountId ? { ...m, ...patch } : m)),
    }));
  };

  const handleRemoveMount = (mountId: string) => {
    const target = stateRef.current.mounts.find((m) => m.id === mountId);
    if (!target || stateRef.current.mounts.length <= 1) return;
    setState((prev) => ({
      ...prev,
      mounts: prev.mounts.filter((m) => m.id !== mountId),
      nodes: prev.nodes.filter((n) => n.mountId !== mountId),
    }));
    if (normalizeVirtualPath(currentPath).startsWith(normalizeVirtualPath(target.mountPath))) {
      setCurrentPath('/');
    }
    showToast(t.toastMountRemoved(target.name));
  };

  const handleApplyAiPlan = (plan: OrganizationPlan) => {
    const outcome = applyOrganizationPlanToState(stateRef.current, plan);
    setState(outcome.state);
    showToast(
      t.toastPlanApplied(
        outcome.movedCount,
        outcome.taggedCount,
        Boolean(outcome.createdSummaryPath),
      ),
    );
  };

  const handleSaveDigest = (fileName: string, content: string) => {
    const mount =
      stateRef.current.mounts.find((m) => m.enabled && !m.readOnly) ?? stateRef.current.mounts[0];
    if (!mount || mount.readOnly) {
      showToast(t.toastReadOnlyBlocked);
      return;
    }
    const folderPath = `${normalizeVirtualPath(mount.mountPath)}/notes`;
    const res = upsertFileInState(stateRef.current, {
      mountId: mount.id,
      folderPath,
      fileName,
      content,
      tags: ['digest', 'ai-summary'],
      summary: 'AI executive brief saved from OpenList Document Assistant.',
    });
    if (res.ok && res.affectedNode) {
      setState(res.state);
      showToast(t.toastDigestSaved(res.affectedNode.path));
    }
  };

  const resolvedTheme = resolveTheme(state.theme);

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--ol-bg)] text-[var(--ol-text)]">
      {/* Left Sidebar */}
      <Sidebar
        locale={state.locale}
        activeTab={activeTab}
        currentPath={currentPath}
        mounts={state.mounts}
        nodes={state.nodes}
        starredOnly={starredOnly}
        activeTag={activeTag}
        onSelectTab={setActiveTab}
        onSelectPath={(path) => setCurrentPath(normalizeVirtualPath(path))}
        onToggleStarredOnly={() => setStarredOnly((v) => !v)}
        onSelectTag={(tag) => setActiveTag(tag)}
      />

      {/* Right Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean Product Top Bar (ZERO permanent Nimi status bars or login cards) */}
        <header className="flex items-center justify-between gap-3 border-b border-[var(--ol-border)] bg-[var(--ol-surface)] px-5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="truncate text-sm font-bold text-[var(--ol-text)]">
              {activeTab === 'files' ? t.navExplorer : t.navMounts}
            </h1>
            <span className="hidden rounded-md bg-[var(--ol-surface-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--ol-muted)] sm:inline-block">
              {activeTab === 'files' ? currentPath : `${state.mounts.length} mounts`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Bilingual Chinese / English toggle */}
            <button
              type="button"
              data-testid="openlist-lang-toggle"
              onClick={handleToggleLocale}
              title={t.headerLangSwitchTitle}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-hover)]"
            >
              <Languages className="h-3.5 w-3.5 text-[var(--ol-accent)]" aria-hidden="true" />
              <span>{state.locale === 'en' ? '中文 / EN' : 'EN / 中文'}</span>
            </button>

            {/* Light / Dark Theme toggle */}
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={resolvedTheme === 'dark' ? t.headerThemeLight : t.headerThemeDark}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface-subtle)] text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-hover)]"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {/* On-demand AI Drive Organizer Drawer trigger */}
            <button
              type="button"
              data-testid="openlist-open-ai-btn"
              onClick={() => {
                setAiInitialTab('organizer');
                setAiDigestFileId(null);
                setAiDrawerOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#0284c7] px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:opacity-95"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.headerAiAssistant}</span>
            </button>
          </div>
        </header>

        {/* Active View */}
        {activeTab === 'files' ? (
          <ExplorerView
            locale={state.locale}
            mounts={state.mounts}
            nodes={state.nodes}
            currentPath={currentPath}
            viewMode={state.viewMode}
            sortField={state.sortField}
            sortDirection={state.sortDirection}
            searchQuery={searchQuery}
            starredOnly={starredOnly}
            activeTag={activeTag}
            onNavigatePath={(path) => setCurrentPath(normalizeVirtualPath(path))}
            onChangeViewMode={handleChangeViewMode}
            onChangeSort={handleChangeSort}
            onChangeSearch={setSearchQuery}
            onResetFilters={() => {
              setSearchQuery('');
              setStarredOnly(false);
              setActiveTag(null);
            }}
            onPreviewFile={(file) => setPreviewFileId(file.id)}
            onToggleStar={handleToggleStar}
            onCreateFolder={handleCreateFolder}
            onCreateMarkdownNote={handleCreateMarkdownNote}
            onRenameNode={handleRenameNode}
            onMoveNode={handleMoveNode}
            onDeleteNode={handleDeleteNode}
            onDownloadFile={handleDownloadFile}
            onCopyPath={handleCopyPath}
            onImportFiles={(files, folder) => void handleImportFiles(files, folder)}
          />
        ) : (
          <MountsView
            locale={state.locale}
            mounts={state.mounts}
            nodes={state.nodes}
            onOpenMount={(mountPath) => {
              setCurrentPath(normalizeVirtualPath(mountPath));
              setActiveTab('files');
            }}
            onToggleFlag={handleToggleMountFlag}
            onAddMount={handleAddMount}
            onUpdateMount={handleUpdateMount}
            onRemoveMount={handleRemoveMount}
          />
        )}
      </div>

      {/* Rich Inline File Preview Modal */}
      <FilePreviewModal
        file={previewFile}
        mount={previewMount}
        locale={state.locale}
        onClose={() => setPreviewFileId(null)}
        onToggleStar={handleToggleStar}
        onUpdateTags={handleUpdateTags}
        onCopyPath={handleCopyPath}
        onDownload={handleDownloadFile}
        onOpenDigestAi={(file) => {
          setAiInitialTab('digest');
          setAiDigestFileId(file.id);
          setAiDrawerOpen(true);
        }}
      />

      {/* On-Demand AI Drive Organizer & Document Assistant Drawer */}
      <AiDriveDrawer
        open={aiDrawerOpen}
        initialTab={aiInitialTab}
        initialDigestFileId={aiDigestFileId}
        state={state}
        locale={state.locale}
        onClose={() => setAiDrawerOpen(false)}
        onApplyPlan={handleApplyAiPlan}
        onSaveDigest={handleSaveDigest}
        onPreviewFile={(file) => {
          setAiDrawerOpen(false);
          setPreviewFileId(file.id);
        }}
        registerAbortHandler={registerAiAbortHandler}
      />

      {/* Subtle Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 bottom-5 z-50 rounded-xl border border-[var(--ol-border-strong)] bg-[var(--ol-text)] px-4 py-2.5 text-xs font-semibold text-[var(--ol-surface)] shadow-xl"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
