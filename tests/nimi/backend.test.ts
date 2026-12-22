import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildOpenListAdminSetArgs,
  buildOpenListServerArgs,
  OPENLIST_GUI_PREFIX,
  OpenListBackend,
  sanitizeVirtualPath,
  shouldProxyToOpenList,
  toSanitizedMountSummary,
  validateOpenListProxyPath,
} from '../../src-electron/backend.js';
import {
  dispatchStorageIntegrationOperation,
  OpenListStorageCompanion,
} from '../../src-electron/storage-companion.js';

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('OpenList Electron backend & live upstream Go + SQLite server', () => {
  it('validates virtual paths fail-closed, strips raw driver credentials, and routes /openlist/*', () => {
    expect(sanitizeVirtualPath('/')).toBe('/');
    expect(sanitizeVirtualPath('', { allowUndefined: true })).toBe('/');
    expect(sanitizeVirtualPath(undefined, { allowUndefined: true })).toBe('/');
    expect(sanitizeVirtualPath('/local-files/docs/')).toBe('/local-files/docs');
    expect(sanitizeVirtualPath('/project//sub/file.md')).toBe('/project/sub/file.md');

    for (const bad of [
      123,
      null,
      'relative/path',
      '/../etc/passwd',
      '/local-files/../../secret',
      '/local-files/%2e%2e/secret',
      '/local-files/%2froot',
      '/local-files\\windows',
      '/C:/Windows',
      'file:///etc/passwd',
      '/local-files/a?query=1',
      '/local-files/a#hash',
      '/local-files/bad\0null',
    ]) {
      expect(() => sanitizeVirtualPath(bad)).toThrow('OPENLIST_INVALID_PATH');
    }

    expect(shouldProxyToOpenList('/openlist')).toBe(true);
    expect(shouldProxyToOpenList('/openlist/')).toBe(true);
    expect(shouldProxyToOpenList('/openlist/api/fs/list')).toBe(true);
    expect(shouldProxyToOpenList('/')).toBe(false);
    expect(shouldProxyToOpenList('/assets/index.js')).toBe(false);

    expect(buildOpenListServerArgs('C:\\data\\openlist-data')).toEqual([
      'server',
      '--data',
      'C:\\data\\openlist-data',
      '--log-std',
    ]);
    expect(buildOpenListAdminSetArgs('secret-token', 'C:\\data\\openlist-data')).toEqual([
      'admin',
      'set',
      'secret-token',
      '--data',
      'C:\\data\\openlist-data',
    ]);

    const sanitized = toSanitizedMountSummary({
      id: 7,
      mount_path: '/cloud-s3',
      order: 1,
      driver: 'S3',
      cache_expiration: 30,
      status: 'work',
      addition: '{"access_key_id":"AKIA_SECRET","secret_access_key":"SUPER_SECRET"}',
      remark: 'Archive bucket',
      modified: '2026-12-19T12:00:00Z',
      disabled: false,
      web_proxy: true,
      webdav_policy: 'native_proxy',
      mount_details: { total_space: 1000, used_space: 250, free_space: 750 },
    });
    expect(sanitized.mountPath).toBe('/cloud-s3');
    expect(sanitized.driver).toBe('S3');
    expect(sanitized.freeSpace).toBe(750);
    expect(JSON.stringify(sanitized)).not.toContain('SUPER_SECRET');
    expect(JSON.stringify(sanitized)).not.toContain('AKIA_SECRET');
  });

  it('boots real openlist.exe, verifies /ping & embedded frontend HTML, authenticates via /api/auth/login, mounts local storage, persists SQLite data.db across restart, serves integration.provide ops, and exits cleanly with zero orphans', async () => {
    const repoRoot = process.cwd();
    const exeName = process.platform === 'win32' ? 'openlist.exe' : 'openlist';
    const binaryPath = path.join(repoRoot, 'dist-electron', 'bin', exeName);
    if (!existsSync(binaryPath)) {
      throw new Error(`Expected compiled OpenList Go binary at ${binaryPath}`);
    }

    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'openlist-nimi-vitest-'));
    const tempDataDir = path.join(tempRoot, 'openlist-data');
    const mountedFolder = path.join(tempRoot, 'project-vault');
    mkdirSync(path.join(mountedFolder, 'notes'), { recursive: true });
    writeFileSync(path.join(mountedFolder, 'architecture.md'), '# Real OpenList Engine\nSQLite persistence verified.\n', 'utf8');
    writeFileSync(path.join(mountedFolder, 'notes', 'roadmap.txt'), 'Milestone 1: Embedded Go + SQLite\n', 'utf8');

    const backend1 = new OpenListBackend(repoRoot, tempRoot, false, {
      dataDir: tempDataDir,
      siteUrl: '',
      preferredPort: 0,
      autoMountDefaultLocal: true,
      startupTimeoutMs: 30_000,
    });
    const companion1 = new OpenListStorageCompanion(backend1);
    let backend2: OpenListBackend | null = null;
    let firstPid: number | null = null;
    let secondPid: number | null = null;

    try {
      const info1 = await backend1.waitForReady();
      firstPid = backend1.getPid();
      expect(info1.port).toBeGreaterThan(0);
      expect(firstPid).toBeGreaterThan(0);

      // 1. Verify /ping -> 200 OK ("pong")
      const pingRes = await fetch(`http://127.0.0.1:${info1.port}/ping`);
      expect(pingRes.status).toBe(200);
      expect((await pingRes.text()).trim()).toBe('pong');

      // 2. Verify embedded official OpenList-Frontend HTML -> 200 OK
      const htmlRes = await fetch(`http://127.0.0.1:${info1.port}/`);
      expect(htmlRes.status).toBe(200);
      const html = await htmlRes.text();
      expect(html).toContain('window.OPENLIST_CONFIG');
      expect(html).toContain('<div id="root"></div>');
      expect(html).toContain('/assets/index-');

      // 3. Verify real /api/auth/login with per-profile secret stored in openlist-data/.nimi-admin-secret
      const secretFile = path.join(tempDataDir, '.nimi-admin-secret');
      expect(existsSync(secretFile)).toBe(true);
      const adminSecret = readFileSync(secretFile, 'utf8').trim();
      expect(adminSecret.length).toBeGreaterThanOrEqual(32);

      const loginRes = await fetch(`http://127.0.0.1:${info1.port}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: adminSecret }),
      });
      expect(loginRes.status).toBe(200);
      const loginJson = (await loginRes.json()) as { code: number; data?: { token?: string } };
      expect(loginJson.code).toBe(200);
      expect(typeof loginJson.data?.token).toBe('string');
      expect((loginJson.data?.token ?? '').length).toBeGreaterThan(20);

      // 4. Verify default local folder (/local-files) was auto-mounted on fresh start
      const initialMounts = await backend1.listMounts();
      expect(initialMounts.some((m) => m.mountPath === '/local-files' && m.driver === 'Local')).toBe(true);

      // 5. Add a real Local storage mount pointing at mountedFolder and list real files via /api/fs/list
      const createdId = await backend1.createLocalMount({
        mountPath: '/project-vault',
        rootFolderPath: mountedFolder,
        remark: 'Vitest local mount',
      });
      expect(createdId).toBeGreaterThan(0);

      const rootListing = await backend1.listFiles('/');
      expect(rootListing.items.some((item) => item.name === 'project-vault' && item.isDir)).toBe(true);

      const vaultListing = await backend1.listFiles('/project-vault');
      expect(vaultListing.provider).toBe('Local');
      expect(vaultListing.items.map((item) => item.name).sort()).toEqual(['architecture.md', 'notes']);

      const notesListing = await backend1.listFiles('/project-vault/notes');
      expect(notesListing.items.some((item) => item.name === 'roadmap.txt' && !item.isDir && item.size > 0)).toBe(true);

      // 6. Verify integration.provide operations against live OpenList server + fail-closed invalid input
      const mountsOp = (await dispatchStorageIntegrationOperation(
        companion1,
        'storage.list_mounts',
        '{}',
      )) as { version: string; mounts: Array<{ mountPath: string; driver: string }> };
      expect(mountsOp.mounts.some((m) => m.mountPath === '/project-vault' && m.driver === 'Local')).toBe(true);
      expect(JSON.stringify(mountsOp)).not.toContain('root_folder_path');

      const filesOp = (await dispatchStorageIntegrationOperation(
        companion1,
        'storage.list_files',
        JSON.stringify({ path: '/project-vault', page: 1, perPage: 20 }),
      )) as { path: string; items: Array<{ name: string; path: string }> };
      expect(filesOp.path).toBe('/project-vault');
      expect(filesOp.items.some((item) => item.name === 'architecture.md' && item.path === '/project-vault/architecture.md')).toBe(true);

      await expect(
        dispatchStorageIntegrationOperation(
          companion1,
          'storage.list_files',
          JSON.stringify({ path: '/project-vault/../../etc/passwd' }),
        ),
      ).rejects.toThrow('OPENLIST_INVALID_PATH');

      await expect(
        dispatchStorageIntegrationOperation(
          companion1,
          'storage.list_files',
          JSON.stringify({ path: '/project-vault', unexpectedKey: true }),
        ),
      ).rejects.toThrow('OPENLIST_INVALID_INPUT');

      await expect(
        dispatchStorageIntegrationOperation(companion1, 'storage.delete_all', '{}'),
      ).rejects.toThrow('OPENLIST_UNSUPPORTED_OPERATION');

      // 7. Stop first openlist.exe cleanly and confirm PID exited + SQLite data.db exists on disk!
      await backend1.stopAsync();
      if (firstPid) {
        expect(isPidAlive(firstPid)).toBe(false);
      }

      const dbPath = path.join(tempDataDir, 'data.db');
      const configPath = path.join(tempDataDir, 'config.json');
      expect(existsSync(dbPath)).toBe(true);
      expect(existsSync(configPath)).toBe(true);
      const parsedConfig = JSON.parse(readFileSync(configPath, 'utf8')) as { scheme?: { address?: string } };
      expect(parsedConfig.scheme?.address).toBe('127.0.0.1');

      // 8. Restart a FRESH openlist.exe against the SAME --data dir and prove SQLite persistence!
      backend2 = new OpenListBackend(repoRoot, tempRoot, false, {
        dataDir: tempDataDir,
        siteUrl: '',
        preferredPort: 0,
        autoMountDefaultLocal: true,
        startupTimeoutMs: 30_000,
      });
      const info2 = await backend2.waitForReady();
      secondPid = backend2.getPid();
      expect(secondPid).toBeGreaterThan(0);
      expect(secondPid).not.toBe(firstPid);
      expect(info2.port).toBeGreaterThan(0);

      const persistedMounts = await backend2.listMounts();
      expect(persistedMounts.some((m) => m.mountPath === '/local-files')).toBe(true);
      expect(persistedMounts.some((m) => m.mountPath === '/project-vault' && m.driver === 'Local')).toBe(true);

      const persistedFiles = await backend2.listFiles('/project-vault');
      expect(persistedFiles.items.map((item) => item.name).sort()).toEqual(['architecture.md', 'notes']);

      await backend2.stopAsync();
      if (secondPid) {
        expect(isPidAlive(secondPid)).toBe(false);
      }
      backend2 = null;
    } finally {
      await backend1.stopAsync();
      if (backend2) {
        await backend2.stopAsync();
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 60_000);

  it('proxies real OpenList under /openlist/* with base_path injection and host-managed admin auth', async () => {
    const repoRoot = process.cwd();
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'openlist-nimi-proxy-'));
    const tempDataDir = path.join(tempRoot, 'openlist-data');

    const backend = new OpenListBackend(repoRoot, tempRoot, false, {
      dataDir: tempDataDir,
      siteUrl: OPENLIST_GUI_PREFIX,
      preferredPort: 0,
      autoMountDefaultLocal: true,
      startupTimeoutMs: 30_000,
    });

    try {
      const info = await backend.waitForReady();
      const pid = backend.getPid();
      expect(info.guiPath).toBe('/openlist/');

      const indexRes = await backend.proxyRequest(
        '/openlist/',
        '',
        new Request('https://openlist.invalid/openlist/', { method: 'GET' }),
        'https://openlist.invalid',
      );
      expect(indexRes.status).toBe(200);
      const html = await indexRes.text();
      expect(html).toContain("base_path: '/openlist'");
      expect(html).toContain("cdn: '/openlist'");

      // Browser sends no Authorization header; host proxy attaches admin JWT transparently.
      const meRes = await backend.proxyRequest(
        '/openlist/api/me',
        '',
        new Request('https://openlist.invalid/openlist/api/me', { method: 'GET' }),
        'https://openlist.invalid',
      );
      expect(meRes.status).toBe(200);
      const meJson = (await meRes.json()) as { code: number; data?: { username?: string; role?: number } };
      expect(meJson.code).toBe(200);
      expect(meJson.data?.username).toBe('admin');
      expect(meJson.data?.role).toBe(2);

      await backend.stopAsync();
      if (pid) {
        expect(isPidAlive(pid)).toBe(false);
      }
    } finally {
      await backend.stopAsync();
      await new Promise((resolve) => setTimeout(resolve, 400));
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 60_000);

  it('browses synthetic temp mount directories, previews files via /api/fs/get, verifies exact file readback, and denies path escape outside mount root', async () => {
    // Unit-check proxy route path validation (allow valid Unicode/spaces; fail closed on traversal).
    expect(() => validateOpenListProxyPath('/openlist/p/synthetic-vault/docs/my%20guide.md')).not.toThrow();
    expect(() => validateOpenListProxyPath('/openlist/d/synthetic-vault/%E6%96%87%E6%A1%A3.txt')).not.toThrow();
    expect(() => validateOpenListProxyPath('/openlist/api/fs/list')).not.toThrow();
    for (const badProxyPath of [
      '/openlist/p/synthetic-vault/../outside-secret.txt',
      '/openlist/p/synthetic-vault/%2e%2e/outside-secret.txt',
      '/openlist/d/synthetic-vault/%2e%2e/outside-secret.txt',
      '/openlist/p/synthetic-vault/..%5coutside-secret.txt',
      '/openlist/d/synthetic-vault/sub%2f..%2foutside-secret.txt',
      '/openlist/p/synthetic-vault/null%00.txt',
    ]) {
      expect(() => validateOpenListProxyPath(badProxyPath)).toThrow('OPENLIST_INVALID_PATH');
    }

    const repoRoot = process.cwd();
    const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'openlist-nimi-mount-safety-'));
    const tempDataDir = path.join(tempRoot, 'openlist-data');
    const mountRoot = path.join(tempRoot, 'mount-root');
    const guidesDir = path.join(mountRoot, 'docs', 'guides');
    const dataSubDir = path.join(mountRoot, 'data');
    mkdirSync(guidesDir, { recursive: true });
    mkdirSync(dataSubDir, { recursive: true });

    const welcomeContent = '# OpenList Synthetic Mount\nLine 2: Exact UTF-8 readback ✓\n';
    const jsonContent = JSON.stringify({ mount: 'synthetic-vault', revision: 42, safe: true }, null, 2) + '\n';
    const outsideSecret = 'OUTSIDE_MOUNT_ROOT_SENTINEL_NEVER_EXPOSE_987654321\n';

    writeFileSync(path.join(guidesDir, 'welcome.md'), welcomeContent, 'utf8');
    writeFileSync(path.join(dataSubDir, 'config.json'), jsonContent, 'utf8');
    // Sibling file strictly OUTSIDE mountRoot to test path-escape denial.
    writeFileSync(path.join(tempRoot, 'outside-secret.txt'), outsideSecret, 'utf8');

    const backend = new OpenListBackend(repoRoot, tempRoot, false, {
      dataDir: tempDataDir,
      siteUrl: OPENLIST_GUI_PREFIX,
      preferredPort: 0,
      autoMountDefaultLocal: true,
      startupTimeoutMs: 30_000,
    });
    const companion = new OpenListStorageCompanion(backend);

    try {
      await backend.waitForReady();
      const pid = backend.getPid();

      const mountId = await backend.createLocalMount({
        mountPath: '/synthetic-vault',
        rootFolderPath: mountRoot,
        remark: 'Synthetic temp mount for browse/preview/readback verification',
      });
      expect(mountId).toBeGreaterThan(0);

      // 1. Select mount item from root listing via proxied /openlist/api/fs/list
      const rootRes = await backend.proxyRequest(
        '/openlist/api/fs/list',
        '',
        new Request('https://openlist.invalid/openlist/api/fs/list', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: '/', password: '', page: 1, per_page: 50, refresh: false }),
        }),
        'https://openlist.invalid',
      );
      expect(rootRes.status).toBe(200);
      const rootBody = (await rootRes.json()) as {
        code: number;
        data?: { content?: Array<{ name: string; is_dir: boolean }> };
      };
      expect(rootBody.code).toBe(200);
      expect(rootBody.data?.content?.some((item) => item.name === 'synthetic-vault' && item.is_dir)).toBe(true);

      // 2. Browse nested directories under the selected mount
      const mountListing = await backend.listFiles('/synthetic-vault');
      expect(mountListing.path).toBe('/synthetic-vault');
      expect(mountListing.provider).toBe('Local');
      expect(mountListing.items.map((i) => i.name).sort()).toEqual(['data', 'docs']);

      const guidesListing = await backend.listFiles('/synthetic-vault/docs/guides');
      expect(guidesListing.path).toBe('/synthetic-vault/docs/guides');
      expect(guidesListing.items).toHaveLength(1);
      expect(guidesListing.items[0]?.name).toBe('welcome.md');
      expect(guidesListing.items[0]?.path).toBe('/synthetic-vault/docs/guides/welcome.md');
      expect(guidesListing.items[0]?.size).toBe(Buffer.byteLength(welcomeContent, 'utf8'));

      // 3. Preview file via proxied /openlist/api/fs/get and backend.getFileInfo
      const getPreviewRes = await backend.proxyRequest(
        '/openlist/api/fs/get',
        '',
        new Request('https://openlist.invalid/openlist/api/fs/get', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: '/synthetic-vault/docs/guides/welcome.md', password: '' }),
        }),
        'https://openlist.invalid',
      );
      expect(getPreviewRes.status).toBe(200);
      const previewJson = (await getPreviewRes.json()) as {
        code: number;
        data?: { name: string; size: number; is_dir: boolean; provider: string; raw_url: string };
      };
      expect(previewJson.code).toBe(200);
      expect(previewJson.data?.name).toBe('welcome.md');
      expect(previewJson.data?.is_dir).toBe(false);
      expect(previewJson.data?.size).toBe(Buffer.byteLength(welcomeContent, 'utf8'));
      expect(previewJson.data?.provider).toBe('Local');
      expect(previewJson.data?.raw_url).toMatch(/^https:\/\/openlist\.invalid\/openlist\/p\/synthetic-vault\/docs\/guides\/welcome\.md/u);
      expect(previewJson.data?.raw_url).not.toContain('127.0.0.1');

      const directDetail = await backend.getFileInfo('/synthetic-vault/data/config.json');
      expect(directDetail.name).toBe('config.json');
      expect(directDetail.path).toBe('/synthetic-vault/data/config.json');
      expect(directDetail.size).toBe(Buffer.byteLength(jsonContent, 'utf8'));
      expect(directDetail.isDir).toBe(false);
      expect(directDetail.provider).toBe('Local');

      // 4. Verify exact byte-for-byte file readback via preview raw_url (/p/*) and signed download route (/d/*)
      const rawUrl = new URL(previewJson.data!.raw_url);
      const readbackPreviewRes = await backend.proxyRequest(
        rawUrl.pathname,
        rawUrl.search,
        new Request(rawUrl.href, { method: 'GET' }),
        'https://openlist.invalid',
      );
      expect(readbackPreviewRes.status).toBe(200);
      expect(await readbackPreviewRes.text()).toBe(welcomeContent);

      // Unsigned /d/* request is rejected when sign_all is active, preserving OpenList service permissions.
      expect(directDetail.sign.length).toBeGreaterThan(0);
      const unsignedDownloadRes = await backend.proxyRequest(
        '/openlist/d/synthetic-vault/data/config.json',
        '',
        new Request('https://openlist.invalid/openlist/d/synthetic-vault/data/config.json', { method: 'GET' }),
        'https://openlist.invalid',
      );
      expect(unsignedDownloadRes.status).toBe(401);

      const signedQuery = `?sign=${encodeURIComponent(directDetail.sign)}`;
      const readbackDownloadRes = await backend.proxyRequest(
        '/openlist/d/synthetic-vault/data/config.json',
        signedQuery,
        new Request(`https://openlist.invalid/openlist/d/synthetic-vault/data/config.json${signedQuery}`, {
          method: 'GET',
        }),
        'https://openlist.invalid',
      );
      expect(readbackDownloadRes.status).toBe(200);
      expect(await readbackDownloadRes.text()).toBe(jsonContent);

      // 5. Path-escape denial across /api/fs/list, /api/fs/get, /p/*, /d/*, backend helpers, and storage.v1
      const traversalListRes = await backend.proxyRequest(
        '/openlist/api/fs/list',
        '',
        new Request('https://openlist.invalid/openlist/api/fs/list', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: '/synthetic-vault/..', password: '', page: 1, per_page: 50 }),
        }),
        'https://openlist.invalid',
      );
      const traversalListText = await traversalListRes.text();
      expect(JSON.parse(traversalListText).code).toBe(403);
      expect(traversalListText).not.toContain('outside-secret.txt');

      const traversalGetRes = await backend.proxyRequest(
        '/openlist/api/fs/get',
        '',
        new Request('https://openlist.invalid/openlist/api/fs/get', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: '/synthetic-vault/../outside-secret.txt', password: '' }),
        }),
        'https://openlist.invalid',
      );
      const traversalGetText = await traversalGetRes.text();
      expect(JSON.parse(traversalGetText).code).toBe(403);
      expect(traversalGetText).not.toContain(outsideSecret.trim());

      for (const escapeRoute of [
        '/openlist/p/synthetic-vault/%2e%2e/outside-secret.txt',
        '/openlist/d/synthetic-vault/%2e%2e/outside-secret.txt',
        '/openlist/p/synthetic-vault/..%5coutside-secret.txt',
        '/openlist/d/synthetic-vault/../outside-secret.txt',
      ]) {
        const escapeRes = await backend.proxyRequest(
          escapeRoute,
          '',
          new Request(`https://openlist.invalid${escapeRoute}`, { method: 'GET' }),
          'https://openlist.invalid',
        );
        expect(escapeRes.status).toBe(403);
        const bodyText = await escapeRes.text();
        expect(bodyText).not.toContain(outsideSecret.trim());
      }

      await expect(backend.getFileInfo('/synthetic-vault/../outside-secret.txt')).rejects.toThrow('OPENLIST_INVALID_PATH');
      await expect(backend.listFiles('/synthetic-vault/%2e%2e')).rejects.toThrow('OPENLIST_INVALID_PATH');
      await expect(
        dispatchStorageIntegrationOperation(
          companion,
          'storage.list_files',
          JSON.stringify({ path: '/synthetic-vault/%2e%2e/outside-secret.txt' }),
        ),
      ).rejects.toThrow('OPENLIST_INVALID_PATH');

      await backend.stopAsync();
      if (pid) {
        expect(isPidAlive(pid)).toBe(false);
      }
    } finally {
      await backend.stopAsync();
      await new Promise((resolve) => setTimeout(resolve, 400));
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 60_000);
});
