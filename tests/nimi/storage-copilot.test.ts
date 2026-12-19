import { describe, expect, it, vi } from 'vitest';
import {
  ASSISTANT_SLOT_ID,
  buildStorageCopilotMessages,
  formatOpenListSnapshotDigest,
  runStorageCopilotStream,
} from '../../src/nimi/storage-copilot.js';
import type { OpenListStorageSnapshot } from '../../src/nimi/openlist-api.js';

const MOCK_SNAPSHOT: OpenListStorageSnapshot = {
  capturedAt: '2026-12-19T12:00:00.000Z',
  version: 'v4.2.10',
  dataDir: 'C:\\Users\\demo\\openlist-data',
  defaultFilesDir: 'C:\\Users\\demo\\openlist-data\\files',
  port: 54321,
  activePath: '/local-files',
  mounts: [
    {
      id: 1,
      mountPath: '/local-files',
      driver: 'Local',
      status: 'work',
      disabled: false,
      remark: 'Default local folder',
      order: 0,
      cacheExpiration: 30,
      webProxy: false,
      webdavPolicy: 'native_proxy',
      modified: '2026-12-19T12:00:00Z',
      totalSpace: 100 * 1024 * 1024,
      usedSpace: 25 * 1024 * 1024,
      freeSpace: 75 * 1024 * 1024,
    },
  ],
  activeListing: {
    path: '/local-files',
    provider: 'Local',
    total: 2,
    write: true,
    items: [
      {
        name: 'report-q4.pdf',
        path: '/local-files/report-q4.pdf',
        size: 204800,
        isDir: false,
        modified: '2026-12-19T11:30:00Z',
        created: '2026-12-19T11:30:00Z',
        type: 4,
      },
      {
        name: 'archives',
        path: '/local-files/archives',
        size: 0,
        isDir: true,
        modified: '2026-12-19T11:00:00Z',
        created: '2026-12-19T11:00:00Z',
        type: 1,
      },
    ],
  },
  listingError: null,
};

describe('OpenList Storage Copilot AI grounding & streaming', () => {
  it('builds grounded snapshot digest and mode-specific prompts', () => {
    const digest = formatOpenListSnapshotDigest(MOCK_SNAPSHOT);
    expect(digest).toContain('/local-files');
    expect(digest).toContain('driver=Local');
    expect(digest).toContain('report-q4.pdf');
    expect(digest).toContain('[DIR] /local-files/archives');

    const organizeMsgs = buildStorageCopilotMessages('organize', MOCK_SNAPSHOT, 'Sort reports by year');
    expect(organizeMsgs[0]?.role).toBe('system');
    expect(organizeMsgs[0]?.text).toContain('report-q4.pdf');
    expect(organizeMsgs[1]?.text).toBe('Sort reports by year');

    const diagMsgs = buildStorageCopilotMessages('diagnostics', MOCK_SNAPSHOT, '');
    expect(diagMsgs[0]?.text).toContain('storage diagnostics');
    expect(diagMsgs[1]?.text).toContain('Diagnose all mounted storages');

    const rulesMsgs = buildStorageCopilotMessages('rules', MOCK_SNAPSHOT, '');
    expect(rulesMsgs[0]?.text).toContain('WebDAV policy');
  });

  it('streams text deltas via the assistant slot and handles connection-required cleanly', async () => {
    const blocked = await runStorageCopilotStream({
      mode: 'organize',
      promptText: 'Organize files',
      snapshot: MOCK_SNAPSHOT,
      requireRuntime: vi.fn().mockResolvedValue({
        ok: false,
        reason: 'not-connected',
        reasonCode: 'NIMI_CONNECTION_REQUIRED',
        prompted: true,
        slotId: ASSISTANT_SLOT_ID,
      }) as never,
    });
    expect(blocked.status).toBe('connection-required');

    const deltas: string[] = [];
    const streamTurn = vi.fn().mockResolvedValue({
      cancel: vi.fn(),
      async *[Symbol.asyncIterator]() {
        yield { type: 'delta', text: '### Plan\n' };
        yield { type: 'delta', text: '- Move report-q4.pdf into /local-files/archives/2026/' };
        yield { type: 'completed' };
      },
    });

    const completed = await runStorageCopilotStream({
      mode: 'organize',
      promptText: 'Organize files',
      snapshot: MOCK_SNAPSHOT,
      onDelta: (text) => deltas.push(text),
      requireRuntime: vi.fn().mockResolvedValue({
        ok: true,
        scope: {
          signal: new AbortController().signal,
          client: {
            ai: {
              text: { streamTurn },
            },
          },
        },
      }) as never,
    });

    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: { slotId: ASSISTANT_SLOT_ID },
      }),
    );
    expect(completed).toEqual({
      status: 'completed',
      text: '### Plan\n- Move report-q4.pdf into /local-files/archives/2026/',
    });
    expect(deltas.length).toBe(2);
  });
});
