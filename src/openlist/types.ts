export type StorageDriver = 'local' | 'webdav' | 's3' | 'docs' | 'ftp';

export type NodeKind = 'folder' | 'file';

export type FilePreviewKind =
  | 'markdown'
  | 'code'
  | 'json'
  | 'csv'
  | 'image'
  | 'audio'
  | 'text';

export type ViewMode = 'list' | 'grid';

export type SortField = 'name' | 'size' | 'modified';

export type SortDirection = 'asc' | 'desc';

export type AppLocale = 'en' | 'zh';

export type ThemePreference = 'auto' | 'light' | 'dark';

export type ActiveNavTab = 'files' | 'mounts';

export interface StorageMount {
  readonly id: string;
  readonly name: string;
  readonly nameZh: string;
  readonly mountPath: string; // e.g. '/local'
  readonly driver: StorageDriver;
  readonly endpointLabel: string;
  readonly quotaBytes: number;
  readonly enabled: boolean;
  readonly cacheEnabled: boolean;
  readonly readOnly: boolean;
  readonly cacheTtlSec: number;
  readonly accentColor: string;
  readonly description: string;
  readonly descriptionZh: string;
  readonly createdAt: string;
}

export interface VirtualNode {
  readonly id: string;
  readonly mountId: string;
  readonly path: string; // canonical POSIX virtual path e.g. '/local/projects/spec.md'
  readonly parentPath: string; // e.g. '/local/projects' or '/local'
  readonly name: string;
  readonly kind: NodeKind;
  readonly ext: string; // lowercase extension without dot, '' for folders
  readonly mimeType: string;
  readonly previewKind: FilePreviewKind | null;
  readonly sizeBytes: number;
  readonly modifiedAt: string; // ISO-8601
  readonly starred: boolean;
  readonly tags: readonly string[];
  readonly content?: string; // text/markdown/code/csv/json content
  readonly dataUrl?: string; // inline image or audio data URL
  readonly audioDurationSec?: number;
  readonly summary?: string;
}

export interface MountQuotaSummary {
  readonly mountId: string;
  readonly usedBytes: number;
  readonly quotaBytes: number;
  readonly usagePercent: number;
  readonly fileCount: number;
  readonly folderCount: number;
}

export interface TotalQuotaSummary {
  readonly usedBytes: number;
  readonly quotaBytes: number;
  readonly usagePercent: number;
  readonly totalFiles: number;
  readonly totalFolders: number;
  readonly activeMounts: number;
  readonly totalMounts: number;
}

export interface BreadcrumbSegment {
  readonly label: string;
  readonly path: string;
  readonly mountId: string | null;
}

export interface OpenListState {
  readonly version: number;
  readonly locale: AppLocale;
  readonly theme: ThemePreference;
  readonly viewMode: ViewMode;
  readonly sortField: SortField;
  readonly sortDirection: SortDirection;
  readonly mounts: readonly StorageMount[];
  readonly nodes: readonly VirtualNode[];
}
