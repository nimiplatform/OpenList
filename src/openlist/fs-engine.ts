import type {
  AppLocale,
  BreadcrumbSegment,
  FilePreviewKind,
  MountQuotaSummary,
  OpenListState,
  SortDirection,
  SortField,
  StorageDriver,
  StorageMount,
  TotalQuotaSummary,
  VirtualNode,
} from './types';
import { getMountDisplayName } from './i18n';

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'go',
  'rs',
  'yaml',
  'yml',
  'toml',
  'sh',
  'bash',
  'sql',
  'css',
  'html',
  'xml',
  'ini',
  'conf',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac']);

export function createNodeId(prefix = 'node'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Normalizes any POSIX-style virtual path to canonical form:
 * - Always starts with '/'
 * - Collapses duplicate slashes and resolves '.' and '..'
 * - Strips trailing slash except for root '/'
 */
export function normalizeVirtualPath(rawPath: string): string {
  const cleaned = rawPath.replace(/\\/g, '/').trim();
  if (!cleaned || cleaned === '/') return '/';
  const rawSegments = cleaned.split('/');
  const stack: string[] = [];
  for (const segment of rawSegments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      stack.pop();
    } else {
      stack.push(segment);
    }
  }
  return stack.length === 0 ? '/' : `/${stack.join('/')}`;
}

export function joinVirtualPath(...parts: readonly string[]): string {
  return normalizeVirtualPath(parts.filter(Boolean).join('/'));
}

export function splitVirtualPath(virtualPath: string): readonly string[] {
  const normalized = normalizeVirtualPath(virtualPath);
  if (normalized === '/') return [];
  return normalized.slice(1).split('/');
}

export function getParentVirtualPath(virtualPath: string): string {
  const segments = splitVirtualPath(virtualPath);
  if (segments.length <= 1) return '/';
  return `/${segments.slice(0, -1).join('/')}`;
}

export function getBaseName(virtualPath: string): string {
  const segments = splitVirtualPath(virtualPath);
  return segments.length > 0 ? segments[segments.length - 1]! : '';
}

export function extractExtension(fileName: string): string {
  const base = fileName.trim();
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1).toLowerCase();
}

export function inferPreviewKind(fileName: string, mimeType = ''): FilePreviewKind {
  const ext = extractExtension(fileName);
  const mime = mimeType.toLowerCase();
  if (ext === 'md' || ext === 'mdx' || ext === 'markdown' || mime.includes('markdown')) {
    return 'markdown';
  }
  if (ext === 'json' || mime.includes('json')) {
    return 'json';
  }
  if (ext === 'csv' || mime.includes('csv')) {
    return 'csv';
  }
  if (IMAGE_EXTENSIONS.has(ext) || mime.startsWith('image/')) {
    return 'image';
  }
  if (AUDIO_EXTENSIONS.has(ext) || mime.startsWith('audio/')) {
    return 'audio';
  }
  if (CODE_EXTENSIONS.has(ext)) {
    return 'code';
  }
  return 'text';
}

export function inferMimeType(fileName: string): string {
  const ext = extractExtension(fileName);
  switch (ext) {
    case 'md':
    case 'markdown':
      return 'text/markdown';
    case 'json':
      return 'application/json';
    case 'csv':
      return 'text/csv';
    case 'ts':
    case 'tsx':
      return 'text/typescript';
    case 'js':
    case 'jsx':
      return 'text/javascript';
    case 'py':
      return 'text/x-python';
    case 'svg':
      return 'image/svg+xml';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'wav':
      return 'audio/wav';
    case 'mp3':
      return 'audio/mpeg';
    case 'ogg':
      return 'audio/ogg';
    default:
      return 'text/plain';
  }
}

export function resolveMountForPath(
  mounts: readonly StorageMount[],
  virtualPath: string,
): StorageMount | null {
  const normalized = normalizeVirtualPath(virtualPath);
  if (normalized === '/') return null;

  // Sort longest mountPath first so nested mounts match deterministically
  const sorted = [...mounts].sort(
    (a, b) => normalizeVirtualPath(b.mountPath).length - normalizeVirtualPath(a.mountPath).length,
  );
  for (const mount of sorted) {
    const mp = normalizeVirtualPath(mount.mountPath);
    if (normalized === mp || normalized.startsWith(`${mp}/`)) {
      return mount;
    }
  }
  return null;
}

export function buildBreadcrumbs(
  currentPath: string,
  mounts: readonly StorageMount[],
  locale: AppLocale = 'en',
): readonly BreadcrumbSegment[] {
  const normalized = normalizeVirtualPath(currentPath);
  const rootLabel = locale === 'zh' ? '全部挂载点' : 'All Mounts';
  const crumbs: BreadcrumbSegment[] = [{ label: rootLabel, path: '/', mountId: null }];

  if (normalized === '/') {
    return crumbs;
  }

  const mount = resolveMountForPath(mounts, normalized);
  if (!mount) {
    const parts = splitVirtualPath(normalized);
    let acc = '';
    for (const part of parts) {
      acc = `${acc}/${part}`;
      crumbs.push({ label: part, path: acc, mountId: null });
    }
    return crumbs;
  }

  const mountPath = normalizeVirtualPath(mount.mountPath);
  crumbs.push({
    label: getMountDisplayName(mount, locale),
    path: mountPath,
    mountId: mount.id,
  });

  if (normalized === mountPath) {
    return crumbs;
  }

  const relative = normalized.slice(mountPath.length + 1);
  const relSegments = relative.split('/').filter(Boolean);
  let acc = mountPath;
  for (const seg of relSegments) {
    acc = `${acc}/${seg}`;
    crumbs.push({ label: seg, path: acc, mountId: mount.id });
  }
  return crumbs;
}

export function computeMountQuota(
  mount: StorageMount,
  nodes: readonly VirtualNode[],
): MountQuotaSummary {
  let usedBytes = 0;
  let fileCount = 0;
  let folderCount = 0;

  for (const node of nodes) {
    if (node.mountId !== mount.id) continue;
    if (node.kind === 'folder') {
      folderCount += 1;
    } else {
      fileCount += 1;
      usedBytes += Math.max(0, node.sizeBytes);
    }
  }

  const quotaBytes = Math.max(1, mount.quotaBytes);
  const usagePercent = Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10);

  return {
    mountId: mount.id,
    usedBytes,
    quotaBytes: mount.quotaBytes,
    usagePercent,
    fileCount,
    folderCount,
  };
}

export function computeTotalQuota(
  mounts: readonly StorageMount[],
  nodes: readonly VirtualNode[],
): TotalQuotaSummary {
  const enabledIds = new Set(mounts.filter((m) => m.enabled).map((m) => m.id));
  let usedBytes = 0;
  let quotaBytes = 0;
  let totalFiles = 0;
  let totalFolders = 0;

  for (const mount of mounts) {
    if (!mount.enabled) continue;
    quotaBytes += Math.max(0, mount.quotaBytes);
  }

  for (const node of nodes) {
    if (!enabledIds.has(node.mountId)) continue;
    if (node.kind === 'folder') {
      totalFolders += 1;
    } else {
      totalFiles += 1;
      usedBytes += Math.max(0, node.sizeBytes);
    }
  }

  const usagePercent =
    quotaBytes > 0 ? Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10) : 0;

  return {
    usedBytes,
    quotaBytes,
    usagePercent,
    totalFiles,
    totalFolders,
    activeMounts: enabledIds.size,
    totalMounts: mounts.length,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

export function formatModifiedDate(iso: string, locale: AppLocale = 'en'): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const d = new Date(ts);
  if (locale === 'zh') {
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day} ${hh}:${mm}`;
  }
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export interface ExplorerFilterOptions {
  readonly currentPath: string;
  readonly query?: string;
  readonly starredOnly?: boolean;
  readonly activeTag?: string | null;
  readonly sortField: SortField;
  readonly sortDirection: SortDirection;
}

/**
 * Selects visible nodes for the explorer:
 * - At root '/' (All Mounts overview) or when search/tag/starred filter is active,
 *   returns matching files across enabled mounts (or scoped inside `currentPath` when inside a mount).
 * - Inside a specific directory with no active filter, returns direct children (folders + files).
 * - Always sorts folders first, then applies sortField + sortDirection deterministically.
 */
export function selectExplorerNodes(
  mounts: readonly StorageMount[],
  nodes: readonly VirtualNode[],
  options: ExplorerFilterOptions,
): readonly VirtualNode[] {
  const enabledMountIds = new Set(mounts.filter((m) => m.enabled).map((m) => m.id));
  const normalizedPath = normalizeVirtualPath(options.currentPath);
  const needle = options.query?.trim().toLowerCase() ?? '';
  const activeTag = options.activeTag?.trim().toLowerCase() ?? '';
  const starredOnly = Boolean(options.starredOnly);
  const hasFilter = Boolean(needle || activeTag || starredOnly);

  let pool: VirtualNode[];

  if (normalizedPath === '/') {
    // Unified cross-mount overview: show files from all enabled mounts
    pool = nodes.filter((n) => enabledMountIds.has(n.mountId) && n.kind === 'file');
  } else if (hasFilter) {
    // Scoped recursive filter within current mount/folder
    const prefix = `${normalizedPath}/`;
    pool = nodes.filter(
      (n) =>
        enabledMountIds.has(n.mountId) &&
        (n.path === normalizedPath || n.path.startsWith(prefix)) &&
        n.path !== normalizedPath,
    );
  } else {
    // Direct children inside current directory
    pool = nodes.filter(
      (n) => enabledMountIds.has(n.mountId) && normalizeVirtualPath(n.parentPath) === normalizedPath,
    );
  }

  if (starredOnly) {
    pool = pool.filter((n) => n.starred);
  }

  if (activeTag) {
    pool = pool.filter((n) => n.tags.some((t) => t.toLowerCase() === activeTag));
  }

  if (needle) {
    pool = pool.filter((n) => {
      const hay = [
        n.name,
        n.path,
        n.ext,
        n.tags.join(' '),
        n.summary ?? '',
        (n.content ?? '').slice(0, 600),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(needle);
    });
  }

  const dir = options.sortDirection === 'asc' ? 1 : -1;
  return [...pool].sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'folder' ? -1 : 1;
    }
    if (options.sortField === 'size') {
      const diff = a.sizeBytes - b.sizeBytes;
      if (diff !== 0) return diff * dir;
    } else if (options.sortField === 'modified') {
      const diff = Date.parse(a.modifiedAt) - Date.parse(b.modifiedAt);
      if (diff !== 0) return diff * dir;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) * dir;
  });
}

export function collectAllTags(
  mounts: readonly StorageMount[],
  nodes: readonly VirtualNode[],
): readonly { readonly tag: string; readonly count: number }[] {
  const enabledIds = new Set(mounts.filter((m) => m.enabled).map((m) => m.id));
  const counts = new Map<string, number>();
  for (const node of nodes) {
    if (!enabledIds.has(node.mountId) || node.kind !== 'file') continue;
    for (const raw of node.tags) {
      const tag = raw.trim();
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function sanitizeSegmentName(rawName: string): string {
  return rawName.replace(/[\\/]+/g, '-').trim();
}

export interface MutationResult {
  readonly ok: boolean;
  readonly state: OpenListState;
  readonly error?: string;
  readonly affectedNode?: VirtualNode;
}

/**
 * Ensures every intermediate folder along `folderPath` inside `mount` exists.
 */
export function ensureFolderHierarchy(
  state: OpenListState,
  mountId: string,
  targetFolderPath: string,
): { readonly state: OpenListState; readonly folderPath: string } {
  const mount = state.mounts.find((m) => m.id === mountId);
  if (!mount) return { state, folderPath: targetFolderPath };

  const mountRoot = normalizeVirtualPath(mount.mountPath);
  const normalizedTarget = normalizeVirtualPath(targetFolderPath);
  if (normalizedTarget === mountRoot || !normalizedTarget.startsWith(`${mountRoot}/`)) {
    return { state, folderPath: mountRoot };
  }

  const relSegments = normalizedTarget.slice(mountRoot.length + 1).split('/').filter(Boolean);
  let acc = mountRoot;
  const existingPaths = new Set(state.nodes.map((n) => normalizeVirtualPath(n.path)));
  const addedFolders: VirtualNode[] = [];
  const now = new Date().toISOString();

  for (const seg of relSegments) {
    const parent = acc;
    acc = `${acc}/${seg}`;
    if (!existingPaths.has(acc)) {
      existingPaths.add(acc);
      addedFolders.push({
        id: createNodeId('fld'),
        mountId: mount.id,
        path: acc,
        parentPath: parent,
        name: seg,
        kind: 'folder',
        ext: '',
        mimeType: 'inode/directory',
        previewKind: null,
        sizeBytes: 0,
        modifiedAt: now,
        starred: false,
        tags: [],
      });
    }
  }

  if (addedFolders.length === 0) {
    return { state, folderPath: acc };
  }

  return {
    state: {
      ...state,
      nodes: [...state.nodes, ...addedFolders],
    },
    folderPath: acc,
  };
}

export function createFolderInState(
  state: OpenListState,
  parentPath: string,
  rawFolderName: string,
): MutationResult {
  const name = sanitizeSegmentName(rawFolderName);
  if (!name || name === '.' || name === '..') {
    return { ok: false, state, error: 'Invalid folder name.' };
  }
  const normalizedParent = normalizeVirtualPath(parentPath);
  const mount = resolveMountForPath(state.mounts, normalizedParent);
  if (!mount) {
    return { ok: false, state, error: 'Select a storage mount first.' };
  }
  if (mount.readOnly) {
    return { ok: false, state, error: 'Mount is read-only.' };
  }

  const newPath = joinVirtualPath(normalizedParent, name);
  if (state.nodes.some((n) => normalizeVirtualPath(n.path) === newPath)) {
    return { ok: false, state, error: 'An item with this name already exists here.' };
  }

  const folder: VirtualNode = {
    id: createNodeId('fld'),
    mountId: mount.id,
    path: newPath,
    parentPath: normalizedParent,
    name,
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: new Date().toISOString(),
    starred: false,
    tags: [],
  };

  return {
    ok: true,
    state: { ...state, nodes: [...state.nodes, folder] },
    affectedNode: folder,
  };
}

export function renameNodeInState(
  state: OpenListState,
  nodeId: string,
  rawNewName: string,
): MutationResult {
  const newName = sanitizeSegmentName(rawNewName);
  if (!newName || newName === '.' || newName === '..') {
    return { ok: false, state, error: 'Invalid name.' };
  }
  const target = state.nodes.find((n) => n.id === nodeId);
  if (!target) return { ok: false, state, error: 'Item not found.' };

  const mount = state.mounts.find((m) => m.id === target.mountId);
  if (mount?.readOnly) {
    return { ok: false, state, error: 'Mount is read-only.' };
  }

  const oldPath = normalizeVirtualPath(target.path);
  const newPath = joinVirtualPath(target.parentPath, newName);
  if (oldPath === newPath) {
    return { ok: true, state, affectedNode: target };
  }

  if (state.nodes.some((n) => n.id !== nodeId && normalizeVirtualPath(n.path) === newPath)) {
    return { ok: false, state, error: 'An item with this name already exists in this folder.' };
  }

  const now = new Date().toISOString();
  const oldPrefix = `${oldPath}/`;
  let updatedTarget: VirtualNode | undefined;

  const nextNodes = state.nodes.map((node) => {
    if (node.id === nodeId) {
      const ext = node.kind === 'file' ? extractExtension(newName) : '';
      const updated: VirtualNode = {
        ...node,
        name: newName,
        path: newPath,
        ext,
        mimeType: node.kind === 'file' ? inferMimeType(newName) : node.mimeType,
        previewKind: node.kind === 'file' ? inferPreviewKind(newName) : null,
        modifiedAt: now,
      };
      updatedTarget = updated;
      return updated;
    }
    if (target.kind === 'folder' && normalizeVirtualPath(node.path).startsWith(oldPrefix)) {
      const suffix = normalizeVirtualPath(node.path).slice(oldPath.length);
      const nextChildPath = normalizeVirtualPath(`${newPath}${suffix}`);
      return {
        ...node,
        path: nextChildPath,
        parentPath: getParentVirtualPath(nextChildPath),
      };
    }
    return node;
  });

  return {
    ok: true,
    state: { ...state, nodes: nextNodes },
    affectedNode: updatedTarget,
  };
}

export function moveNodeInState(
  state: OpenListState,
  nodeId: string,
  destinationFolderPath: string,
): MutationResult {
  const target = state.nodes.find((n) => n.id === nodeId);
  if (!target) return { ok: false, state, error: 'Item not found.' };

  const sourceMount = state.mounts.find((m) => m.id === target.mountId);
  if (sourceMount?.readOnly) {
    return { ok: false, state, error: 'Source mount is read-only.' };
  }

  const destFolder = normalizeVirtualPath(destinationFolderPath);
  const destMount = resolveMountForPath(state.mounts, destFolder);
  if (!destMount) {
    return { ok: false, state, error: 'Destination mount not found.' };
  }
  if (destMount.readOnly) {
    return { ok: false, state, error: 'Destination mount is read-only.' };
  }

  const oldPath = normalizeVirtualPath(target.path);
  if (
    target.kind === 'folder' &&
    (destFolder === oldPath || destFolder.startsWith(`${oldPath}/`))
  ) {
    return { ok: false, state, error: 'Cannot move a folder into itself.' };
  }

  const ensured = ensureFolderHierarchy(state, destMount.id, destFolder);
  const workingState = ensured.state;
  const newPath = joinVirtualPath(ensured.folderPath, target.name);

  if (oldPath === newPath) {
    return { ok: true, state: workingState, affectedNode: target };
  }

  if (
    workingState.nodes.some((n) => n.id !== nodeId && normalizeVirtualPath(n.path) === newPath)
  ) {
    return {
      ok: false,
      state,
      error: `An item named "${target.name}" already exists in ${ensured.folderPath}.`,
    };
  }

  const now = new Date().toISOString();
  const oldPrefix = `${oldPath}/`;
  let updatedTarget: VirtualNode | undefined;

  const nextNodes = workingState.nodes.map((node) => {
    if (node.id === nodeId) {
      const updated: VirtualNode = {
        ...node,
        mountId: destMount.id,
        path: newPath,
        parentPath: ensured.folderPath,
        modifiedAt: now,
      };
      updatedTarget = updated;
      return updated;
    }
    if (target.kind === 'folder' && normalizeVirtualPath(node.path).startsWith(oldPrefix)) {
      const suffix = normalizeVirtualPath(node.path).slice(oldPath.length);
      const nextChildPath = normalizeVirtualPath(`${newPath}${suffix}`);
      return {
        ...node,
        mountId: destMount.id,
        path: nextChildPath,
        parentPath: getParentVirtualPath(nextChildPath),
      };
    }
    return node;
  });

  return {
    ok: true,
    state: { ...workingState, nodes: nextNodes },
    affectedNode: updatedTarget,
  };
}

export function deleteNodeInState(state: OpenListState, nodeId: string): MutationResult {
  const target = state.nodes.find((n) => n.id === nodeId);
  if (!target) return { ok: false, state, error: 'Item not found.' };

  const mount = state.mounts.find((m) => m.id === target.mountId);
  if (mount?.readOnly) {
    return { ok: false, state, error: 'Mount is read-only.' };
  }

  const targetPath = normalizeVirtualPath(target.path);
  const prefix = `${targetPath}/`;

  const nextNodes = state.nodes.filter((node) => {
    if (node.id === nodeId) return false;
    if (target.kind === 'folder' && normalizeVirtualPath(node.path).startsWith(prefix)) {
      return false;
    }
    return true;
  });

  return {
    ok: true,
    state: { ...state, nodes: nextNodes },
    affectedNode: target,
  };
}

export function upsertFileInState(
  state: OpenListState,
  input: {
    readonly mountId: string;
    readonly folderPath: string;
    readonly fileName: string;
    readonly content?: string;
    readonly dataUrl?: string;
    readonly sizeBytes?: number;
    readonly mimeType?: string;
    readonly tags?: readonly string[];
    readonly summary?: string;
  },
): MutationResult {
  const mount = state.mounts.find((m) => m.id === input.mountId);
  if (!mount) return { ok: false, state, error: 'Mount not found.' };
  if (mount.readOnly) return { ok: false, state, error: 'Mount is read-only.' };

  const cleanName = sanitizeSegmentName(input.fileName);
  if (!cleanName) return { ok: false, state, error: 'Invalid file name.' };

  const ensured = ensureFolderHierarchy(state, mount.id, input.folderPath);
  const workingState = ensured.state;
  const fullPath = joinVirtualPath(ensured.folderPath, cleanName);
  const now = new Date().toISOString();
  const ext = extractExtension(cleanName);
  const mimeType = input.mimeType || inferMimeType(cleanName);
  const previewKind = inferPreviewKind(cleanName, mimeType);
  const computedSize =
    typeof input.sizeBytes === 'number' && input.sizeBytes >= 0
      ? input.sizeBytes
      : input.content
        ? new TextEncoder().encode(input.content).length
        : input.dataUrl
          ? Math.round((input.dataUrl.length * 3) / 4)
          : 0;

  const existing = workingState.nodes.find(
    (n) => n.kind === 'file' && normalizeVirtualPath(n.path) === fullPath,
  );

  if (existing) {
    const mergedTags = input.tags
      ? Array.from(new Set([...existing.tags, ...input.tags]))
      : existing.tags;
    const updated: VirtualNode = {
      ...existing,
      sizeBytes: computedSize,
      modifiedAt: now,
      mimeType,
      previewKind,
      content: input.content ?? existing.content,
      dataUrl: input.dataUrl ?? existing.dataUrl,
      tags: mergedTags,
      summary: input.summary ?? existing.summary,
    };
    return {
      ok: true,
      state: {
        ...workingState,
        nodes: workingState.nodes.map((n) => (n.id === existing.id ? updated : n)),
      },
      affectedNode: updated,
    };
  }

  const created: VirtualNode = {
    id: createNodeId('file'),
    mountId: mount.id,
    path: fullPath,
    parentPath: ensured.folderPath,
    name: cleanName,
    kind: 'file',
    ext,
    mimeType,
    previewKind,
    sizeBytes: computedSize,
    modifiedAt: now,
    starred: false,
    tags: input.tags ? Array.from(new Set(input.tags)) : [],
    content: input.content,
    dataUrl: input.dataUrl,
    summary: input.summary,
  };

  return {
    ok: true,
    state: {
      ...workingState,
      nodes: [...workingState.nodes, created],
    },
    affectedNode: created,
  };
}

export function toggleStarInState(state: OpenListState, nodeId: string): OpenListState {
  return {
    ...state,
    nodes: state.nodes.map((n) => (n.id === nodeId ? { ...n, starred: !n.starred } : n)),
  };
}

export function updateNodeTagsInState(
  state: OpenListState,
  nodeId: string,
  tags: readonly string[],
): OpenListState {
  const cleaned = Array.from(
    new Set(
      tags
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
  return {
    ...state,
    nodes: state.nodes.map((n) => (n.id === nodeId ? { ...n, tags: cleaned } : n)),
  };
}

export function addMountToState(
  state: OpenListState,
  draft: {
    readonly name: string;
    readonly nameZh?: string;
    readonly mountPath: string;
    readonly driver: StorageDriver;
    readonly endpointLabel: string;
    readonly quotaGb: number;
    readonly cacheEnabled: boolean;
    readonly readOnly: boolean;
    readonly description?: string;
  },
): { readonly ok: boolean; readonly state: OpenListState; readonly error?: string } {
  const cleanName = draft.name.trim();
  if (!cleanName) {
    return { ok: false, state, error: 'Mount name is required.' };
  }
  const normalizedPath = normalizeVirtualPath(
    draft.mountPath.startsWith('/') ? draft.mountPath : `/${draft.mountPath}`,
  );
  if (normalizedPath === '/' || splitVirtualPath(normalizedPath).length !== 1) {
    return {
      ok: false,
      state,
      error: 'Mount path must be a single top-level path like "/archive-oss".',
    };
  }
  if (state.mounts.some((m) => normalizeVirtualPath(m.mountPath) === normalizedPath)) {
    return { ok: false, state, error: `Mount path "${normalizedPath}" is already mounted.` };
  }

  const accentByDriver: Record<StorageDriver, string> = {
    local: '#2563eb',
    webdav: '#0284c7',
    s3: '#7c3aed',
    docs: '#059669',
    ftp: '#d97706',
  };

  const newMount: StorageMount = {
    id: createNodeId('mnt'),
    name: cleanName,
    nameZh: draft.nameZh?.trim() || cleanName,
    mountPath: normalizedPath,
    driver: draft.driver,
    endpointLabel: draft.endpointLabel.trim() || `${draft.driver}://${normalizedPath.slice(1)}`,
    quotaBytes: Math.max(0.25, draft.quotaGb || 2) * 1024 * 1024 * 1024,
    enabled: true,
    cacheEnabled: draft.cacheEnabled,
    readOnly: draft.readOnly,
    cacheTtlSec: draft.cacheEnabled ? 300 : 0,
    accentColor: accentByDriver[draft.driver] ?? '#2563eb',
    description: draft.description?.trim() || `${draft.driver.toUpperCase()} virtual mount`,
    descriptionZh: draft.description?.trim() || `${draft.driver.toUpperCase()} 虚拟存储挂载`,
    createdAt: new Date().toISOString(),
  };

  return {
    ok: true,
    state: {
      ...state,
      mounts: [...state.mounts, newMount],
    },
  };
}

export function listAllFoldersByMount(
  mounts: readonly StorageMount[],
  nodes: readonly VirtualNode[],
): readonly { readonly mount: StorageMount; readonly path: string; readonly label: string }[] {
  const results: { mount: StorageMount; path: string; label: string }[] = [];
  for (const mount of mounts) {
    if (!mount.enabled) continue;
    const mp = normalizeVirtualPath(mount.mountPath);
    results.push({ mount, path: mp, label: `${mp} (${mount.name})` });
    const folders = nodes
      .filter((n) => n.mountId === mount.id && n.kind === 'folder')
      .sort((a, b) => a.path.localeCompare(b.path));
    for (const folder of folders) {
      results.push({ mount, path: folder.path, label: folder.path });
    }
  }
  return results;
}

/**
 * Simple RFC-4180-compatible CSV parser for table previews and digesting.
 */
export function parseCsvRows(csvText: string): readonly (readonly string[])[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i]!;
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((value) => value.length > 0));
}

export function buildFilePreviewExcerpt(node: VirtualNode, maxLength = 240): string {
  if (node.summary) return node.summary;
  if (node.content) {
    const compact = node.content.replace(/\s+/g, ' ').trim();
    return compact.length > maxLength ? `${compact.slice(0, maxLength - 1)}…` : compact;
  }
  if (node.previewKind === 'image') return `Image asset (${formatBytes(node.sizeBytes)})`;
  if (node.previewKind === 'audio') return `Audio memo (${formatBytes(node.sizeBytes)})`;
  return `${node.mimeType} (${formatBytes(node.sizeBytes)})`;
}

export async function readDroppedBrowserFile(file: File): Promise<{
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly content?: string;
  readonly dataUrl?: string;
}> {
  const previewKind = inferPreviewKind(file.name, file.type);
  if (previewKind === 'image' || previewKind === 'audio') {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
      reader.readAsDataURL(file);
    });
    return {
      fileName: file.name,
      mimeType: file.type || inferMimeType(file.name),
      sizeBytes: file.size,
      dataUrl,
    };
  }

  const content = await file.text();
  return {
    fileName: file.name,
    mimeType: file.type || inferMimeType(file.name),
    sizeBytes: file.size || new TextEncoder().encode(content).length,
    content,
  };
}
