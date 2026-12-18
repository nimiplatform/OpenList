import type { OpenListState, StorageMount, VirtualNode } from './types';

export const OPENLIST_STORAGE_KEY = 'openlist.nimi.workspace.v1';
const STATE_VERSION = 1;

const MB = 1024 * 1024;
const GB = 1024 * MB;

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

const TOPOLOGY_SVG = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" fill="none">
  <defs>
    <linearGradient id="tbg" x1="0" y1="0" x2="960" y2="540" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="hub" x1="360" y1="70" x2="600" y2="160" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0ea5e9"/>
      <stop offset="100%" stop-color="#2563eb"/>
    </linearGradient>
  </defs>
  <rect width="960" height="540" rx="24" fill="url(#tbg)"/>
  <g stroke="#334155" stroke-width="2" stroke-dasharray="6 6">
    <path d="M480 165 L165 310"/>
    <path d="M480 165 L375 310"/>
    <path d="M480 165 L585 310"/>
    <path d="M480 165 L795 310"/>
  </g>
  <rect x="330" y="65" width="300" height="100" rx="18" fill="url(#hub)"/>
  <text x="480" y="108" fill="#ffffff" font-family="Inter,sans-serif" font-size="22" font-weight="700" text-anchor="middle">OpenList Virtual FS</text>
  <text x="480" y="138" fill="#e0f2fe" font-family="monospace" font-size="15" text-anchor="middle">Unified POSIX Mount Tree (/)</text>

  <rect x="70" y="310" width="190" height="140" rx="16" fill="#172554" stroke="#3b82f6" stroke-width="2"/>
  <text x="165" y="355" fill="#93c5fd" font-family="monospace" font-size="14" text-anchor="middle">/local</text>
  <text x="165" y="388" fill="#ffffff" font-family="Inter,sans-serif" font-size="18" font-weight="700" text-anchor="middle">Local Vault</text>
  <text x="165" y="418" fill="#cbd5e1" font-family="Inter,sans-serif" font-size="13" text-anchor="middle">2 GB • R/W • Cached</text>

  <rect x="280" y="310" width="190" height="140" rx="16" fill="#082f49" stroke="#38bdf8" stroke-width="2"/>
  <text x="375" y="355" fill="#7dd3fc" font-family="monospace" font-size="14" text-anchor="middle">/webdav</text>
  <text x="375" y="388" fill="#ffffff" font-family="Inter,sans-serif" font-size="18" font-weight="700" text-anchor="middle">WebDAV Archive</text>
  <text x="375" y="418" fill="#cbd5e1" font-family="Inter,sans-serif" font-size="13" text-anchor="middle">5 GB • R/W • Cached</text>

  <rect x="490" y="310" width="190" height="140" rx="16" fill="#2e1065" stroke="#a78bfa" stroke-width="2"/>
  <text x="585" y="355" fill="#c4b5fd" font-family="monospace" font-size="14" text-anchor="middle">/s3-media</text>
  <text x="585" y="388" fill="#ffffff" font-family="Inter,sans-serif" font-size="18" font-weight="700" text-anchor="middle">S3 Media Bucket</text>
  <text x="585" y="418" fill="#cbd5e1" font-family="Inter,sans-serif" font-size="13" text-anchor="middle">10 GB • R/W • Media</text>

  <rect x="700" y="310" width="190" height="140" rx="16" fill="#064e3b" stroke="#34d399" stroke-width="2"/>
  <text x="795" y="355" fill="#6ee7b7" font-family="monospace" font-size="14" text-anchor="middle">/study-docs</text>
  <text x="795" y="388" fill="#ffffff" font-family="Inter,sans-serif" font-size="18" font-weight="700" text-anchor="middle">Study &amp; Docs</text>
  <text x="795" y="418" fill="#cbd5e1" font-family="Inter,sans-serif" font-size="13" text-anchor="middle">1 GB • Read-Only</text>
</svg>
`);

const AURORA_SVG = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" fill="none">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="540" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#020617"/>
      <stop offset="55%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="ribbon" x1="120" y1="90" x2="860" y2="270" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.85"/>
      <stop offset="50%" stop-color="#34d399" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#818cf8" stop-opacity="0.8"/>
    </linearGradient>
  </defs>
  <rect width="960" height="540" fill="url(#sky)"/>
  <path d="M-40 230 C180 60 340 280 540 130 C710 10 830 210 1000 110 L1000 220 C830 310 680 120 520 240 C320 380 160 180 -40 310 Z" fill="url(#ribbon)" opacity="0.65"/>
  <circle cx="140" cy="80" r="2.2" fill="#e2e8f0"/>
  <circle cx="310" cy="54" r="1.8" fill="#bae6fd"/>
  <circle cx="620" cy="64" r="2.5" fill="#e0f2fe"/>
  <circle cx="810" cy="96" r="2" fill="#f8fafc"/>
  <path d="M0 440 L170 280 L330 390 L520 225 L710 370 L840 265 L960 355 L960 540 L0 540 Z" fill="#0f172a"/>
  <path d="M0 470 L210 340 L410 430 L640 300 L820 415 L960 360 L960 540 L0 540 Z" fill="#020617"/>
  <text x="36" y="505" fill="#94a3b8" font-family="monospace" font-size="14">AURORA ALPINE 4K • /s3-media/wallpapers/aurora-alpine-4k.svg</text>
</svg>
`);

const SHANGHAI_SVG = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" fill="none">
  <defs>
    <linearGradient id="night" x1="0" y1="0" x2="0" y2="540" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0b1120"/>
      <stop offset="65%" stop-color="#172554"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <linearGradient id="water" x1="0" y1="380" x2="0" y2="540" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1e3a8a" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="#020617"/>
    </linearGradient>
  </defs>
  <rect width="960" height="540" fill="url(#night)"/>
  <circle cx="770" cy="110" r="38" fill="#fef08a" opacity="0.9"/>
  <rect x="90" y="250" width="54" height="140" fill="#1e293b"/>
  <rect x="165" y="210" width="66" height="180" fill="#0f172a"/>
  <rect x="260" y="160" width="58" height="230" fill="#1e293b"/>
  <rect x="355" y="120" width="62" height="270" fill="#0f172a"/>
  <path d="M470 70 L478 390 L462 390 Z" fill="#38bdf8"/>
  <circle cx="470" cy="165" r="22" fill="#f43f5e"/>
  <circle cx="470" cy="260" r="30" fill="#fb7185"/>
  <rect x="545" y="140" width="64" height="250" fill="#1e293b"/>
  <rect x="635" y="195" width="76" height="195" fill="#0f172a"/>
  <rect x="740" y="235" width="84" height="155" fill="#1e293b"/>
  <rect x="0" y="390" width="960" height="150" fill="url(#water)"/>
  <line x1="420" y1="425" x2="520" y2="425" stroke="#fb7185" stroke-width="3" opacity="0.6"/>
  <line x1="395" y1="450" x2="545" y2="450" stroke="#38bdf8" stroke-width="2" opacity="0.5"/>
  <text x="36" y="505" fill="#cbd5e1" font-family="monospace" font-size="14">SHANGHAI SKYLINE NIGHT • /s3-media/wallpapers/shanghai-skyline-night.svg</text>
</svg>
`);

export const SEED_MOUNTS: readonly StorageMount[] = [
  {
    id: 'mnt-local',
    name: 'Local Vault',
    nameZh: '本地保险库',
    mountPath: '/local',
    driver: 'local',
    endpointLabel: 'local://workspace-vault',
    quotaBytes: 2 * GB,
    enabled: true,
    cacheEnabled: true,
    readOnly: false,
    cacheTtlSec: 300,
    accentColor: '#2563eb',
    description: 'Primary local-first workspace for project notes, invoices, and quick drops.',
    descriptionZh: '本地优先的主工作区，用于保存项目文档、账单与快速拖入的文件。',
    createdAt: '2026-01-12T08:00:00.000Z',
  },
  {
    id: 'mnt-webdav',
    name: 'WebDAV Archive',
    nameZh: 'WebDAV 归档盘',
    mountPath: '/webdav',
    driver: 'webdav',
    endpointLabel: 'webdavs://nas.internal/openlist',
    quotaBytes: 5 * GB,
    enabled: true,
    cacheEnabled: true,
    readOnly: false,
    cacheTtlSec: 600,
    accentColor: '#0284c7',
    description: 'Synchronized NAS configuration backups, scripts, and audit CSV exports.',
    descriptionZh: '同步的 NAS 配置备份、自动化脚本与存储审计 CSV 导出记录。',
    createdAt: '2026-01-18T10:30:00.000Z',
  },
  {
    id: 'mnt-s3',
    name: 'S3 Media Bucket',
    nameZh: 'S3 媒体对象存储',
    mountPath: '/s3-media',
    driver: 's3',
    endpointLabel: 's3://ap-east-openlist-media',
    quotaBytes: 10 * GB,
    enabled: true,
    cacheEnabled: true,
    readOnly: false,
    cacheTtlSec: 900,
    accentColor: '#7c3aed',
    description: 'Object storage bucket for architecture diagrams, 4K artwork, and manifests.',
    descriptionZh: '对象存储桶，存放架构拓扑图、高清壁纸与媒体清单元数据。',
    createdAt: '2026-02-04T14:20:00.000Z',
  },
  {
    id: 'mnt-study',
    name: 'Study & Docs Mount',
    nameZh: '学习与文档只读库',
    mountPath: '/study-docs',
    driver: 'docs',
    endpointLabel: 'docs://knowledge-base/main',
    quotaBytes: 1 * GB,
    enabled: true,
    cacheEnabled: true,
    readOnly: true,
    cacheTtlSec: 1800,
    accentColor: '#059669',
    description: 'Curated bilingual technical references, Python snippets, and reading logs.',
    descriptionZh: '精选的中英文技术文档、路径算法示例与论文阅读清单（默认只读保护）。',
    createdAt: '2026-02-19T09:15:00.000Z',
  },
];

export const SEED_NODES: readonly VirtualNode[] = [
  // --- Folders ---
  {
    id: 'fld-local-projects',
    mountId: 'mnt-local',
    path: '/local/projects',
    parentPath: '/local',
    name: 'projects',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-12T09:30:00.000Z',
    starred: false,
    tags: [],
  },
  {
    id: 'fld-local-finance',
    mountId: 'mnt-local',
    path: '/local/finance',
    parentPath: '/local',
    name: 'finance',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-10T11:00:00.000Z',
    starred: false,
    tags: [],
  },
  {
    id: 'fld-local-notes',
    mountId: 'mnt-local',
    path: '/local/notes',
    parentPath: '/local',
    name: 'notes',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-14T16:40:00.000Z',
    starred: false,
    tags: [],
  },
  {
    id: 'fld-webdav-configs',
    mountId: 'mnt-webdav',
    path: '/webdav/configs',
    parentPath: '/webdav',
    name: 'configs',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-11T08:15:00.000Z',
    starred: false,
    tags: [],
  },
  {
    id: 'fld-webdav-exports',
    mountId: 'mnt-webdav',
    path: '/webdav/exports',
    parentPath: '/webdav',
    name: 'exports',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-09T18:20:00.000Z',
    starred: false,
    tags: [],
  },
  {
    id: 'fld-s3-diagrams',
    mountId: 'mnt-s3',
    path: '/s3-media/diagrams',
    parentPath: '/s3-media',
    name: 'diagrams',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-08T13:10:00.000Z',
    starred: false,
    tags: [],
  },
  {
    id: 'fld-s3-wallpapers',
    mountId: 'mnt-s3',
    path: '/s3-media/wallpapers',
    parentPath: '/s3-media',
    name: 'wallpapers',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-06T20:00:00.000Z',
    starred: false,
    tags: [],
  },
  {
    id: 'fld-study-guides',
    mountId: 'mnt-study',
    path: '/study-docs/guides',
    parentPath: '/study-docs',
    name: 'guides',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-05T07:50:00.000Z',
    starred: false,
    tags: [],
  },
  {
    id: 'fld-study-chinese',
    mountId: 'mnt-study',
    path: '/study-docs/chinese',
    parentPath: '/study-docs',
    name: 'chinese',
    kind: 'folder',
    ext: '',
    mimeType: 'inode/directory',
    previewKind: null,
    sizeBytes: 0,
    modifiedAt: '2026-04-07T15:00:00.000Z',
    starred: false,
    tags: [],
  },

  // --- 18 Realistic Seeded Files across 4 Mounts ---
  // Mount 1: Local Vault (6 files)
  {
    id: 'file-01',
    mountId: 'mnt-local',
    path: '/local/q2-roadmap-notes.md',
    parentPath: '/local',
    name: 'q2-roadmap-notes.md',
    kind: 'file',
    ext: 'md',
    mimeType: 'text/markdown',
    previewKind: 'markdown',
    sizeBytes: 18 * MB,
    modifiedAt: '2026-04-16T10:25:00.000Z',
    starred: true,
    tags: ['project', 'roadmap', 'loose'],
    summary: 'Q2 milestone planning notes for unified storage indexing and client preview.',
    content: `# Q2 2026 Multi-Storage Roadmap Notes

> Status: Draft sitting in \`/local\` root — move into \`/local/projects\` once finalized.

## Key Deliverables
- **Unified Breadcrumb Indexer**: Sub-millisecond POSIX virtual path resolution across mounted drives.
- **Thumbnail Grid Cache**: Instant preview thumbnails for S3 media buckets and local SVG diagrams.
- **Bilingual Chinese / English UI**: Full parity for OpenList community terminology (\`中文 / EN\`).
- **On-Demand AI Organizer**: Grounded JSON folder-move and tagging plan review before applying.

## Sprint Targets
| Milestone | Owner | Target Date | Status |
| --- | --- | --- | --- |
| Quota Rollup Engine | Storage Core | Apr 22 | Complete |
| Inline CSV & JSON Preview | Explorer UI | Apr 28 | In Review |
| Cross-App Files Provider | Integrations | May 04 | Active |

\`\`\`ts
// Quick virtual path check
const normalized = normalizeVirtualPath('/local//projects/../finance/q1.csv');
// => '/local/finance/q1.csv'
\`\`\`
`,
  },
  {
    id: 'file-02',
    mountId: 'mnt-local',
    path: '/local/cloud-invoice-2026-04.csv',
    parentPath: '/local',
    name: 'cloud-invoice-2026-04.csv',
    kind: 'file',
    ext: 'csv',
    mimeType: 'text/csv',
    previewKind: 'csv',
    sizeBytes: 24 * MB,
    modifiedAt: '2026-04-15T14:10:00.000Z',
    starred: false,
    tags: ['invoice', 'finance', 'loose'],
    summary: 'April 2026 cloud storage, WebDAV egress, and object backup invoice lines.',
    content: `InvoiceID,Date,Vendor,Category,Region,AmountUSD,Status
INV-2026-401,2026-04-02,CloudObject S3,Media Bucket Storage,ap-east-1,48.60,Paid
INV-2026-402,2026-04-05,FastEdge CDN,Thumbnail Egress,global,19.25,Paid
INV-2026-403,2026-04-09,Hetzner StorageBox,WebDAV Archive 5TB,eu-central,14.90,Paid
INV-2026-404,2026-04-14,Offsite Cold Vault,Quarterly Snapshot,us-west-2,32.00,Pending`,
  },
  {
    id: 'file-03',
    mountId: 'mnt-local',
    path: '/local/vendor-invoice-q1.csv',
    parentPath: '/local',
    name: 'vendor-invoice-q1.csv',
    kind: 'file',
    ext: 'csv',
    mimeType: 'text/csv',
    previewKind: 'csv',
    sizeBytes: 16 * MB,
    modifiedAt: '2026-03-30T17:45:00.000Z',
    starred: false,
    tags: ['invoice', 'finance', 'loose'],
    summary: 'Q1 SaaS, domain renewal, and backup infrastructure invoices.',
    content: `InvoiceID,Quarter,Vendor,Service,AmountUSD,ApprovedBy
INV-2026-108,2026-Q1,Cloudflare,DNS & Workers Proxy,20.00,Lin Wei
INV-2026-119,2026-Q1,Backblaze B2,Archival Replication,27.40,Lin Wei
INV-2026-124,2026-Q1,Tailscale,Team Mesh Relay,18.00,Maya Chen
INV-2026-131,2026-Q1,GitHub,Runner Minutes Overages,12.50,Maya Chen`,
  },
  {
    id: 'file-04',
    mountId: 'mnt-local',
    path: '/local/sprint-retro-loose.txt',
    parentPath: '/local',
    name: 'sprint-retro-loose.txt',
    kind: 'file',
    ext: 'txt',
    mimeType: 'text/plain',
    previewKind: 'text',
    sizeBytes: 12 * MB,
    modifiedAt: '2026-04-14T19:05:00.000Z',
    starred: false,
    tags: ['project', 'notes', 'loose'],
    summary: 'Unfiled engineering retrospective notes covering drag-and-drop and caching.',
    content: `Sprint 14 Retrospective (Loose Scratch Notes)
============================================
Date: 2026-04-14
Attendees: Lin Wei, Maya Chen, Kenji Sato

What went well:
- Drag-and-drop local file import handles Markdown, JSON, CSV, and SVG seamlessly.
- Zero login wall makes first-run exploration instantaneous.
- Mount quota progress bars immediately show storage pressure per driver.

Action items:
1. Move loose project notes from /local root into /local/projects.
2. Move April and Q1 CSV invoices into /local/finance.
3. Add a bilingual index README summarizing active mounts and recent changes.`,
  },
  {
    id: 'file-05',
    mountId: 'mnt-local',
    path: '/local/projects/openlist-sync-spec.md',
    parentPath: '/local/projects',
    name: 'openlist-sync-spec.md',
    kind: 'file',
    ext: 'md',
    mimeType: 'text/markdown',
    previewKind: 'markdown',
    sizeBytes: 142 * MB,
    modifiedAt: '2026-04-12T09:30:00.000Z',
    starred: true,
    tags: ['architecture', 'project', 'openlist'],
    summary: 'Architecture specification for multi-mount virtual path indexing and metadata TTL.',
    content: `# OpenList Multi-Mount Sync & Caching Spec

## Overview
OpenList exposes heterogeneous storage providers under one deterministic POSIX namespace.

### Mount Resolution Rules
1. Normalize path separators and collapse redundant \`/\` and \`..\` segments.
2. Match the longest registered \`mountPath\` prefix (e.g. \`/local\`, \`/webdav\`, \`/s3-media\`).
3. Enforce \`readOnly\` flag before any create, rename, move, or delete mutation.

### Caching Policy
- Each mount defines \`cacheEnabled\` and \`cacheTtlSec\`.
- Read-only documentation mounts default to a 1800s TTL for instant directory traversal.
- Quota usage is computed dynamically from file sizes inside each active mount.
`,
  },
  {
    id: 'file-06',
    mountId: 'mnt-local',
    path: '/local/notes/meeting-voice-memo.wav',
    parentPath: '/local/notes',
    name: 'meeting-voice-memo.wav',
    kind: 'file',
    ext: 'wav',
    mimeType: 'audio/wav',
    previewKind: 'audio',
    sizeBytes: 274 * MB,
    modifiedAt: '2026-04-13T11:20:00.000Z',
    starred: false,
    tags: ['audio', 'meeting', 'notes'],
    audioDurationSec: 184,
    summary: '3-minute architecture sync audio memo with transcript highlights.',
    content: `Voice Memo Transcript — Multi-Storage UX Sync (03:04)
------------------------------------------------------
00:08 — Confirmed unified explorer defaults to showing all mounted files with instant list/grid switching.
01:12 — Keep Storage Mounts Manager dedicated to quota bars, caching flags, and read-only safety toggles.
02:25 — AI Drive Organizer must remain strictly on-demand inside its side drawer with clear apply preview.`,
  },

  // Mount 2: WebDAV Archive (4 files)
  {
    id: 'file-07',
    mountId: 'mnt-webdav',
    path: '/webdav/configs/mounts-backup.json',
    parentPath: '/webdav/configs',
    name: 'mounts-backup.json',
    kind: 'file',
    ext: 'json',
    mimeType: 'application/json',
    previewKind: 'json',
    sizeBytes: 310 * MB,
    modifiedAt: '2026-04-11T08:15:00.000Z',
    starred: true,
    tags: ['config', 'webdav', 'backup'],
    summary: 'Serialized OpenList storage mount topology snapshot.',
    content: JSON.stringify(
      {
        schema: 'openlist.mounts.v4',
        exportedAt: '2026-04-11T08:15:00Z',
        mounts: [
          { path: '/local', driver: 'local', cacheTtlSec: 300, readOnly: false },
          { path: '/webdav', driver: 'webdav', cacheTtlSec: 600, readOnly: false },
          { path: '/s3-media', driver: 's3', cacheTtlSec: 900, readOnly: false },
          { path: '/study-docs', driver: 'docs', cacheTtlSec: 1800, readOnly: true },
        ],
        retentionPolicy: { snapshotsToKeep: 12, verifyChecksums: true },
      },
      null,
      2,
    ),
  },
  {
    id: 'file-08',
    mountId: 'mnt-webdav',
    path: '/webdav/configs/sync-worker.ts',
    parentPath: '/webdav/configs',
    name: 'sync-worker.ts',
    kind: 'file',
    ext: 'ts',
    mimeType: 'text/typescript',
    previewKind: 'code',
    sizeBytes: 215 * MB,
    modifiedAt: '2026-04-10T16:40:00.000Z',
    starred: false,
    tags: ['code', 'typescript', 'webdav'],
    summary: 'TypeScript helper for batched WebDAV directory cache invalidation.',
    content: `export interface MountCacheEntry {
  readonly path: string;
  readonly etag: string;
  readonly expiresAt: number;
}

export function isCacheFresh(entry: MountCacheEntry, nowMs = Date.now()): boolean {
  return entry.expiresAt > nowMs;
}

export function invalidatePrefix(
  cache: Map<string, MountCacheEntry>,
  prefixPath: string,
): number {
  const normalized = prefixPath.endsWith('/') ? prefixPath : \`\${prefixPath}/\`;
  let removed = 0;
  for (const key of cache.keys()) {
    if (key === prefixPath || key.startsWith(normalized)) {
      cache.delete(key);
      removed += 1;
    }
  }
  return removed;
}`,
  },
  {
    id: 'file-09',
    mountId: 'mnt-webdav',
    path: '/webdav/exports/storage-audit-2026.csv',
    parentPath: '/webdav/exports',
    name: 'storage-audit-2026.csv',
    kind: 'file',
    ext: 'csv',
    mimeType: 'text/csv',
    previewKind: 'csv',
    sizeBytes: 685 * MB,
    modifiedAt: '2026-04-09T18:20:00.000Z',
    starred: false,
    tags: ['audit', 'analytics', 'storage'],
    summary: 'Quarterly mount hit-rate, latency, and quota utilization audit.',
    content: `MountPath,Driver,FilesCount,UsedGB,QuotaGB,CacheHitPct,AvgLatencyMs
/local,Local,6,0.47,2.0,99.4,2.1
/webdav,WebDAV,4,1.38,5.0,94.2,28.5
/s3-media,S3,4,4.55,10.0,96.8,41.0
/study-docs,Docs,4,0.21,1.0,99.9,1.4`,
  },
  {
    id: 'file-10',
    mountId: 'mnt-webdav',
    path: '/webdav/release-checklist-draft.md',
    parentPath: '/webdav',
    name: 'release-checklist-draft.md',
    kind: 'file',
    ext: 'md',
    mimeType: 'text/markdown',
    previewKind: 'markdown',
    sizeBytes: 210 * MB,
    modifiedAt: '2026-04-15T09:50:00.000Z',
    starred: false,
    tags: ['release', 'project', 'loose'],
    summary: 'Pre-release verification checklist for OpenList multi-mount packaging.',
    content: `# OpenList v4.1 Release Checklist

- [x] Verify AGPL-3.0 \`LICENSE\` and upstream attribution are preserved.
- [x] Confirm all 4 default mounts calculate live storage quotas accurately.
- [x] Verify bilingual \`中文 / EN\` labels render without clipping.
- [ ] Archive finalized checklist under \`/webdav/configs\` or \`/local/projects\`.
`,
  },

  // Mount 3: S3 Media Bucket (4 files)
  {
    id: 'file-11',
    mountId: 'mnt-s3',
    path: '/s3-media/diagrams/multi-mount-topology.svg',
    parentPath: '/s3-media/diagrams',
    name: 'multi-mount-topology.svg',
    kind: 'file',
    ext: 'svg',
    mimeType: 'image/svg+xml',
    previewKind: 'image',
    sizeBytes: 1240 * MB,
    modifiedAt: '2026-04-08T13:10:00.000Z',
    starred: true,
    tags: ['diagram', 'architecture', 's3'],
    summary: 'High-resolution architecture diagram of OpenList virtual mounts.',
    dataUrl: TOPOLOGY_SVG,
  },
  {
    id: 'file-12',
    mountId: 'mnt-s3',
    path: '/s3-media/wallpapers/aurora-alpine-4k.svg',
    parentPath: '/s3-media/wallpapers',
    name: 'aurora-alpine-4k.svg',
    kind: 'file',
    ext: 'svg',
    mimeType: 'image/svg+xml',
    previewKind: 'image',
    sizeBytes: 1680 * MB,
    modifiedAt: '2026-04-06T20:00:00.000Z',
    starred: true,
    tags: ['wallpaper', 'media', 'design'],
    summary: 'Alpine aurora vector artwork stored in S3 Media Bucket.',
    dataUrl: AURORA_SVG,
  },
  {
    id: 'file-13',
    mountId: 'mnt-s3',
    path: '/s3-media/wallpapers/shanghai-skyline-night.svg',
    parentPath: '/s3-media/wallpapers',
    name: 'shanghai-skyline-night.svg',
    kind: 'file',
    ext: 'svg',
    mimeType: 'image/svg+xml',
    previewKind: 'image',
    sizeBytes: 1490 * MB,
    modifiedAt: '2026-04-04T22:15:00.000Z',
    starred: false,
    tags: ['wallpaper', 'media', 'photography'],
    summary: 'Night skyline artwork in S3 Media Bucket.',
    dataUrl: SHANGHAI_SVG,
  },
  {
    id: 'file-14',
    mountId: 'mnt-s3',
    path: '/s3-media/media-manifest.json',
    parentPath: '/s3-media',
    name: 'media-manifest.json',
    kind: 'file',
    ext: 'json',
    mimeType: 'application/json',
    previewKind: 'json',
    sizeBytes: 250 * MB,
    modifiedAt: '2026-04-08T13:30:00.000Z',
    starred: false,
    tags: ['manifest', 'media', 's3'],
    summary: 'Bucket asset index describing diagrams and 4K wallpaper resolutions.',
    content: JSON.stringify(
      {
        bucket: 'ap-east-openlist-media',
        publicRead: false,
        assets: [
          {
            path: '/s3-media/diagrams/multi-mount-topology.svg',
            category: 'diagram',
            dimensions: '960x540',
          },
          {
            path: '/s3-media/wallpapers/aurora-alpine-4k.svg',
            category: 'wallpaper',
            dimensions: '960x540',
          },
          {
            path: '/s3-media/wallpapers/shanghai-skyline-night.svg',
            category: 'wallpaper',
            dimensions: '960x540',
          },
        ],
      },
      null,
      2,
    ),
  },

  // Mount 4: Study & Docs Mount (4 files)
  {
    id: 'file-15',
    mountId: 'mnt-study',
    path: '/study-docs/guides/openlist-quickstart.md',
    parentPath: '/study-docs/guides',
    name: 'openlist-quickstart.md',
    kind: 'file',
    ext: 'md',
    mimeType: 'text/markdown',
    previewKind: 'markdown',
    sizeBytes: 64 * MB,
    modifiedAt: '2026-04-05T07:50:00.000Z',
    starred: true,
    tags: ['guide', 'docs', 'openlist'],
    summary: 'Quickstart handbook for browsing mounts, previewing files, and running AI digests.',
    content: `# OpenList Quickstart Guide

Welcome to **OpenList**, a unified multi-storage virtual file explorer built for fast local-first organization.

## Highlights
1. **Multi-Mount Sidebar**: Jump instantly between **Local Vault**, **WebDAV Archive**, **S3 Media Bucket**, and **Study & Docs Mount** while monitoring live quota bars.
2. **List Table & Thumbnail Grid**: Switch layouts anytime and sort by **Name**, **Size**, or **Modified**.
3. **Drag-and-Drop Import**: Drop Markdown, JSON, CSV, source code, images, or audio directly onto any writable mount.
4. **Rich Inline Preview**: Click any item to read formatted Markdown, browse CSV tables, zoom into images, or copy virtual paths.
5. **Bilingual Interface**: Toggle \`中文 / EN\` in the header bar at any time.
`,
  },
  {
    id: 'file-16',
    mountId: 'mnt-study',
    path: '/study-docs/chinese/多存储挂载指南.md',
    parentPath: '/study-docs/chinese',
    name: '多存储挂载指南.md',
    kind: 'file',
    ext: 'md',
    mimeType: 'text/markdown',
    previewKind: 'markdown',
    sizeBytes: 58 * MB,
    modifiedAt: '2026-04-07T15:00:00.000Z',
    starred: true,
    tags: ['docs', 'guide', '中文'],
    summary: 'OpenList 中文多存储挂载、元数据缓存与只读保护最佳实践指南。',
    content: `# OpenList 多存储挂载最佳实践指南

OpenList 致力于将多种异构存储统一映射为简洁、透明的虚拟目录树。

## 推荐挂载策略
- **本地保险库 (\`/local\`)**：存放高频编辑的 Markdown 笔记、账单 CSV 与本地拖入文档。
- **WebDAV 归档盘 (\`/webdav\`)**：适合同步配置文件、脚本与审计数据，建议开启元数据缓存。
- **S3 媒体对象存储 (\`/s3-media\`)**：集中管理架构图与高清壁纸，配合缩略图网格快速预览。
- **学习与文档库 (\`/study-docs\`)**：建议默认启用 **只读保护**，防止误删参考资料。

> 提示：随时点击顶部 **AI 整理助手**，即可使用自然语言检索文件并一键整理杂乱目录。
`,
  },
  {
    id: 'file-17',
    mountId: 'mnt-study',
    path: '/study-docs/guides/path-normalization.py',
    parentPath: '/study-docs/guides',
    name: 'path-normalization.py',
    kind: 'file',
    ext: 'py',
    mimeType: 'text/x-python',
    previewKind: 'code',
    sizeBytes: 42 * MB,
    modifiedAt: '2026-04-03T12:00:00.000Z',
    starred: false,
    tags: ['code', 'python', 'study'],
    summary: 'Reference Python algorithm for POSIX virtual path normalization.',
    content: `"""Canonical POSIX virtual path normalizer for multi-mount trees."""

from typing import List


def normalize_virtual_path(raw_path: str) -> str:
    cleaned = raw_path.replace("\\\\", "/").strip()
    if not cleaned or cleaned == "/":
        return "/"
    stack: List[str] = []
    for part in cleaned.split("/"):
        if not part or part == ".":
            continue
        if part == "..":
            if stack:
                stack.pop()
        else:
            stack.append(part)
    return "/" + "/".join(stack)


if __name__ == "__main__":
    assert normalize_virtual_path("/local//projects/../notes/memo.md") == "/local/notes/memo.md"
    print("All path assertions passed.")
`,
  },
  {
    id: 'file-18',
    mountId: 'mnt-study',
    path: '/study-docs/guides/study-reading-log.csv',
    parentPath: '/study-docs/guides',
    name: 'study-reading-log.csv',
    kind: 'file',
    ext: 'csv',
    mimeType: 'text/csv',
    previewKind: 'csv',
    sizeBytes: 51 * MB,
    modifiedAt: '2026-04-02T10:05:00.000Z',
    starred: false,
    tags: ['study', 'reading', 'notes'],
    summary: 'Distributed filesystems and storage architecture reading tracker.',
    content: `Title,Topic,Author,Progress,Rating
Designing Data-Intensive Applications,Storage Engines,Martin Kleppmann,Completed,5
The Google File System,Distributed FS,Ghemawat et al.,Completed,5
Ceph Scalable Reliable Storage,Object Storage,Sage Weil,In Progress,4
WebDAV RFC 4918 Spec Notes,Protocols,IETF,Completed,4`,
  },
];

export function createSeedState(): OpenListState {
  return {
    version: STATE_VERSION,
    locale: 'en',
    theme: 'auto',
    viewMode: 'list',
    sortField: 'name',
    sortDirection: 'asc',
    mounts: SEED_MOUNTS.map((m) => ({ ...m })),
    nodes: SEED_NODES.map((n) => ({ ...n, tags: [...n.tags] })),
  };
}

export function loadOpenListState(storage?: Storage): OpenListState {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return createSeedState();
  try {
    const raw = store.getItem(OPENLIST_STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw) as Partial<OpenListState>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.mounts) ||
      !Array.isArray(parsed.nodes) ||
      parsed.mounts.length === 0
    ) {
      return createSeedState();
    }
    return {
      version: STATE_VERSION,
      locale: parsed.locale === 'zh' ? 'zh' : 'en',
      theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : 'auto',
      viewMode: parsed.viewMode === 'grid' ? 'grid' : 'list',
      sortField:
        parsed.sortField === 'size' || parsed.sortField === 'modified'
          ? parsed.sortField
          : 'name',
      sortDirection: parsed.sortDirection === 'desc' ? 'desc' : 'asc',
      mounts: parsed.mounts,
      nodes: parsed.nodes,
    };
  } catch {
    return createSeedState();
  }
}

export function saveOpenListState(state: OpenListState, storage?: Storage): boolean {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return false;
  try {
    store.setItem(OPENLIST_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
