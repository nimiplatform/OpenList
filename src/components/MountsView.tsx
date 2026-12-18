import {
  CheckCircle2,
  Database,
  FolderOpen,
  Lock,
  Plus,
  Settings2,
  Trash2,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { computeMountQuota, formatBytes } from '@/openlist/fs-engine';
import { getMountDescription, getMountDisplayName, I18N } from '@/openlist/i18n';
import type {
  AppLocale,
  StorageDriver,
  StorageMount,
  VirtualNode,
} from '@/openlist/types';
import { getDriverBadgeClasses, getDriverLabel } from './OpenListLogo';

export interface MountsViewProps {
  readonly locale: AppLocale;
  readonly mounts: readonly StorageMount[];
  readonly nodes: readonly VirtualNode[];
  readonly onOpenMount: (mountPath: string) => void;
  readonly onToggleFlag: (
    mountId: string,
    flag: 'enabled' | 'cacheEnabled' | 'readOnly',
  ) => void;
  readonly onAddMount: (draft: {
    readonly name: string;
    readonly nameZh?: string;
    readonly mountPath: string;
    readonly driver: StorageDriver;
    readonly endpointLabel: string;
    readonly quotaGb: number;
    readonly cacheEnabled: boolean;
    readonly readOnly: boolean;
    readonly description?: string;
  }) => { readonly ok: boolean; readonly error?: string };
  readonly onUpdateMount: (
    mountId: string,
    patch: {
      readonly name: string;
      readonly endpointLabel: string;
      readonly quotaBytes: number;
      readonly cacheEnabled: boolean;
      readonly readOnly: boolean;
      readonly enabled: boolean;
    },
  ) => void;
  readonly onRemoveMount: (mountId: string) => void;
}

const DRIVERS: readonly StorageDriver[] = ['local', 'webdav', 's3', 'docs', 'ftp'];

export function MountsView({
  locale,
  mounts,
  nodes,
  onOpenMount,
  onToggleFlag,
  onAddMount,
  onUpdateMount,
  onRemoveMount,
}: MountsViewProps) {
  const t = I18N[locale];
  const [modalMode, setModalMode] = useState<'closed' | 'add' | 'edit'>('closed');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  const [name, setName] = useState('');
  const [mountPath, setMountPath] = useState('/cloud-backup');
  const [driver, setDriver] = useState<StorageDriver>('s3');
  const [endpointLabel, setEndpointLabel] = useState('s3://personal-backup-bucket');
  const [quotaGb, setQuotaGb] = useState('4');
  const [cacheEnabled, setCacheEnabled] = useState(true);
  const [readOnly, setReadOnly] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const openAddModal = () => {
    setFormError('');
    setEditingId(null);
    setName('');
    setMountPath('/cloud-backup');
    setDriver('s3');
    setEndpointLabel('s3://openlist-backup');
    setQuotaGb('4');
    setCacheEnabled(true);
    setReadOnly(false);
    setEnabled(true);
    setModalMode('add');
  };

  const openEditModal = (mount: StorageMount) => {
    setFormError('');
    setEditingId(mount.id);
    setName(mount.name);
    setMountPath(mount.mountPath);
    setDriver(mount.driver);
    setEndpointLabel(mount.endpointLabel);
    setQuotaGb(String(Math.round((mount.quotaBytes / (1024 * 1024 * 1024)) * 10) / 10));
    setCacheEnabled(mount.cacheEnabled);
    setReadOnly(mount.readOnly);
    setEnabled(mount.enabled);
    setModalMode('edit');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedGb = Number.parseFloat(quotaGb);
    if (!Number.isFinite(parsedGb) || parsedGb <= 0) {
      setFormError('Quota must be a positive number in GB.');
      return;
    }

    if (modalMode === 'add') {
      const result = onAddMount({
        name,
        mountPath,
        driver,
        endpointLabel,
        quotaGb: parsedGb,
        cacheEnabled,
        readOnly,
      });
      if (!result.ok) {
        setFormError(result.error ?? 'Failed to add storage mount.');
        return;
      }
      setModalMode('closed');
    } else if (modalMode === 'edit' && editingId) {
      if (!name.trim()) {
        setFormError('Mount name is required.');
        return;
      }
      onUpdateMount(editingId, {
        name: name.trim(),
        endpointLabel: endpointLabel.trim(),
        quotaBytes: Math.max(0.25, parsedGb) * 1024 * 1024 * 1024,
        cacheEnabled,
        readOnly,
        enabled,
      });
      setModalMode('closed');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-[var(--ol-text)]">
              <Database className="h-5 w-5 text-[var(--ol-accent)]" aria-hidden="true" />
              <span>{t.mountsTitle}</span>
            </h1>
            <p className="mt-1 text-xs text-[var(--ol-muted)]">{t.mountsSubtitle}</p>
          </div>
          <button
            type="button"
            data-testid="openlist-add-mount-btn"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ol-accent)] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[var(--ol-accent-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t.mountsAddButton}</span>
          </button>
        </div>

        {/* Mount cards */}
        <div className="grid gap-4 md:grid-cols-2">
          {mounts.map((mount) => {
            const quota = computeMountQuota(mount, nodes);
            const barWidth = Math.max(quota.usedBytes > 0 ? 3 : 0, quota.usagePercent);
            const canDelete = mounts.length > 1;

            return (
              <div
                key={mount.id}
                data-testid={`openlist-mount-card-${mount.id}`}
                className={`flex flex-col justify-between rounded-2xl border bg-[var(--ol-surface)] p-5 shadow-xs transition-all ${
                  mount.enabled
                    ? 'border-[var(--ol-border)]'
                    : 'border-dashed border-[var(--ol-border-strong)] opacity-75'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: mount.accentColor }}
                        />
                        <h2 className="truncate text-sm font-bold text-[var(--ol-text)]">
                          {getMountDisplayName(mount, locale)}
                        </h2>
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${getDriverBadgeClasses(mount.driver)}`}
                        >
                          {getDriverLabel(mount.driver)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--ol-muted)]">
                        <span className="font-semibold text-[var(--ol-accent)]">
                          {mount.mountPath}
                        </span>
                        <span>·</span>
                        <span className="truncate">{mount.endpointLabel}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleFlag(mount.id, 'enabled')}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        mount.enabled
                          ? 'bg-[var(--ol-emerald-soft)] text-[var(--ol-emerald)]'
                          : 'bg-[var(--ol-surface-subtle)] text-[var(--ol-muted)]'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>{mount.enabled ? t.labelActive : t.labelDisabled}</span>
                    </button>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-[var(--ol-text-secondary)]">
                    {getMountDescription(mount, locale)}
                  </p>

                  {/* Quota Usage Bar */}
                  <div className="mt-4 rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface-subtle)]/50 p-3">
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-[var(--ol-text)]">
                        {t.mountsUsedOf(
                          formatBytes(quota.usedBytes),
                          formatBytes(quota.quotaBytes),
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--ol-muted)]">
                        {quota.usagePercent.toFixed(1)}% · {t.labelFilesCount(quota.fileCount)} ·{' '}
                        {t.labelFoldersCount(quota.folderCount)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ol-border)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${barWidth}%`,
                          backgroundColor:
                            quota.usagePercent >= 85 ? 'var(--ol-rose)' : mount.accentColor,
                        }}
                      />
                    </div>
                  </div>

                  {/* Policy toggles */}
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleFlag(mount.id, 'cacheEnabled')}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        mount.cacheEnabled
                          ? 'border-[var(--ol-sky)]/35 bg-[var(--ol-sky-soft)] text-[var(--ol-sky)]'
                          : 'border-[var(--ol-border)] bg-[var(--ol-surface-subtle)] text-[var(--ol-muted)]'
                      }`}
                    >
                      <Zap className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {t.labelCachingOn} {mount.cacheEnabled ? `(${mount.cacheTtlSec || 300}s)` : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleFlag(mount.id, 'readOnly')}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        mount.readOnly
                          ? 'border-[var(--ol-amber)]/40 bg-[var(--ol-amber-soft)] text-[var(--ol-amber)]'
                          : 'border-[var(--ol-border)] bg-[var(--ol-surface-subtle)] text-[var(--ol-text-secondary)]'
                      }`}
                    >
                      {mount.readOnly ? (
                        <Lock className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{mount.readOnly ? t.labelReadOnly : t.labelWritable}</span>
                    </button>
                  </div>
                </div>

                {/* Card actions */}
                <div className="mt-4 flex items-center justify-between border-t border-[var(--ol-border)] pt-3">
                  <button
                    type="button"
                    onClick={() => onOpenMount(mount.mountPath)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ol-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--ol-accent)] hover:bg-[var(--ol-accent)] hover:text-white transition-colors"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.mountsOpenDrive}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(mount)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--ol-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)]"
                    >
                      <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.mountsEdit}</span>
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => onRemoveMount(mount.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--ol-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--ol-rose)] hover:bg-[var(--ol-rose-soft)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.mountsDelete}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Add / Edit Mount Modal */}
      {modalMode !== 'closed' && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[1px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalMode('closed');
          }}
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-2xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] p-5 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--ol-text)]">
                {modalMode === 'add' ? t.mountsAddModalTitle : t.mountsEditModalTitle}
              </h2>
              <button
                type="button"
                onClick={() => setModalMode('closed')}
                className="rounded-lg p-1 text-[var(--ol-muted)] hover:bg-[var(--ol-surface-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="mb-3 rounded-lg border border-[var(--ol-rose)]/35 bg-[var(--ol-rose-soft)] px-3 py-2 text-xs text-[var(--ol-rose)]">
                {formError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                  {t.mountsNameLabel}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Cloud Backup OSS"
                  className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                />
              </div>

              {modalMode === 'add' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                      {t.mountsPathLabel}
                    </label>
                    <input
                      type="text"
                      required
                      value={mountPath}
                      onChange={(e) => setMountPath(e.target.value)}
                      placeholder="/backup-oss"
                      className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 font-mono text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                      {t.mountsDriverLabel}
                    </label>
                    <select
                      value={driver}
                      onChange={(e) => setDriver(e.target.value as StorageDriver)}
                      className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                    >
                      {DRIVERS.map((d) => (
                        <option key={d} value={d}>
                          {getDriverLabel(d)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                    {t.mountsEndpointLabel}
                  </label>
                  <input
                    type="text"
                    value={endpointLabel}
                    onChange={(e) => setEndpointLabel(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 font-mono text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[var(--ol-text-secondary)]">
                    {t.mountsQuotaGbLabel}
                  </label>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={quotaGb}
                    onChange={(e) => setQuotaGb(e.target.value)}
                    className="w-full rounded-lg border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 font-mono text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface-subtle)]/50 p-3">
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="font-medium text-[var(--ol-text)]">{t.mountsCacheToggle}</span>
                  <input
                    type="checkbox"
                    checked={cacheEnabled}
                    onChange={(e) => setCacheEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[var(--ol-accent)]"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span className="font-medium text-[var(--ol-text)]">{t.mountsReadOnlyToggle}</span>
                  <input
                    type="checkbox"
                    checked={readOnly}
                    onChange={(e) => setReadOnly(e.target.checked)}
                    className="h-4 w-4 accent-[var(--ol-accent)]"
                  />
                </label>
                {modalMode === 'edit' && (
                  <label className="flex cursor-pointer items-center justify-between">
                    <span className="font-medium text-[var(--ol-text)]">{t.mountsEnabledToggle}</span>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[var(--ol-accent)]"
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalMode('closed')}
                className="rounded-lg border border-[var(--ol-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)]"
              >
                {t.modalCancel}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--ol-accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)]"
              >
                {modalMode === 'add' ? t.modalCreate : t.modalSave}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
