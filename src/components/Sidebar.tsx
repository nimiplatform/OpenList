import {
  BookOpen,
  Cloud,
  Database,
  FolderOpen,
  HardDrive,
  Lock,
  Server,
  Star,
  Tag,
  X,
} from 'lucide-react';
import {
  collectAllTags,
  computeMountQuota,
  computeTotalQuota,
  formatBytes,
  normalizeVirtualPath,
} from '@/openlist/fs-engine';
import { getMountDisplayName, I18N } from '@/openlist/i18n';
import type {
  ActiveNavTab,
  AppLocale,
  StorageDriver,
  StorageMount,
  VirtualNode,
} from '@/openlist/types';
import { OpenListLogo } from './OpenListLogo';

export interface SidebarProps {
  readonly locale: AppLocale;
  readonly activeTab: ActiveNavTab;
  readonly currentPath: string;
  readonly mounts: readonly StorageMount[];
  readonly nodes: readonly VirtualNode[];
  readonly starredOnly: boolean;
  readonly activeTag: string | null;
  readonly onSelectTab: (tab: ActiveNavTab) => void;
  readonly onSelectPath: (virtualPath: string) => void;
  readonly onToggleStarredOnly: () => void;
  readonly onSelectTag: (tag: string | null) => void;
}

function DriverIcon({ driver, className }: { readonly driver: StorageDriver; readonly className?: string }) {
  switch (driver) {
    case 'local':
      return <HardDrive className={className} aria-hidden="true" />;
    case 'webdav':
      return <Server className={className} aria-hidden="true" />;
    case 's3':
      return <Cloud className={className} aria-hidden="true" />;
    case 'docs':
      return <BookOpen className={className} aria-hidden="true" />;
    case 'ftp':
      return <Database className={className} aria-hidden="true" />;
  }
}

export function Sidebar({
  locale,
  activeTab,
  currentPath,
  mounts,
  nodes,
  starredOnly,
  activeTag,
  onSelectTab,
  onSelectPath,
  onToggleStarredOnly,
  onSelectTag,
}: SidebarProps) {
  const t = I18N[locale];
  const normalizedCurrent = normalizeVirtualPath(currentPath);
  const totalQuota = computeTotalQuota(mounts, nodes);
  const tags = collectAllTags(mounts, nodes);
  const enabledIds = new Set(mounts.filter((m) => m.enabled).map((m) => m.id));
  const starredCount = nodes.filter(
    (n) => n.kind === 'file' && n.starred && enabledIds.has(n.mountId),
  ).length;

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-[var(--ol-border)] bg-[var(--ol-surface)]">
      {/* Brand header */}
      <div className="flex items-center gap-2.5 border-b border-[var(--ol-border)] px-4 py-3.5">
        <OpenListLogo className="h-8 w-8 shrink-0" />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-bold tracking-tight text-[var(--ol-text)]">
              OpenList
            </span>
            <span className="rounded bg-[var(--ol-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--ol-accent)]">
              v4
            </span>
          </div>
          <p className="truncate text-[11px] text-[var(--ol-muted)]">{t.appSubtitle}</p>
        </div>
      </div>

      {/* Primary navigation */}
      <nav className="space-y-1 px-3 pt-3" aria-label="Primary">
        <button
          type="button"
          data-testid="openlist-nav-files"
          onClick={() => onSelectTab('files')}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'files'
              ? 'bg-[var(--ol-accent-soft)] text-[var(--ol-accent)]'
              : 'text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)]'
          }`}
        >
          <span className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4" aria-hidden="true" />
            <span>{t.navExplorer}</span>
          </span>
          <span className="rounded-full bg-[var(--ol-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ol-muted)]">
            {totalQuota.totalFiles}
          </span>
        </button>

        <button
          type="button"
          data-testid="openlist-nav-mounts"
          onClick={() => onSelectTab('mounts')}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'mounts'
              ? 'bg-[var(--ol-accent-soft)] text-[var(--ol-accent)]'
              : 'text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Database className="h-4 w-4" aria-hidden="true" />
            <span>{t.navMounts}</span>
          </span>
          <span className="rounded-full bg-[var(--ol-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ol-muted)]">
            {totalQuota.activeMounts}/{totalQuota.totalMounts}
          </span>
        </button>
      </nav>

      {/* Scrollable mounts + filters */}
      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {/* Mounted Storage Drives */}
        <section>
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ol-muted)]">
              {t.sidebarMountedDrives}
            </span>
            <button
              type="button"
              onClick={() => {
                onSelectTab('files');
                onSelectPath('/');
              }}
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                activeTab === 'files' && normalizedCurrent === '/'
                  ? 'bg-[var(--ol-accent)] text-white'
                  : 'text-[var(--ol-accent)] hover:bg-[var(--ol-accent-soft)]'
              }`}
            >
              {t.sidebarAllMounts}
            </button>
          </div>

          <div className="space-y-1.5">
            {mounts.map((mount) => {
              const quota = computeMountQuota(mount, nodes);
              const mp = normalizeVirtualPath(mount.mountPath);
              const isSelected =
                activeTab === 'files' &&
                (normalizedCurrent === mp || normalizedCurrent.startsWith(`${mp}/`));
              const barWidth = Math.max(quota.usedBytes > 0 ? 4 : 0, quota.usagePercent);

              return (
                <button
                  key={mount.id}
                  type="button"
                  data-testid={`openlist-sidebar-mount-${mount.id}`}
                  onClick={() => {
                    onSelectTab('files');
                    onSelectPath(mp);
                  }}
                  className={`group w-full rounded-xl border px-2.5 py-2 text-left transition-all ${
                    isSelected
                      ? 'border-[var(--ol-accent)]/40 bg-[var(--ol-accent-soft)]/70'
                      : 'border-transparent hover:border-[var(--ol-border)] hover:bg-[var(--ol-surface-subtle)]'
                  } ${!mount.enabled ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white"
                        style={{ backgroundColor: mount.accentColor }}
                      >
                        <DriverIcon driver={mount.driver} className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-xs font-semibold text-[var(--ol-text)]">
                            {getMountDisplayName(mount, locale)}
                          </span>
                          {mount.readOnly && (
                            <Lock
                              className="h-3 w-3 shrink-0 text-[var(--ol-amber)]"
                              aria-label={t.labelReadOnly}
                            />
                          )}
                        </div>
                        <div className="truncate font-mono text-[10px] text-[var(--ol-muted)]">
                          {mount.mountPath}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] font-medium text-[var(--ol-muted)]">
                      {quota.fileCount}
                    </span>
                  </div>

                  {/* Live Storage Quota Usage Bar */}
                  <div className="mt-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ol-border)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${barWidth}%`,
                          backgroundColor:
                            quota.usagePercent >= 85 ? 'var(--ol-rose)' : mount.accentColor,
                        }}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[var(--ol-muted)]">
                      <span>
                        {t.mountsUsedOf(formatBytes(quota.usedBytes), formatBytes(quota.quotaBytes))}
                      </span>
                      <span>{quota.usagePercent.toFixed(1)}%</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Quick Filters: Starred & Tags */}
        <section>
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ol-muted)]">
              {t.sidebarQuickFilters}
            </span>
            {(starredOnly || activeTag) && (
              <button
                type="button"
                onClick={() => {
                  if (starredOnly) onToggleStarredOnly();
                  if (activeTag) onSelectTag(null);
                }}
                className="text-[10px] font-semibold text-[var(--ol-accent)] hover:underline"
              >
                {t.sidebarClearTag}
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="openlist-filter-starred"
            onClick={() => {
              onSelectTab('files');
              onToggleStarredOnly();
            }}
            className={`mb-2.5 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              starredOnly
                ? 'bg-[var(--ol-amber-soft)] text-[var(--ol-amber)]'
                : 'text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Star
                className={`h-3.5 w-3.5 ${starredOnly ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
              <span>{t.sidebarStarred}</span>
            </span>
            <span className="font-mono text-[10px]">{starredCount}</span>
          </button>

          <div className="px-1">
            <div className="mb-1.5 flex items-center gap-1 px-1 text-[10px] font-semibold text-[var(--ol-muted)]">
              <Tag className="h-3 w-3" aria-hidden="true" />
              <span>{t.sidebarTags}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {tags.slice(0, 14).map(({ tag, count }) => {
                const selected = activeTag?.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      onSelectTab('files');
                      onSelectTag(selected ? null : tag);
                    }}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      selected
                        ? 'border-[var(--ol-accent)] bg-[var(--ol-accent)] text-white'
                        : 'border-[var(--ol-border)] bg-[var(--ol-surface-subtle)] text-[var(--ol-text-secondary)] hover:border-[var(--ol-border-strong)] hover:text-[var(--ol-text)]'
                    }`}
                  >
                    <span>#{tag}</span>
                    <span className="opacity-70">{count}</span>
                    {selected && <X className="h-2.5 w-2.5" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Aggregate Storage Quota Card */}
      <div className="border-t border-[var(--ol-border)] bg-[var(--ol-surface-subtle)]/50 p-3">
        <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[var(--ol-text-secondary)]">
          <span>{t.sidebarTotalStorage}</span>
          <span className="font-mono text-[var(--ol-accent)]">
            {totalQuota.usagePercent.toFixed(1)}%
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ol-border)]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#0ea5e9] to-[#2563eb] transition-all duration-300"
            style={{ width: `${Math.max(totalQuota.usedBytes > 0 ? 3 : 0, totalQuota.usagePercent)}%` }}
          />
        </div>
        <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--ol-muted)]">
          <span>
            {formatBytes(totalQuota.usedBytes)} / {formatBytes(totalQuota.quotaBytes)}
          </span>
          <span>{t.labelFilesCount(totalQuota.totalFiles)}</span>
        </div>
      </div>
    </aside>
  );
}
