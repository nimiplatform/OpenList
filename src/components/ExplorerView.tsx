import {
  ArrowDown,
  ArrowUp,
  ArrowUpLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Lock,
  Music,
  Pencil,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { type DragEvent, useMemo, useRef, useState } from 'react';
import {
  buildBreadcrumbs,
  buildFilePreviewExcerpt,
  formatBytes,
  formatModifiedDate,
  getParentVirtualPath,
  listAllFoldersByMount,
  normalizeVirtualPath,
  resolveMountForPath,
  selectExplorerNodes,
} from '@/openlist/fs-engine';
import { getMountDisplayName, I18N } from '@/openlist/i18n';
import type {
  AppLocale,
  SortDirection,
  SortField,
  StorageMount,
  ViewMode,
  VirtualNode,
} from '@/openlist/types';
import { getDriverBadgeClasses, getDriverLabel } from './OpenListLogo';

export interface ExplorerViewProps {
  readonly locale: AppLocale;
  readonly mounts: readonly StorageMount[];
  readonly nodes: readonly VirtualNode[];
  readonly currentPath: string;
  readonly viewMode: ViewMode;
  readonly sortField: SortField;
  readonly sortDirection: SortDirection;
  readonly searchQuery: string;
  readonly starredOnly: boolean;
  readonly activeTag: string | null;
  readonly onNavigatePath: (path: string) => void;
  readonly onChangeViewMode: (mode: ViewMode) => void;
  readonly onChangeSort: (field: SortField) => void;
  readonly onChangeSearch: (query: string) => void;
  readonly onResetFilters: () => void;
  readonly onPreviewFile: (file: VirtualNode) => void;
  readonly onToggleStar: (nodeId: string) => void;
  readonly onCreateFolder: (parentPath: string, name: string) => void;
  readonly onCreateMarkdownNote: (
    mountId: string,
    folderPath: string,
    fileName: string,
    content: string,
  ) => void;
  readonly onRenameNode: (nodeId: string, newName: string) => void;
  readonly onMoveNode: (nodeId: string, destinationFolderPath: string) => void;
  readonly onDeleteNode: (nodeId: string) => void;
  readonly onDownloadFile: (file: VirtualNode) => void;
  readonly onCopyPath: (path: string) => void;
  readonly onImportFiles: (files: FileList | readonly File[], targetFolderPath: string) => void;
}

function NodeGlyph({
  node,
  size = 'sm',
}: {
  readonly node: VirtualNode;
  readonly size?: 'sm' | 'lg';
}) {
  const cls = size === 'lg' ? 'h-8 w-8' : 'h-4 w-4';
  if (node.kind === 'folder') {
    return <Folder className={`${cls} fill-amber-400/30 text-amber-500`} aria-hidden="true" />;
  }
  switch (node.previewKind) {
    case 'image':
      return <ImageIcon className={`${cls} text-[var(--ol-violet)]`} aria-hidden="true" />;
    case 'audio':
      return <Music className={`${cls} text-[var(--ol-rose)]`} aria-hidden="true" />;
    case 'csv':
      return <FileSpreadsheet className={`${cls} text-[var(--ol-emerald)]`} aria-hidden="true" />;
    case 'code':
    case 'json':
      return <Code2 className={`${cls} text-[var(--ol-sky)]`} aria-hidden="true" />;
    case 'markdown':
      return <FileText className={`${cls} text-[var(--ol-accent)]`} aria-hidden="true" />;
    default:
      return <FileText className={`${cls} text-[var(--ol-muted)]`} aria-hidden="true" />;
  }
}

export function ExplorerView({
  locale,
  mounts,
  nodes,
  currentPath,
  viewMode,
  sortField,
  sortDirection,
  searchQuery,
  starredOnly,
  activeTag,
  onNavigatePath,
  onChangeViewMode,
  onChangeSort,
  onChangeSearch,
  onResetFilters,
  onPreviewFile,
  onToggleStar,
  onCreateFolder,
  onCreateMarkdownNote,
  onRenameNode,
  onMoveNode,
  onDeleteNode,
  onDownloadFile,
  onCopyPath,
  onImportFiles,
}: ExplorerViewProps) {
  const t = I18N[locale];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);

  // Dialog modals
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderTargetMountPath, setFolderTargetMountPath] = useState('/local');

  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteFileName, setNoteFileName] = useState('quick-note.md');
  const [noteContent, setNoteContent] = useState('# Quick Note\n\n- ');
  const [noteTargetMountPath, setNoteTargetMountPath] = useState('/local');

  const [renameTarget, setRenameTarget] = useState<VirtualNode | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const [moveTarget, setMoveTarget] = useState<VirtualNode | null>(null);
  const [moveDestPath, setMoveDestPath] = useState('/local');

  const normalizedPath = normalizeVirtualPath(currentPath);
  const activeMount = useMemo(
    () => resolveMountForPath(mounts, normalizedPath),
    [mounts, normalizedPath],
  );
  const mountById = useMemo(() => new Map(mounts.map((m) => [m.id, m])), [mounts]);
  const writableMounts = useMemo(
    () => mounts.filter((m) => m.enabled && !m.readOnly),
    [mounts],
  );
  const defaultWritablePath =
    activeMount && activeMount.enabled && !activeMount.readOnly
      ? normalizedPath
      : writableMounts[0]?.mountPath ?? '/local';

  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(normalizedPath, mounts, locale),
    [normalizedPath, mounts, locale],
  );

  const visibleNodes = useMemo(
    () =>
      selectExplorerNodes(mounts, nodes, {
        currentPath: normalizedPath,
        query: searchQuery,
        starredOnly,
        activeTag,
        sortField,
        sortDirection,
      }),
    [mounts, nodes, normalizedPath, searchQuery, starredOnly, activeTag, sortField, sortDirection],
  );

  const visibleFileCount = useMemo(
    () => visibleNodes.filter((n) => n.kind === 'file').length,
    [visibleNodes],
  );

  const writableFolderChoices = useMemo(
    () => listAllFoldersByMount(writableMounts, nodes),
    [writableMounts, nodes],
  );

  const isCurrentReadOnly = Boolean(activeMount?.readOnly);
  const isCurrentDisabled = Boolean(activeMount && !activeMount.enabled);
  const hasFilters = Boolean(searchQuery.trim() || starredOnly || activeTag);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!draggingOver) setDraggingOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDraggingOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(e.dataTransfer.files, defaultWritablePath);
    }
  };

  const openNewFolderModal = () => {
    setFolderName('');
    setFolderTargetMountPath(defaultWritablePath);
    setFolderModalOpen(true);
  };

  const openNewNoteModal = () => {
    setNoteFileName('workspace-note.md');
    setNoteContent('# Workspace Note\n\nCapture notes, checklists, or snippets here.\n');
    setNoteTargetMountPath(defaultWritablePath);
    setNoteModalOpen(true);
  };

  const openRenameModal = (node: VirtualNode) => {
    setRenameTarget(node);
    setRenameValue(node.name);
  };

  const openMoveModal = (node: VirtualNode) => {
    setMoveTarget(node);
    const firstDest =
      writableFolderChoices.find((c) => c.path !== node.parentPath)?.path ??
      writableFolderChoices[0]?.path ??
      '/local';
    setMoveDestPath(firstDest);
  };

  return (
    <div
      className="relative flex flex-1 flex-col overflow-hidden"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden local file import input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        data-testid="openlist-file-import-input"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files, defaultWritablePath);
            e.target.value = '';
          }
        }}
      />

      {/* Breadcrumb bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ol-border)] bg-[var(--ol-surface)] px-5 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {normalizedPath !== '/' && (
            <button
              type="button"
              onClick={() => onNavigatePath(getParentVirtualPath(normalizedPath))}
              title={t.actionUpDir}
              className="mr-1 inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--ol-border)] text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)]"
            >
              <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <div key={crumb.path} className="flex items-center gap-1">
                  {idx > 0 && (
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--ol-muted)]" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigatePath(crumb.path)}
                    className={`rounded-md px-2 py-1 transition-colors ${
                      isLast
                        ? 'bg-[var(--ol-accent-soft)] font-semibold text-[var(--ol-accent)]'
                        : 'font-medium text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)]'
                    }`}
                  >
                    {crumb.label}
                  </button>
                </div>
              );
            })}
          </nav>

          {normalizedPath !== '/' && (
            <button
              type="button"
              onClick={() => onCopyPath(normalizedPath)}
              className="ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] text-[var(--ol-muted)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)]"
              title={t.actionCopyPath}
            >
              <span>{normalizedPath}</span>
              <Copy className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="openlist-file-count"
            className="rounded-full border border-[var(--ol-border)] bg-[var(--ol-surface-subtle)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--ol-text-secondary)]"
          >
            {t.labelFilesCount(visibleFileCount)}
          </span>
        </div>
      </div>

      {/* Read-only or disabled mount banner */}
      {isCurrentReadOnly && (
        <div className="flex items-center gap-2 border-b border-[var(--ol-amber)]/30 bg-[var(--ol-amber-soft)] px-5 py-2 text-xs font-medium text-[var(--ol-amber)]">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.labelReadOnlyMount}</span>
        </div>
      )}
      {isCurrentDisabled && (
        <div className="flex items-center gap-2 border-b border-[var(--ol-rose)]/30 bg-[var(--ol-rose-soft)] px-5 py-2 text-xs font-medium text-[var(--ol-rose)]">
          <span>{t.labelDisabledMount}</span>
        </div>
      )}

      {/* Action & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--ol-border)] bg-[var(--ol-bg)] px-5 py-3">
        {/* Search & active filters */}
        <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ol-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="openlist-search-input"
              value={searchQuery}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--ol-text)] outline-none transition-colors placeholder:text-[var(--ol-muted)] focus:border-[var(--ol-accent)]"
            />
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--ol-border)] bg-[var(--ol-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ol-accent)] hover:bg-[var(--ol-surface-subtle)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>{t.actionResetFilter}</span>
            </button>
          )}
        </div>

        {/* Sort, View Mode & Write Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Sort group */}
          <div className="inline-flex items-center rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface)] p-0.5 text-[11px]">
            {(['name', 'size', 'modified'] as const).map((field) => {
              const active = sortField === field;
              const label =
                field === 'name'
                  ? t.sortName
                  : field === 'size'
                    ? t.sortSize
                    : t.sortModified;
              return (
                <button
                  key={field}
                  type="button"
                  onClick={() => onChangeSort(field)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--ol-accent-soft)] text-[var(--ol-accent)]'
                      : 'text-[var(--ol-muted)] hover:text-[var(--ol-text)]'
                  }`}
                >
                  <span>{label}</span>
                  {active &&
                    (sortDirection === 'asc' ? (
                      <ArrowUp className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <ArrowDown className="h-3 w-3" aria-hidden="true" />
                    ))}
                </button>
              );
            })}
          </div>

          {/* List vs Grid toggle */}
          <div className="inline-flex items-center rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface)] p-0.5">
            <button
              type="button"
              data-testid="openlist-view-list"
              aria-label={t.viewList}
              aria-pressed={viewMode === 'list'}
              onClick={() => onChangeViewMode('list')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                viewMode === 'list'
                  ? 'bg-[var(--ol-accent)] text-white'
                  : 'text-[var(--ol-muted)] hover:text-[var(--ol-text)]'
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="openlist-view-grid"
              aria-label={t.viewGrid}
              aria-pressed={viewMode === 'grid'}
              onClick={() => onChangeViewMode('grid')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[var(--ol-accent)] text-white'
                  : 'text-[var(--ol-muted)] hover:text-[var(--ol-text)]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Write actions */}
          <button
            type="button"
            disabled={writableMounts.length === 0}
            onClick={openNewFolderModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)] disabled:opacity-45"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[var(--ol-amber)]" aria-hidden="true" />
            <span>{t.actionNewFolder}</span>
          </button>

          <button
            type="button"
            disabled={writableMounts.length === 0}
            onClick={openNewNoteModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)] disabled:opacity-45"
          >
            <FilePlus2 className="h-3.5 w-3.5 text-[var(--ol-accent)]" aria-hidden="true" />
            <span>{t.actionNewNote}</span>
          </button>

          <button
            type="button"
            disabled={writableMounts.length === 0}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ol-accent)] px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-[var(--ol-accent-hover)] disabled:opacity-45"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.actionImportFiles}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area: List Table or Thumbnail Grid */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {visibleNodes.length === 0 ? (
          <div className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--ol-border-strong)] bg-[var(--ol-surface)]/70 p-8 text-center">
            <Folder className="mb-3 h-10 w-10 text-[var(--ol-muted)]/60" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[var(--ol-text)]">{t.emptyFolderTitle}</h3>
            <p className="mt-1 max-w-sm text-xs text-[var(--ol-muted)]">{t.emptyFolderHint}</p>
            {hasFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="mt-3 rounded-lg bg-[var(--ol-accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)]"
              >
                {t.actionResetFilter}
              </button>
            )}
          </div>
        ) : viewMode === 'list' ? (
          <div
            data-testid="openlist-list-table"
            className="overflow-x-auto rounded-2xl border border-[var(--ol-border)] bg-[var(--ol-surface)] shadow-xs"
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--ol-border)] bg-[var(--ol-surface-subtle)]/70 text-[11px] font-semibold text-[var(--ol-muted)]">
                  <th className="py-2.5 pr-3 pl-4">{t.colName}</th>
                  <th className="px-3 py-2.5">{t.colMount}</th>
                  <th className="px-3 py-2.5 text-right">{t.colSize}</th>
                  <th className="px-3 py-2.5">{t.colModified}</th>
                  <th className="py-2.5 pr-4 pl-3 text-right">{t.colActions}</th>
                </tr>
              </thead>
              <tbody>
                {visibleNodes.map((node) => {
                  const mount = mountById.get(node.mountId);
                  const readOnly = Boolean(mount?.readOnly);

                  return (
                    <tr
                      key={node.id}
                      data-testid={`openlist-row-${node.id}`}
                      className="group border-b border-[var(--ol-border)] last:border-b-0 hover:bg-[var(--ol-surface-subtle)]/65 transition-colors"
                    >
                      <td className="py-2.5 pr-3 pl-4">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => onToggleStar(node.id)}
                            aria-label={node.starred ? t.actionUnstar : t.actionStar}
                            className={`shrink-0 transition-colors ${
                              node.starred
                                ? 'text-[var(--ol-amber)]'
                                : 'text-[var(--ol-border-strong)] opacity-60 hover:text-[var(--ol-amber)] hover:opacity-100'
                            }`}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${node.starred ? 'fill-current' : ''}`}
                              aria-hidden="true"
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (node.kind === 'folder') {
                                onNavigatePath(node.path);
                              } else {
                                onPreviewFile(node);
                              }
                            }}
                            className="flex min-w-0 items-center gap-2.5 text-left"
                          >
                            <NodeGlyph node={node} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate font-semibold text-[var(--ol-text)] group-hover:text-[var(--ol-accent)]">
                                  {node.name}
                                </span>
                                {node.tags.slice(0, 3).map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-full bg-[var(--ol-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ol-muted)]"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>
                              <div className="truncate font-mono text-[10px] text-[var(--ol-muted)]">
                                {node.path}
                              </div>
                            </div>
                          </button>
                        </div>
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {mount && (
                          <button
                            type="button"
                            onClick={() => onNavigatePath(mount.mountPath)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${getDriverBadgeClasses(mount.driver)}`}
                          >
                            <span>{getMountDisplayName(mount, locale)}</span>
                            {mount.readOnly && <Lock className="h-2.5 w-2.5" aria-hidden="true" />}
                          </button>
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-right font-mono text-[11px] whitespace-nowrap text-[var(--ol-text-secondary)]">
                        {node.kind === 'folder' ? '—' : formatBytes(node.sizeBytes)}
                      </td>

                      <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap text-[var(--ol-muted)]">
                        {formatModifiedDate(node.modifiedAt, locale)}
                      </td>

                      <td className="py-2.5 pr-4 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {node.kind === 'file' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onPreviewFile(node)}
                                title={t.actionPreview}
                                className="rounded-md p-1.5 text-[var(--ol-muted)] hover:bg-[var(--ol-accent-soft)] hover:text-[var(--ol-accent)]"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDownloadFile(node)}
                                title={t.actionDownload}
                                className="rounded-md p-1.5 text-[var(--ol-muted)] hover:bg-[var(--ol-surface-hover)] hover:text-[var(--ol-text)]"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => openRenameModal(node)}
                            title={t.actionRename}
                            className="rounded-md p-1.5 text-[var(--ol-muted)] hover:bg-[var(--ol-surface-hover)] hover:text-[var(--ol-text)] disabled:opacity-30"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => openMoveModal(node)}
                            title={t.actionMove}
                            className="rounded-md p-1.5 text-[var(--ol-muted)] hover:bg-[var(--ol-surface-hover)] hover:text-[var(--ol-text)] disabled:opacity-30"
                          >
                            <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => onDeleteNode(node.id)}
                            title={t.actionDelete}
                            className="rounded-md p-1.5 text-[var(--ol-muted)] hover:bg-[var(--ol-rose-soft)] hover:text-[var(--ol-rose)] disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* Thumbnail Grid View */
          <div
            data-testid="openlist-thumbnail-grid"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          >
            {visibleNodes.map((node) => {
              const mount = mountById.get(node.mountId);
              const readOnly = Boolean(mount?.readOnly);

              return (
                <div
                  key={node.id}
                  data-testid={`openlist-card-${node.id}`}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--ol-border)] bg-[var(--ol-surface)] shadow-xs transition-all hover:border-[var(--ol-accent)]/45 hover:shadow-md"
                >
                  {/* Thumbnail Preview Surface */}
                  <button
                    type="button"
                    onClick={() => {
                      if (node.kind === 'folder') {
                        onNavigatePath(node.path);
                      } else {
                        onPreviewFile(node);
                      }
                    }}
                    className="relative flex h-36 w-full items-center justify-center overflow-hidden border-b border-[var(--ol-border)] bg-[var(--ol-surface-subtle)]/70 p-3 text-left"
                  >
                    {node.previewKind === 'image' && node.dataUrl ? (
                      <img
                        src={node.dataUrl}
                        alt={node.name}
                        className="h-full w-full rounded-lg object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : node.kind === 'folder' ? (
                      <div className="flex flex-col items-center gap-2">
                        <NodeGlyph node={node} size="lg" />
                        <span className="font-mono text-[10px] text-[var(--ol-muted)]">
                          {node.path}
                        </span>
                      </div>
                    ) : (
                      <div className="flex h-full w-full flex-col justify-between rounded-lg border border-[var(--ol-border)] bg-[var(--ol-surface)] p-2.5">
                        <div className="flex items-center justify-between">
                          <NodeGlyph node={node} />
                          <span className="rounded bg-[var(--ol-surface-subtle)] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[var(--ol-muted)]">
                            {node.ext || 'file'}
                          </span>
                        </div>
                        <p className="line-clamp-3 font-mono text-[10px] leading-relaxed text-[var(--ol-muted)]">
                          {buildFilePreviewExcerpt(node, 110)}
                        </p>
                      </div>
                    )}

                    {mount && (
                      <span
                        className={`absolute top-2.5 left-2.5 rounded-md border px-1.5 py-0.5 text-[9px] font-bold backdrop-blur-sm ${getDriverBadgeClasses(mount.driver)}`}
                      >
                        {getDriverLabel(mount.driver)}
                      </span>
                    )}
                  </button>

                  {/* Card footer */}
                  <div className="flex flex-1 flex-col justify-between p-3">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            node.kind === 'folder'
                              ? onNavigatePath(node.path)
                              : onPreviewFile(node)
                          }
                          className="truncate text-left text-xs font-bold text-[var(--ol-text)] hover:text-[var(--ol-accent)]"
                        >
                          {node.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleStar(node.id)}
                          aria-label={node.starred ? t.actionUnstar : t.actionStar}
                          className={
                            node.starred
                              ? 'text-[var(--ol-amber)]'
                              : 'text-[var(--ol-muted)]/50 hover:text-[var(--ol-amber)]'
                          }
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${node.starred ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>

                      <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[var(--ol-muted)]">
                        <span>{node.kind === 'folder' ? 'DIR' : formatBytes(node.sizeBytes)}</span>
                        <span>{formatModifiedDate(node.modifiedAt, locale)}</span>
                      </div>

                      {node.tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {node.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-[var(--ol-surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--ol-muted)]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-end gap-1 border-t border-[var(--ol-border)] pt-2">
                      {node.kind === 'file' && (
                        <button
                          type="button"
                          onClick={() => onDownloadFile(node)}
                          title={t.actionDownload}
                          className="rounded-md p-1 text-[var(--ol-muted)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => openRenameModal(node)}
                        title={t.actionRename}
                        className="rounded-md p-1 text-[var(--ol-muted)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)] disabled:opacity-30"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => openMoveModal(node)}
                        title={t.actionMove}
                        className="rounded-md p-1 text-[var(--ol-muted)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)] disabled:opacity-30"
                      >
                        <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => onDeleteNode(node.id)}
                        title={t.actionDelete}
                        className="rounded-md p-1 text-[var(--ol-muted)] hover:bg-[var(--ol-rose-soft)] hover:text-[var(--ol-rose)] disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Drag-and-Drop Overlay */}
      {draggingOver && (
        <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--ol-accent)] bg-[var(--ol-surface)]/92 backdrop-blur-xs">
          <Upload className="mb-3 h-10 w-10 text-[var(--ol-accent)]" aria-hidden="true" />
          <p className="text-base font-bold text-[var(--ol-text)]">{t.dropOverlayTitle}</p>
          <p className="mt-1 text-xs text-[var(--ol-muted)]">{t.dropOverlayHint}</p>
          <span className="mt-3 rounded-full bg-[var(--ol-accent-soft)] px-3 py-1 font-mono text-xs font-semibold text-[var(--ol-accent)]">
            → {defaultWritablePath}
          </span>
        </div>
      )}

      {/* New Folder Modal */}
      {folderModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFolderModalOpen(false);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!folderName.trim()) return;
              onCreateFolder(folderTargetMountPath, folderName.trim());
              setFolderModalOpen(false);
            }}
            className="w-full max-w-sm rounded-2xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] p-5 shadow-2xl"
          >
            <h2 className="mb-3 text-sm font-bold text-[var(--ol-text)]">
              {t.modalNewFolderTitle}
            </h2>
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                  {t.modalTargetMountLabel}
                </label>
                <select
                  value={folderTargetMountPath}
                  onChange={(e) => setFolderTargetMountPath(e.target.value)}
                  className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 font-mono text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                >
                  {writableFolderChoices.map((choice) => (
                    <option key={choice.path} value={choice.path}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                  {t.modalFolderNameLabel}
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder={t.modalFolderNamePlaceholder}
                  className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                className="rounded-lg border border-[var(--ol-border)] px-3 py-1.5 text-xs font-medium text-[var(--ol-text-secondary)]"
              >
                {t.modalCancel}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--ol-accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)]"
              >
                {t.modalCreate}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Markdown Note Modal */}
      {noteModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNoteModalOpen(false);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const destMount = resolveMountForPath(mounts, noteTargetMountPath);
              if (!destMount || !noteFileName.trim()) return;
              const safeName = noteFileName.trim().includes('.')
                ? noteFileName.trim()
                : `${noteFileName.trim()}.md`;
              onCreateMarkdownNote(destMount.id, noteTargetMountPath, safeName, noteContent);
              setNoteModalOpen(false);
            }}
            className="w-full max-w-lg rounded-2xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] p-5 shadow-2xl"
          >
            <h2 className="mb-3 text-sm font-bold text-[var(--ol-text)]">{t.modalNewNoteTitle}</h2>
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                    {t.modalTargetMountLabel}
                  </label>
                  <select
                    value={noteTargetMountPath}
                    onChange={(e) => setNoteTargetMountPath(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 font-mono text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                  >
                    {writableFolderChoices.map((choice) => (
                      <option key={choice.path} value={choice.path}>
                        {choice.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                    {t.modalNoteFileNameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={noteFileName}
                    onChange={(e) => setNoteFileName(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 font-mono text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                  {t.modalNoteContentLabel}
                </label>
                <textarea
                  rows={7}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] p-3 font-mono text-xs text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                className="rounded-lg border border-[var(--ol-border)] px-3 py-1.5 text-xs font-medium text-[var(--ol-text-secondary)]"
              >
                {t.modalCancel}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--ol-accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)]"
              >
                {t.modalSave}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRenameTarget(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!renameValue.trim()) return;
              onRenameNode(renameTarget.id, renameValue.trim());
              setRenameTarget(null);
            }}
            className="w-full max-w-sm rounded-2xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] p-5 shadow-2xl"
          >
            <h2 className="mb-3 text-sm font-bold text-[var(--ol-text)]">{t.modalRenameTitle}</h2>
            <input
              type="text"
              autoFocus
              required
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 font-mono text-xs text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-lg border border-[var(--ol-border)] px-3 py-1.5 text-xs font-medium text-[var(--ol-text-secondary)]"
              >
                {t.modalCancel}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--ol-accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)]"
              >
                {t.modalConfirm}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Modal */}
      {moveTarget && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoveTarget(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onMoveNode(moveTarget.id, moveDestPath);
              setMoveTarget(null);
            }}
            className="w-full max-w-sm rounded-2xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] p-5 shadow-2xl"
          >
            <h2 className="mb-1 text-sm font-bold text-[var(--ol-text)]">{t.modalMoveTitle}</h2>
            <p className="mb-3 truncate font-mono text-[11px] text-[var(--ol-muted)]">
              {moveTarget.path}
            </p>
            <label className="mb-1 block text-xs font-semibold text-[var(--ol-text-secondary)]">
              {t.modalDestinationLabel}
            </label>
            <select
              value={moveDestPath}
              onChange={(e) => setMoveDestPath(e.target.value)}
              className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 font-mono text-xs text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
            >
              {writableFolderChoices.map((choice) => (
                <option key={choice.path} value={choice.path}>
                  {choice.label}
                </option>
              ))}
            </select>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="rounded-lg border border-[var(--ol-border)] px-3 py-1.5 text-xs font-medium text-[var(--ol-text-secondary)]"
              >
                {t.modalCancel}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--ol-accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)]"
              >
                {t.modalConfirm}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
