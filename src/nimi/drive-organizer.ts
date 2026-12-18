import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk/app';
import {
  buildFilePreviewExcerpt,
  moveNodeInState,
  normalizeVirtualPath,
  resolveMountForPath,
  updateNodeTagsInState,
  upsertFileInState,
} from '@/openlist/fs-engine';
import type { OpenListState, StorageMount, VirtualNode } from '@/openlist/types';

export const SAMPLE_ORGANIZER_PROMPT =
  'Organize all loose project notes and invoices into clean folders, tag them by topic, and create a workspace index summary.';

export interface PlannedFileMove {
  readonly fileId: string;
  readonly targetMountId: string;
  readonly targetFolderPath: string;
  readonly reason: string;
}

export interface PlannedTagUpdate {
  readonly fileId: string;
  readonly addTags: readonly string[];
}

export interface PlannedSummaryDocument {
  readonly mountId: string;
  readonly folderPath: string;
  readonly fileName: string;
  readonly content: string;
}

export interface OrganizationPlan {
  readonly summary: string;
  readonly matchedFileIds: readonly string[];
  readonly moves: readonly PlannedFileMove[];
  readonly tagUpdates: readonly PlannedTagUpdate[];
  readonly summaryDocument: PlannedSummaryDocument | null;
  readonly skippedUnknownIds: readonly string[];
}

export interface ParsedOrganizationPlanResult {
  readonly valid: boolean;
  readonly plan: OrganizationPlan | null;
  readonly errorSummary: string | null;
}

export function extractJsonBlock(rawText: string): string | null {
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]?.trim()) {
    return fenced[1].trim();
  }
  const firstBrace = rawText.indexOf('{');
  const firstBracket = rawText.indexOf('[');
  const start =
    firstBracket >= 0 && (firstBrace < 0 || firstBracket < firstBrace)
      ? firstBracket
      : firstBrace;
  if (start < 0) return null;
  const closeChar = rawText[start] === '[' ? ']' : '}';
  const end = rawText.lastIndexOf(closeChar);
  if (end <= start) return null;
  return rawText.slice(start, end + 1).trim();
}

export function buildDriveOrganizerMessages(
  userPrompt: string,
  state: OpenListState,
): readonly NimiLocalAppTextMessage[] {
  const mountSummary = state.mounts.map((m) => ({
    id: m.id,
    name: m.name,
    mountPath: m.mountPath,
    driver: m.driver,
    enabled: m.enabled,
    readOnly: m.readOnly,
  }));

  const existingFolders = state.nodes
    .filter((n) => n.kind === 'folder')
    .map((f) => ({ id: f.id, mountId: f.mountId, path: f.path }));

  const files = state.nodes
    .filter((n) => n.kind === 'file')
    .map((f) => ({
      id: f.id,
      mountId: f.mountId,
      path: f.path,
      name: f.name,
      ext: f.ext,
      starred: f.starred,
      tags: f.tags,
      excerpt: buildFilePreviewExcerpt(f, 160),
    }));

  return [
    {
      role: 'system',
      text: [
        'You are the OpenList AI Drive Organizer & Natural-Language File Search Assistant.',
        'Ground every file reference strictly in the supplied virtual drive catalog. Never invent file IDs or mount IDs.',
        'Never propose moving files out of or into a read-only mount (`readOnly: true`).',
        '',
        'Return ONLY a strict ```json object with this exact shape:',
        '{',
        '  "summary": "2 concise sentences answering the search query or explaining the organization plan.",',
        '  "matchedFileIds": ["file-01", "file-02"],',
        '  "moves": [',
        '    { "fileId": "file-01", "targetFolderPath": "/local/projects", "reason": "Group Q2 roadmap note with project specs" }',
        '  ],',
        '  "tagUpdates": [',
        '    { "fileId": "file-02", "addTags": ["finance", "q2-2026"] }',
        '  ],',
        '  "summaryDocument": {',
        '    "folderPath": "/local/projects",',
        '    "fileName": "drive-organization-index.md",',
        '    "content": "# Workspace Index\\n\\nConcise Markdown summary..."',
        '  }',
        '}',
        '',
        'Rules:',
        '- Use exact existing `fileId` values from the files list.',
        '- Every `targetFolderPath` MUST start with a writable mount path (e.g. `/local/...`, `/webdav/...`, `/s3-media/...`).',
        '- `summaryDocument` is optional (`null` if only searching without needing an index file), and its `fileName` must end with `.md`.',
      ].join('\n'),
    },
    {
      role: 'user',
      text: [
        `User Request:\n${userPrompt.trim()}`,
        '',
        `Mounts:\n${JSON.stringify(mountSummary, null, 2)}`,
        '',
        `Existing Folders:\n${JSON.stringify(existingFolders, null, 2)}`,
        '',
        `Files Catalog:\n${JSON.stringify(files, null, 2)}`,
      ].join('\n'),
    },
  ];
}

function resolveWritableMountForPath(
  mounts: readonly StorageMount[],
  rawFolderPath: string,
  preferredMountId?: string,
): { readonly mount: StorageMount; readonly folderPath: string } | null {
  const normalized = normalizeVirtualPath(rawFolderPath);
  const byPath = resolveMountForPath(mounts, normalized);
  if (byPath && byPath.enabled && !byPath.readOnly) {
    return { mount: byPath, folderPath: normalized };
  }
  if (preferredMountId) {
    const byId = mounts.find((m) => m.id === preferredMountId && m.enabled && !m.readOnly);
    if (byId) {
      const mp = normalizeVirtualPath(byId.mountPath);
      const target =
        normalized === '/'
          ? mp
          : normalized.startsWith(`${mp}/`) || normalized === mp
            ? normalized
            : normalizeVirtualPath(`${mp}/${normalized}`);
      return { mount: byId, folderPath: target };
    }
  }
  const fallback = mounts.find((m) => m.enabled && !m.readOnly);
  if (!fallback) return null;
  return { mount: fallback, folderPath: normalizeVirtualPath(fallback.mountPath) };
}

/**
 * Parses and strictly grounds an AI-generated file organization & search plan
 * against the real mounts and files in OpenListState.
 */
export function parseOrganizationPlan(
  rawText: string,
  state: OpenListState,
): ParsedOrganizationPlanResult {
  const jsonText = extractJsonBlock(rawText);
  if (!jsonText) {
    return {
      valid: false,
      plan: null,
      errorSummary:
        'Could not locate a structured JSON organization plan in the AI response. Please retry.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      valid: false,
      plan: null,
      errorSummary: 'The AI response contained malformed JSON. Please retry.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      plan: null,
      errorSummary: 'AI response must be a JSON object with summary, moves, or matchedFileIds.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const files = state.nodes.filter((n) => n.kind === 'file');
  const byId = new Map(files.map((f) => [f.id.toLowerCase(), f]));
  const byPath = new Map(files.map((f) => [normalizeVirtualPath(f.path).toLowerCase(), f]));
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]));
  const mountById = new Map(state.mounts.map((m) => [m.id, m]));

  const resolveFile = (ref: unknown): VirtualNode | null => {
    if (typeof ref !== 'string' || !ref.trim()) return null;
    const key = ref.trim().toLowerCase();
    return byId.get(key) ?? byPath.get(normalizeVirtualPath(key)) ?? byName.get(key) ?? null;
  };

  const skippedUnknownIds: string[] = [];

  // Matched files
  const matchedFileIds: string[] = [];
  const seenMatches = new Set<string>();
  const rawMatches = Array.isArray(obj.matchedFileIds)
    ? obj.matchedFileIds
    : Array.isArray(obj.matched_file_ids)
      ? obj.matched_file_ids
      : [];
  for (const item of rawMatches) {
    const file = resolveFile(item);
    if (file) {
      if (!seenMatches.has(file.id)) {
        seenMatches.add(file.id);
        matchedFileIds.push(file.id);
      }
    } else if (typeof item === 'string' && item.trim()) {
      skippedUnknownIds.push(item.trim());
    }
  }

  // Moves (strictly guarding read-only source & destination mounts)
  const moves: PlannedFileMove[] = [];
  const seenMoveFiles = new Set<string>();
  const rawMoves = Array.isArray(obj.moves) ? obj.moves : [];
  for (const item of rawMoves) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const file = resolveFile(rec.fileId ?? rec.file_id ?? rec.path ?? rec.file);
    if (!file) {
      const ref = rec.fileId ?? rec.file_id;
      if (typeof ref === 'string' && ref.trim()) skippedUnknownIds.push(ref.trim());
      continue;
    }
    if (seenMoveFiles.has(file.id)) continue;

    const srcMount = mountById.get(file.mountId);
    if (!srcMount || srcMount.readOnly) continue;

    const rawDest =
      typeof rec.targetFolderPath === 'string'
        ? rec.targetFolderPath
        : typeof rec.target_folder_path === 'string'
          ? rec.target_folder_path
          : typeof rec.destination === 'string'
            ? rec.destination
            : '';
    if (!rawDest.trim()) continue;

    const resolvedDest = resolveWritableMountForPath(
      state.mounts,
      rawDest,
      typeof rec.targetMountId === 'string' ? rec.targetMountId : undefined,
    );
    if (!resolvedDest) continue;
    if (normalizeVirtualPath(file.parentPath) === resolvedDest.folderPath) continue;

    seenMoveFiles.add(file.id);
    moves.push({
      fileId: file.id,
      targetMountId: resolvedDest.mount.id,
      targetFolderPath: resolvedDest.folderPath,
      reason:
        typeof rec.reason === 'string' && rec.reason.trim()
          ? rec.reason.trim()
          : `Move to ${resolvedDest.folderPath}`,
    });
  }

  // Tag updates
  const tagUpdates: PlannedTagUpdate[] = [];
  const seenTagFiles = new Set<string>();
  const rawTags = Array.isArray(obj.tagUpdates)
    ? obj.tagUpdates
    : Array.isArray(obj.tag_updates)
      ? obj.tag_updates
      : [];
  for (const item of rawTags) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const file = resolveFile(rec.fileId ?? rec.file_id ?? rec.path);
    if (!file || seenTagFiles.has(file.id)) continue;
    const rawList = Array.isArray(rec.addTags)
      ? rec.addTags
      : Array.isArray(rec.add_tags)
        ? rec.add_tags
        : Array.isArray(rec.tags)
          ? rec.tags
          : [];
    const cleanedTags = Array.from(
      new Set(
        rawList
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.trim().toLowerCase().replace(/^#+/, ''))
          .filter((t) => t.length > 0 && t.length <= 32),
      ),
    );
    if (cleanedTags.length === 0) continue;
    seenTagFiles.add(file.id);
    tagUpdates.push({ fileId: file.id, addTags: cleanedTags });
  }

  // Optional summary Markdown document
  let summaryDocument: PlannedSummaryDocument | null = null;
  const rawDoc = obj.summaryDocument ?? obj.summary_document;
  if (rawDoc && typeof rawDoc === 'object' && !Array.isArray(rawDoc)) {
    const rec = rawDoc as Record<string, unknown>;
    const rawFileName =
      typeof rec.fileName === 'string'
        ? rec.fileName.trim()
        : typeof rec.file_name === 'string'
          ? rec.file_name.trim()
          : '';
    const content = typeof rec.content === 'string' ? rec.content.trim() : '';
    const rawFolder =
      typeof rec.folderPath === 'string'
        ? rec.folderPath.trim()
        : typeof rec.folder_path === 'string'
          ? rec.folder_path.trim()
          : '/local/projects';

    if (rawFileName && content) {
      const safeName = rawFileName.toLowerCase().endsWith('.md')
        ? rawFileName
        : `${rawFileName}.md`;
      const resolvedDest = resolveWritableMountForPath(
        state.mounts,
        rawFolder,
        typeof rec.mountId === 'string' ? rec.mountId : undefined,
      );
      if (resolvedDest) {
        summaryDocument = {
          mountId: resolvedDest.mount.id,
          folderPath: resolvedDest.folderPath,
          fileName: safeName,
          content,
        };
      }
    }
  }

  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim()
      : 'Generated file organization plan grounded in your mounted drives.';

  if (
    matchedFileIds.length === 0 &&
    moves.length === 0 &&
    tagUpdates.length === 0 &&
    !summaryDocument
  ) {
    return {
      valid: false,
      plan: null,
      errorSummary:
        'The AI response did not match any files or propose actionable moves, tags, or a summary document.',
    };
  }

  return {
    valid: true,
    plan: {
      summary,
      matchedFileIds,
      moves,
      tagUpdates,
      summaryDocument,
      skippedUnknownIds,
    },
    errorSummary: null,
  };
}

export interface ApplyPlanOutcome {
  readonly state: OpenListState;
  readonly movedCount: number;
  readonly taggedCount: number;
  readonly createdSummaryPath: string | null;
}

/**
 * Deterministically applies a grounded AI OrganizationPlan to OpenListState:
 * moves files (creating missing subfolders), merges canonical tags, and optionally saves the summary .md file.
 */
export function applyOrganizationPlanToState(
  state: OpenListState,
  plan: OrganizationPlan,
): ApplyPlanOutcome {
  let working = state;
  let movedCount = 0;
  let taggedCount = 0;
  let createdSummaryPath: string | null = null;

  for (const move of plan.moves) {
    const res = moveNodeInState(working, move.fileId, move.targetFolderPath);
    if (res.ok) {
      working = res.state;
      movedCount += 1;
    }
  }

  for (const tagUpdate of plan.tagUpdates) {
    const node = working.nodes.find((n) => n.id === tagUpdate.fileId);
    if (!node) continue;
    // Remove 'loose' tag automatically when organizing a moved file
    const wasMoved = plan.moves.some((m) => m.fileId === tagUpdate.fileId);
    const baseTags = wasMoved ? node.tags.filter((t) => t !== 'loose') : node.tags;
    const merged = Array.from(new Set([...baseTags, ...tagUpdate.addTags]));
    working = updateNodeTagsInState(working, tagUpdate.fileId, merged);
    taggedCount += 1;
  }

  if (plan.summaryDocument) {
    const res = upsertFileInState(working, {
      mountId: plan.summaryDocument.mountId,
      folderPath: plan.summaryDocument.folderPath,
      fileName: plan.summaryDocument.fileName,
      content: plan.summaryDocument.content,
      tags: ['index', 'ai-summary'],
      summary: 'AI-generated workspace organization index.',
    });
    if (res.ok && res.affectedNode) {
      working = res.state;
      createdSummaryPath = res.affectedNode.path;
    }
  }

  return {
    state: working,
    movedCount,
    taggedCount,
    createdSummaryPath,
  };
}

export function buildFolderDigestMessages(
  selectedFiles: readonly VirtualNode[],
  focusPrompt = '',
): readonly NimiLocalAppTextMessage[] {
  const payload = selectedFiles.slice(0, 8).map((file) => ({
    path: file.path,
    name: file.name,
    ext: file.ext,
    tags: file.tags,
    modifiedAt: file.modifiedAt,
    content: (file.content ?? file.summary ?? '').slice(0, 2600),
  }));

  const goal = focusPrompt.trim()
    ? `Digest focus: ${focusPrompt.trim()}`
    : 'Produce a crisp executive brief summarizing key themes, numbers, milestones, and action items across these files.';

  return [
    {
      role: 'system',
      text: [
        'You are the OpenList Document Digest Assistant.',
        'Synthesize ONLY facts present in the supplied files. Cite exact virtual paths (e.g. `/local/q2-roadmap-notes.md`).',
        'Write clean Markdown with:',
        '1. **Executive Overview** (2-3 crisp sentences)',
        '2. **Key Highlights & Metrics** (bullet points citing file paths)',
        '3. **Recommended Next Actions** (short checklist)',
      ].join('\n'),
    },
    {
      role: 'user',
      text: `${goal}\n\nSelected OpenList Files:\n${JSON.stringify(payload, null, 2)}`,
    },
  ];
}
