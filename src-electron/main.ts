import path from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, net, protocol, session, shell, webContents } from 'electron';
import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';
import {
  OPENLIST_GUI_PREFIX,
  OpenListBackend,
  sanitizeVirtualPath,
  shouldProxyToOpenList,
} from './backend.js';
import {
  dispatchStorageIntegrationOperation,
  OpenListStorageCompanion,
} from './storage-companion.js';
import { createOpenListSessionLifecycle } from './session-lifecycle.js';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind user data, session data and temp to the Nimi-assigned Host profile before
// any session, window, or embedded OpenList daemon initializes.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`);
  app.exit(78);
  throw error;
}

const {
  createNimiElectronAppChromeHost,
  isAllowedElectronRendererUrl,
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const APP_ID = 'io.github.nimiplatform.openlist';
const NATIVE_BUNDLE_IDENTIFIER = 'ai.nimi.apps.io.github.nimiplatform.openlist';
const IS_PRODUCTION_BUNDLE = typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined'
  && __NIMI_ELECTRON_PRODUCTION__;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(
  currentDir,
  process.platform === 'win32'
    ? 'app-icon.ico'
    : process.platform === 'darwin'
      ? 'app-icon-macos.png'
      : 'app-icon.png',
);
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) {
  throw new Error('Packaged App icon is missing.');
}
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');
const productionRendererUrl = 'https://openlist.invalid/';
const developmentRendererUrl = readDevelopmentRendererUrl();
const rendererUrl = developmentRendererUrl || productionRendererUrl;
const allowedRendererUrls = [rendererUrl];

let quitTeardownStarted = false;

const sessionLifecycle = createOpenListSessionLifecycle({
  createBackend: () => new OpenListBackend(appRoot, app.getPath('userData'), IS_PRODUCTION_BUNDLE, {
    siteUrl: OPENLIST_GUI_PREFIX,
    autoMountDefaultLocal: true,
  }),
  createCompanion: (activeBackend) => new OpenListStorageCompanion(activeBackend),
  getAllWindows: () => BrowserWindow.getAllWindows(),
  createMainWindow,
});

app.setName('OpenList');
if (process.platform === 'win32') {
  app.setAppUserModelId(IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`);
}

const chromeHost = createNimiElectronAppChromeHost({
  metadata: { name: 'OpenList', version: '4.2.10' },
  allowedRendererUrls,
  app,
  titleBarStyle: 'native',
  menu: {
    buildFromTemplate: (template) => Menu.buildFromTemplate(template as Electron.MenuItemConstructorOptions[]),
    setApplicationMenu: (menu) => Menu.setApplicationMenu(menu as Electron.Menu | null),
  },
});

protocol.registerSchemesAsPrivileged([
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
]);

function assertAllowedIpcSender(event: Electron.IpcMainInvokeEvent): void {
  const senderUrl = event.senderFrame?.url || event.sender.getURL();
  if (!isAllowedElectronRendererUrl(senderUrl, allowedRendererUrls)) {
    throw new Error('Unauthorized renderer origin.');
  }
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function safeParseUrl(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) {
    app.dock?.setIcon(windowIcon);
  }

  await sessionLifecycle.startBackend();

  registerNimiElectronAppBridge({
    chromeHost,
    appId: APP_ID,
    allowedRendererUrls,
    assetMediaPlatform: { protocol, webRequest: session.defaultSession.webRequest, webContents },
    ipcMain,
    onSessionInvalidated: (cause) => {
      void sessionLifecycle.handleSessionInvalidated(cause);
    },
  });

  ipcMain.handle('openlist:get-server-info', async (event) => {
    assertAllowedIpcSender(event);
    const activeBackend = sessionLifecycle.getBackend();
    if (!activeBackend) {
      throw new Error('OpenList server is not running.');
    }
    return activeBackend.waitForReady();
  });

  ipcMain.handle('openlist:get-storage-snapshot', async (event, payload: { activePath?: unknown }) => {
    assertAllowedIpcSender(event);
    const activeBackend = sessionLifecycle.getBackend();
    if (!activeBackend) {
      throw new Error('OpenList server is not running.');
    }
    const activePath = typeof payload?.activePath === 'string' && payload.activePath.trim()
      ? payload.activePath.trim()
      : '/';
    return activeBackend.getStorageSnapshot(activePath);
  });

  ipcMain.handle('openlist:list-files', async (event, payload: { path?: unknown }) => {
    assertAllowedIpcSender(event);
    const activeBackend = sessionLifecycle.getBackend();
    if (!activeBackend) {
      throw new Error('OpenList server is not running.');
    }
    const cleanPath = sanitizeVirtualPath(payload?.path, { allowUndefined: true });
    return activeBackend.listFiles(cleanPath, { page: 1, perPage: 100 });
  });

  ipcMain.handle('openlist:open-data-dir', async (event) => {
    assertAllowedIpcSender(event);
    const activeBackend = sessionLifecycle.getBackend();
    if (!activeBackend) {
      return false;
    }
    const errText = await shell.openPath(activeBackend.getDataDir());
    return errText === '';
  });

  ipcMain.handle('openlist:open-default-files-dir', async (event) => {
    assertAllowedIpcSender(event);
    const activeBackend = sessionLifecycle.getBackend();
    if (!activeBackend) {
      return false;
    }
    const errText = await shell.openPath(activeBackend.getDefaultFilesDir());
    return errText === '';
  });

  ipcMain.handle(
    'openlist:storage-op',
    async (event, payload: { operation?: unknown; inputJson?: unknown }) => {
      assertAllowedIpcSender(event);
      const activeCompanion = sessionLifecycle.getStorageCompanion();
      if (!activeCompanion) {
        throw new Error('OPENLIST_UNAVAILABLE');
      }
      const operation = typeof payload?.operation === 'string' ? payload.operation : '';
      const inputJson = typeof payload?.inputJson === 'string' ? payload.inputJson : '{}';
      return dispatchStorageIntegrationOperation(activeCompanion, operation, inputJson);
    },
  );

  const renderer = new URL(rendererUrl);
  protocol.handle(renderer.protocol.slice(0, -1), async (request) => {
    const url = new URL(request.url);
    if (url.host !== renderer.host) {
      return new Response(null, { status: 403 });
    }

    if (shouldProxyToOpenList(url.pathname)) {
      const origin = request.headers.get('origin');
      if ((origin && origin !== renderer.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return new Response(null, { status: 403 });
      }
      const activeBackend = sessionLifecycle.getBackend();
      if (!activeBackend) {
        return Response.json(
          { error: 'Embedded OpenList server is not running.' },
          { status: 503 },
        );
      }
      try {
        return await activeBackend.proxyRequest(url.pathname, url.search, request, renderer.origin);
      } catch (error) {
        process.stderr.write(`[openlist-proxy] ${error instanceof Error ? error.message : String(error)}\n`);
        return Response.json(
          { error: 'Embedded OpenList server is temporarily unavailable.' },
          { status: 503 },
        );
      }
    }

    if (developmentRendererUrl) {
      return net.fetch(request, { bypassCustomProtocolHandlers: true });
    }

    const baseDir = path.join(appRoot, 'dist', 'renderer');
    const requestedPath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const resolvedFile = path.resolve(baseDir, `.${requestedPath}`);
    const normalizedBase = path.resolve(baseDir);
    const within = process.platform === 'win32'
      ? resolvedFile.toLowerCase().startsWith(`${normalizedBase.toLowerCase()}${path.sep}`)
      : resolvedFile.startsWith(`${normalizedBase}${path.sep}`);
    if (within && existsSync(resolvedFile) && statSync(resolvedFile).isFile()) {
      return net.fetch(pathToFileURL(resolvedFile).href);
    }

    return new Response(null, { status: 404 });
  });

  await createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && !sessionLifecycle.isQuitting()) {
      void (async () => {
        if (!sessionLifecycle.getBackend()) {
          await sessionLifecycle.startBackend();
        }
        if (!sessionLifecycle.isQuitting() && BrowserWindow.getAllWindows().length === 0) {
          await createMainWindow();
        }
      })().catch((error: unknown) => {
        process.stderr.write(`[openlist-activate] ${error instanceof Error ? error.message : String(error)}\n`);
      });
    }
  });
});

app.on('window-all-closed', () => {
  if (
    process.platform !== 'darwin'
    && !sessionLifecycle.isResettingRenderer()
    && BrowserWindow.getAllWindows().length === 0
  ) {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  if (quitTeardownStarted) {
    return;
  }
  quitTeardownStarted = true;
  event.preventDefault();
  void sessionLifecycle.handleBeforeQuit().finally(() => {
    app.quit();
  });
});

async function createMainWindow(): Promise<void> {
  const renderer = new URL(rendererUrl);
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 640,
    minHeight: 560,
    title: 'OpenList',
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  chromeHost.bindWindow(win);

  win.webContents.setWindowOpenHandler(({ url }) => {
    const parsed = safeParseUrl(url);
    if (parsed && parsed.origin !== renderer.origin && isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    const parsed = safeParseUrl(url);
    if (
      !parsed
      || !isAllowedElectronRendererUrl(url, allowedRendererUrls)
      || shouldProxyToOpenList(parsed.pathname)
    ) {
      event.preventDefault();
      if (parsed && parsed.origin !== renderer.origin && isSafeExternalUrl(url)) {
        void shell.openExternal(url);
      }
    }
  });

  win.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || event.url === 'about:blank') {
      return;
    }
    const parsed = safeParseUrl(event.url);
    if (!parsed) {
      event.preventDefault();
      return;
    }
    const isEmbeddedOpenList = parsed.origin === renderer.origin
      && shouldProxyToOpenList(parsed.pathname);
    if (!isEmbeddedOpenList) {
      event.preventDefault();
      if (parsed.origin !== renderer.origin && isSafeExternalUrl(event.url)) {
        void shell.openExternal(event.url);
      }
    }
  });

  try {
    await win.loadURL(rendererUrl);
  } catch (error) {
    if (!win.isDestroyed()) {
      throw error;
    }
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some((value) => value === flag || value.startsWith(prefix));
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) {
    return '';
  }
  if (values.length !== 1) {
    throw new Error('Nimi development renderer URL must be singular.');
  }
  const selected = values[0];
  if (!selected) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())
    || !parsed.port
    || parsed.username
    || parsed.password
    || (parsed.pathname !== '/' && parsed.pathname !== '')
    || parsed.search
    || parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}
