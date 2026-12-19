import {
  isNimiConnectionRequiredResult,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
} from '@nimiplatform/app-shell';
import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk';
import type { OpenListStorageSnapshot } from './openlist-api.js';

export const ASSISTANT_SLOT_ID = 'assistant';

export type OpenListCopilotMode = 'organize' | 'diagnostics' | 'rules';

export type OpenListCopilotRunResult =
  | {
      readonly status: 'completed';
      readonly text: string;
    }
  | {
      readonly status: 'canceled';
      readonly text: string;
    }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly text: string;
    };

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return 'n/a';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function formatOpenListSnapshotDigest(snapshot: OpenListStorageSnapshot): string {
  const lines: string[] = [
    `OpenList Version: ${snapshot.version}`,
    `Active Virtual Path: ${snapshot.activePath}`,
    `Configured Storage Mounts (${snapshot.mounts.length}):`,
  ];

  if (snapshot.mounts.length === 0) {
    lines.push('- none mounted yet');
  } else {
    for (const mount of snapshot.mounts) {
      const space = mount.totalSpace !== null
        ? ` | space=${formatBytes(mount.usedSpace)}/${formatBytes(mount.totalSpace)} (free ${formatBytes(mount.freeSpace)})`
        : '';
      lines.push(
        `- [${mount.id}] ${mount.mountPath} | driver=${mount.driver} | status=${mount.status} | disabled=${mount.disabled} | cache=${mount.cacheExpiration}m | webProxy=${mount.webProxy} | webdav=${mount.webdavPolicy}${space}${mount.remark ? ` | remark="${mount.remark}"` : ''}`,
      );
    }
  }

  lines.push(
    `Directory Listing at ${snapshot.activeListing.path} (provider=${snapshot.activeListing.provider}, writable=${snapshot.activeListing.write}, total=${snapshot.activeListing.total}):`,
  );

  if (snapshot.listingError) {
    lines.push(`- listing error: ${snapshot.listingError}`);
  } else if (snapshot.activeListing.items.length === 0) {
    lines.push('- (directory is currently empty)');
  } else {
    for (const item of snapshot.activeListing.items.slice(0, 80)) {
      lines.push(
        `- ${item.isDir ? '[DIR]' : '[FILE]'} ${item.path} | size=${item.isDir ? '-' : formatBytes(item.size)} | modified=${item.modified || 'unknown'}`,
      );
    }
    if (snapshot.activeListing.items.length > 80) {
      lines.push(`- ... (${snapshot.activeListing.items.length - 80} more items omitted)`);
    }
  }

  return lines.join('\n');
}

export function buildStorageCopilotMessages(
  mode: OpenListCopilotMode,
  snapshot: OpenListStorageSnapshot,
  userPrompt = '',
): NimiLocalAppTextMessage[] {
  const digest = formatOpenListSnapshotDigest(snapshot);

  const modeInstructions: Record<OpenListCopilotMode, string> = {
    organize: [
      'Focus on file organization, clean folder hierarchy, canonical naming conventions, and lightweight tagging/grouping recommendations.',
      'Reference only actual mount paths, folders, and filenames from the live listing below (never fabricate files or folders that are not listed).',
      'If the directory is empty, propose a clean starter folder taxonomy suited to the user goal and current mounts.',
    ].join('\n'),
    diagnostics: [
      'Focus on live OpenList storage diagnostics: mount health/status, disabled or errored mounts, cache expiration, proxy/WebDAV settings, and disk usage.',
      'Highlight concrete risks or misconfigurations grounded strictly in the live telemetry snapshot below and give step-by-step fixes in OpenList Manage.',
    ].join('\n'),
    rules: [
      'Focus on OpenList mount architecture, mount-path conventions, WebDAV policy (`native_proxy` vs `302_redirect` vs `use_proxy_url`), meta access/password rules, and cache expiration tuning.',
      'Give concrete, copyable OpenList configuration advice tailored to the user mounts below.',
    ].join('\n'),
  };

  const defaultQuestions: Record<OpenListCopilotMode, string> = {
    organize: 'Review my active OpenList folder and mounts, and suggest a clear folder organization, naming, and tagging plan.',
    diagnostics: 'Diagnose all mounted storages in my live OpenList server and call out any errors, capacity risks, or configuration improvements.',
    rules: 'Recommend mount-path conventions, WebDAV/proxy policies, and cache/access rules for my current OpenList storages.',
  };

  const systemText = [
    'You are the Nimi Storage Copilot embedded alongside a live local OpenList Go + SQLite server.',
    'Ground every recommendation strictly in the real OpenList storage snapshot provided below.',
    modeInstructions[mode],
    'Keep the response concise and actionable using short markdown headings and bullet points (~150-300 words).',
    '',
    'Live OpenList Storage Snapshot:',
    digest,
  ].join('\n');

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: userPrompt.trim() || defaultQuestions[mode] },
  ];
}

export interface RunStorageCopilotOptions {
  readonly mode: OpenListCopilotMode;
  readonly promptText: string;
  readonly snapshot: OpenListStorageSnapshot;
  readonly signal?: AbortSignal;
  readonly onDelta?: (accumulatedText: string) => void;
  readonly requireRuntime?: typeof requireNimiRuntime;
}

export async function runStorageCopilotStream(
  options: RunStorageCopilotOptions,
): Promise<OpenListCopilotRunResult> {
  const requireRuntime = options.requireRuntime ?? requireNimiRuntime;
  const featureLabels: Record<OpenListCopilotMode, string> = {
    organize: 'Storage Copilot · Organize & Tag',
    diagnostics: 'Storage Copilot · Storage Diagnostics',
    rules: 'Storage Copilot · Mount & Rules Advisor',
  };

  const runtimeResult = await requireRuntime({
    feature: featureLabels[options.mode],
    action: 'ai',
    slotId: ASSISTANT_SLOT_ID,
  });

  if (isNimiConnectionRequiredResult(runtimeResult)) {
    return {
      status: 'connection-required',
      blocked: runtimeResult,
    };
  }

  if (!runtimeResult.ok) {
    return {
      status: 'failed',
      message: 'Nimi Runtime is unavailable.',
      text: '',
    };
  }

  const { scope } = runtimeResult;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled', text: '' };
  }

  const messages = buildStorageCopilotMessages(options.mode, options.snapshot, options.promptText);

  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: ASSISTANT_SLOT_ID },
    messages,
    temperature: options.mode === 'diagnostics' ? 0.2 : 0.35,
    maxTokens: 1400,
  });

  let accumulated = '';
  let canceled = false;

  const cancelStream = (): void => {
    if (canceled) return;
    canceled = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    for await (const event of stream) {
      if (canceled || options.signal?.aborted || scope.signal.aborted) {
        cancelStream();
        return { status: 'canceled', text: accumulated };
      }

      if (event.type === 'delta') {
        accumulated += event.text;
        options.onDelta?.(accumulated);
      } else if (event.type === 'failed') {
        return {
          status: 'failed',
          message: event.actionHint || event.reasonCode || 'AI generation failed.',
          text: accumulated,
        };
      } else if (event.type === 'completed') {
        break;
      }
    }

    if (canceled || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: accumulated };
    }

    return {
      status: 'completed',
      text: accumulated,
    };
  } catch (error) {
    if (canceled || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'AI request failed.',
      text: accumulated,
    };
  } finally {
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}
