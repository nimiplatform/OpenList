// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountOpenListOverlayApp } from '../../src/overlay/app.js';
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
      totalSpace: null,
      usedSpace: null,
      freeSpace: null,
    },
  ],
  activeListing: {
    path: '/local-files',
    provider: 'Local',
    total: 1,
    write: true,
    items: [
      {
        name: 'readme.md',
        path: '/local-files/readme.md',
        size: 128,
        isDir: false,
        modified: '2026-12-19T12:00:00Z',
        created: '2026-12-19T12:00:00Z',
        type: 5,
      },
    ],
  },
  listingError: null,
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('OpenList overlay shell & on-demand Storage Copilot drawer', () => {
  it('mounts the real OpenList viewport iframe alongside an empty sibling <nimi-shell>, keeps model pills strictly inside the drawer, and toggles with Alt+O', async () => {
    document.body.innerHTML = '<div id="app"></div><nimi-shell app-id="io.github.nimiplatform.openlist"></nimi-shell>';
    const appMount = document.getElementById('app')!;
    const shell = document.querySelector('nimi-shell')!;
    expect(shell.children.length).toBe(0);

    const fetchSnapshot = vi.fn().mockResolvedValue(MOCK_SNAPSHOT);

    const controller = mountOpenListOverlayApp(appMount, {
      skipIframeBoot: true,
      fetchSnapshot,
    });

    const iframe = document.querySelector('[data-testid="openlist-viewport"]');
    const drawer = document.querySelector('[data-testid="nimi-openlist-copilot-drawer"]')!;
    const pills = document.querySelectorAll('nimi-model-pill');

    expect(iframe?.tagName).toBe('IFRAME');
    expect(drawer.getAttribute('aria-hidden')).toBe('true');
    expect(pills.length).toBe(1);
    expect(drawer.contains(pills[0]!)).toBe(true);
    expect(pills[0]?.getAttribute('slot-id')).toBe('assistant');

    // Toggle open via Alt+O
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', altKey: true }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(controller.isDrawerOpen()).toBe(true);
    expect(drawer.getAttribute('aria-hidden')).toBe('false');
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid="nimi-live-summary"]')?.textContent).toContain('1/1 mounts');

    // Close via Escape
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(controller.isDrawerOpen()).toBe(false);
    expect(drawer.getAttribute('aria-hidden')).toBe('true');

    controller.destroy();
  });
});
