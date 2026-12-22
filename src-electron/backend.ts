import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

export const OPENLIST_GUI_PREFIX = '/openlist';

const STRIPPED_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'origin',
  'referer',
  'cookie',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
]);

export interface OpenListBackendOptions {
  readonly preferredPort?: number;
  readonly dataDir?: string;
  readonly siteUrl?: string;
  readonly autoMountDefaultLocal?: boolean;
  readonly startupTimeoutMs?: number;
}

export interface OpenListServerInfo {
  readonly baseUrl: string;
  readonly guiPath: string;
  readonly port: number;
  readonly dataDir: string;
  readonly defaultFilesDir: string;
  readonly dbPath: string;
  readonly version: string;
  readonly status: 'ready';
}

export interface OpenListDiskUsage {
  readonly total_space?: number;
  readonly used_space?: number;
  readonly free_space?: number;
}

export interface OpenListRawStorage {
  readonly id: number;
  readonly mount_path: string;
  readonly order: number;
  readonly driver: string;
  readonly cache_expiration: number;
  readonly status: string;
  readonly addition?: string;
  readonly remark: string;
  readonly modified: string;
  readonly disabled: boolean;
  readonly enable_sign?: boolean;
  readonly order_by?: string;
  readonly order_direction?: string;
  readonly extract_folder?: string;
  readonly web_proxy?: boolean;
  readonly webdav_policy?: string;
  readonly mount_details?: OpenListDiskUsage | null;
}

/**
 * Credential-safe public storage mount view (never exposes raw `addition` secrets).
 */
export interface OpenListMountSummary {
  readonly id: number;
  readonly mountPath: string;
  readonly driver: string;
  readonly status: string;
  readonly disabled: boolean;
  readonly remark: string;
  readonly order: number;
  readonly cacheExpiration: number;
  readonly webProxy: boolean;
  readonly webdavPolicy: string;
  readonly modified: string;
  readonly totalSpace: number | null;
  readonly usedSpace: number | null;
  readonly freeSpace: number | null;
}

export interface OpenListFsObject {
  readonly name: string;
  readonly size: number;
  readonly is_dir: boolean;
  readonly modified: string;
  readonly created?: string;
  readonly type: number;
  readonly thumb?: string;
  readonly sign?: string;
}

export interface OpenListFileItem {
  readonly name: string;
  readonly path: string;
  readonly size: number;
  readonly isDir: boolean;
  readonly modified: string;
  readonly created: string;
  readonly type: number;
}

export interface OpenListFsListResult {
  readonly path: string;
  readonly provider: string;
  readonly total: number;
  readonly write: boolean;
  readonly items: readonly OpenListFileItem[];
}

export interface OpenListFileDetail extends OpenListFileItem {
  readonly rawUrl: string;
  readonly provider: string;
  readonly sign: string;
  readonly readme: string;
}

export interface OpenListStorageSnapshot {
  readonly capturedAt: string;
  readonly version: string;
  readonly dataDir: string;
  readonly defaultFilesDir: string;
  readonly port: number;
  readonly activePath: string;
  readonly mounts: readonly OpenListMountSummary[];
  readonly activeListing: OpenListFsListResult;
  readonly listingError: string | null;
}

interface OpenListApiEnvelope<T> {
  readonly code: number;
  readonly message: string;
  readonly data: T;
}

export function normalizeSiteUrlPrefix(siteUrl: string | undefined): string {
  const trimmed = (siteUrl ?? '').trim();
  if (!trimmed || trimmed === '/') {
    return '';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/u, '');
}

export function shouldProxyToOpenList(pathname: string, prefix = OPENLIST_GUI_PREFIX): boolean {
  const normalized = normalizeSiteUrlPrefix(prefix);
  if (!normalized) {
    return true;
  }
  return pathname === normalized || pathname.startsWith(`${normalized}/`);
}

/**
 * Validates file download/proxy routes (`/d/*`, `/p/*`) before forwarding to the
 * embedded OpenList Go server so raw or percent-encoded traversal sequences fail closed.
 */
export function validateOpenListProxyPath(pathname: string, prefix = OPENLIST_GUI_PREFIX): void {
  const normalizedPrefix = normalizeSiteUrlPrefix(prefix);
  let subpath = pathname;
  if (normalizedPrefix) {
    if (pathname === normalizedPrefix) {
      subpath = '/';
    } else if (pathname.startsWith(`${normalizedPrefix}/`)) {
      subpath = pathname.slice(normalizedPrefix.length);
    } else {
      return;
    }
  }

  const fileRouteMatch = subpath.match(/^\/(?:d|p)(\/.*)?$/u);
  if (!fileRouteMatch) {
    return;
  }
  const virtualFilePath = fileRouteMatch[1] ?? '/';
  sanitizeVirtualPath(virtualFilePath);
}

/**
 * Validates and normalizes an OpenList POSIX virtual path.
 * Fails closed on traversal segments, backslashes, control characters, query strings,
 * URL schemes, or encoded traversal sequences.
 */
export function sanitizeVirtualPath(rawPath: unknown, options: { readonly allowUndefined?: boolean } = {}): string {
  if (rawPath === undefined) {
    if (options.allowUndefined) {
      return '/';
    }
    throw new Error('OPENLIST_INVALID_PATH');
  }
  if (typeof rawPath !== 'string') {
    throw new Error('OPENLIST_INVALID_PATH');
  }

  const trimmed = rawPath.trim();
  if (!trimmed) {
    return '/';
  }
  if (trimmed.length > 1024) {
    throw new Error('OPENLIST_INVALID_PATH');
  }
  if (/[\u0000-\u001f\u007f]/u.test(trimmed)) {
    throw new Error('OPENLIST_INVALID_PATH');
  }
  if (trimmed.includes('\\') || trimmed.includes('?') || trimmed.includes('#') || trimmed.includes('://')) {
    throw new Error('OPENLIST_INVALID_PATH');
  }
  if (!trimmed.startsWith('/')) {
    throw new Error('OPENLIST_INVALID_PATH');
  }
  if (/^\/[a-zA-Z]:(?:\/|$)/u.test(trimmed)) {
    throw new Error('OPENLIST_INVALID_PATH');
  }
  if (/%2e|%2f|%5c|%00/iu.test(trimmed)) {
    throw new Error('OPENLIST_INVALID_PATH');
  }

  const rawSegments = trimmed.split('/').filter((segment) => segment.length > 0);
  const cleanSegments: string[] = [];
  for (const segment of rawSegments) {
    if (segment === '.' || segment === '..') {
      throw new Error('OPENLIST_INVALID_PATH');
    }
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      throw new Error('OPENLIST_INVALID_PATH');
    }
    if (
      decoded === '.'
      || decoded === '..'
      || decoded.includes('/')
      || decoded.includes('\\')
      || /[\u0000-\u001f\u007f]/u.test(decoded)
    ) {
      throw new Error('OPENLIST_INVALID_PATH');
    }
    cleanSegments.push(segment);
  }

  return cleanSegments.length === 0 ? '/' : `/${cleanSegments.join('/')}`;
}

export function buildOpenListServerArgs(dataDir: string): string[] {
  return ['server', '--data', dataDir, '--log-std'];
}

export function buildOpenListAdminSetArgs(password: string, dataDir: string): string[] {
  return ['admin', 'set', password, '--data', dataDir];
}

export function buildOpenListBackendEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  extraEnv: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    HOME: baseEnv.HOME,
    USERPROFILE: baseEnv.USERPROFILE,
    SYSTEMROOT: baseEnv.SYSTEMROOT,
    TEMP: baseEnv.TEMP,
    TMP: baseEnv.TMP,
    TMPDIR: baseEnv.TMPDIR,
    PATH: baseEnv.PATH,
    TZ: baseEnv.TZ,
    LOCALAPPDATA: baseEnv.LOCALAPPDATA,
    APPDATA: baseEnv.APPDATA,
    GIN_MODE: 'release',
    ...extraEnv,
  };
}

export function toSanitizedMountSummary(raw: OpenListRawStorage): OpenListMountSummary {
  const details = raw.mount_details ?? null;
  const totalSpace = typeof details?.total_space === 'number' && Number.isFinite(details.total_space)
    ? details.total_space
    : null;
  const usedSpace = typeof details?.used_space === 'number' && Number.isFinite(details.used_space)
    ? details.used_space
    : null;
  const freeSpace = typeof details?.free_space === 'number' && Number.isFinite(details.free_space)
    ? details.free_space
    : totalSpace !== null && usedSpace !== null
      ? Math.max(0, totalSpace - usedSpace)
      : null;

  return {
    id: Number(raw.id) || 0,
    mountPath: raw.mount_path || '/',
    driver: raw.driver || 'unknown',
    status: raw.status || 'unknown',
    disabled: raw.disabled === true,
    remark: raw.remark || '',
    order: typeof raw.order === 'number' ? raw.order : 0,
    cacheExpiration: typeof raw.cache_expiration === 'number' ? raw.cache_expiration : 30,
    webProxy: raw.web_proxy === true,
    webdavPolicy: raw.webdav_policy || 'native_proxy',
    modified: raw.modified || '',
    totalSpace,
    usedSpace,
    freeSpace,
  };
}

function joinVirtualPath(dirPath: string, name: string): string {
  const cleanDir = dirPath === '/' ? '' : dirPath.replace(/\/+$/u, '');
  const cleanName = name.replace(/^\/+/u, '');
  return `${cleanDir}/${cleanName}` || '/';
}

function tryListenPort(port: number): Promise<number | null> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(null));
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : null;
      server.close(() => resolve(boundPort));
    });
  });
}

export async function selectAvailablePort(preferredPort = 0): Promise<number> {
  if (Number.isInteger(preferredPort) && preferredPort > 0 && preferredPort <= 65535) {
    const bound = await tryListenPort(preferredPort);
    if (bound !== null) {
      return bound;
    }
  }
  const ephemeral = await tryListenPort(0);
  if (!ephemeral) {
    throw new Error('Unable to allocate a free loopback port for OpenList.');
  }
  return ephemeral;
}

async function waitForOpenListPing(
  pingUrl: string,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    try {
      const res = await fetch(pingUrl, {
        method: 'GET',
        signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
      });
      if (res.status === 200) {
        const text = (await res.text()).trim();
        if (text === 'pong') {
          return;
        }
      }
    } catch {
      // Server is still initializing SQLite migrations and HTTP router.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  throw new Error(`OpenList server did not respond to ${pingUrl} within ${timeoutMs}ms.`);
}

export class OpenListBackend {
  private child?: ChildProcessWithoutNullStreams;
  private lifetime = new AbortController();
  private readonly dataDir: string;
  private readonly defaultFilesDir: string;
  private readonly dbPath: string;
  private readonly configPath: string;
  private readonly secretPath: string;
  private readonly siteUrlPrefix: string;
  private readonly autoMountDefaultLocal: boolean;
  private readonly startupTimeoutMs: number;
  private ready: Promise<OpenListServerInfo>;
  private activeInfo?: OpenListServerInfo;
  private adminSecret = '';
  private adminToken = '';
  private tokenIssuedAt = 0;
  private stopPromise?: Promise<void>;

  constructor(
    private readonly appRoot: string,
    private readonly userDataDir: string,
    private readonly packaged: boolean,
    private readonly options: OpenListBackendOptions = {},
  ) {
    this.dataDir = options.dataDir ?? path.join(this.userDataDir, 'openlist-data');
    this.defaultFilesDir = path.join(this.dataDir, 'files');
    this.dbPath = path.join(this.dataDir, 'data.db');
    this.configPath = path.join(this.dataDir, 'config.json');
    this.secretPath = path.join(this.dataDir, '.nimi-admin-secret');
    this.siteUrlPrefix = normalizeSiteUrlPrefix(
      options.siteUrl !== undefined ? options.siteUrl : OPENLIST_GUI_PREFIX,
    );
    this.autoMountDefaultLocal = options.autoMountDefaultLocal !== false;
    this.startupTimeoutMs = options.startupTimeoutMs ?? 30_000;
    this.ready = this.start();
    this.ready.catch(() => this.stop());
  }

  resolveBinaryPath(): string {
    const exeName = process.platform === 'win32' ? 'openlist.exe' : 'openlist';
    if (this.packaged) {
      const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
      if (!resourcesPath) {
        throw new Error('Electron resourcesPath is unavailable in packaged mode.');
      }
      return path.join(resourcesPath, 'openlist-backend', exeName);
    }
    return path.join(this.appRoot, 'dist-electron', 'bin', exeName);
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getDefaultFilesDir(): string {
    return this.defaultFilesDir;
  }

  getDbPath(): string {
    return this.dbPath;
  }

  getSiteUrlPrefix(): string {
    return this.siteUrlPrefix;
  }

  getPid(): number | null {
    return this.child?.pid ?? null;
  }

  getCurrentInfo(): OpenListServerInfo | null {
    return this.activeInfo ?? null;
  }

  private endpointUrl(port: number, routePath: string): string {
    const normalizedRoute = routePath.startsWith('/') ? routePath : `/${routePath}`;
    return `http://127.0.0.1:${port}${this.siteUrlPrefix}${normalizedRoute}`;
  }

  private async loadOrCreateAdminSecret(): Promise<{ readonly secret: string; readonly created: boolean }> {
    if (existsSync(this.secretPath)) {
      const existing = (await readFile(this.secretPath, 'utf8')).trim();
      if (existing.length >= 16) {
        return { secret: existing, created: false };
      }
    }
    const secret = randomBytes(24).toString('hex');
    await writeFile(this.secretPath, `${secret}\n`, { encoding: 'utf8', mode: 0o600 });
    return { secret, created: true };
  }

  private async writeLoopbackConfig(port: number): Promise<void> {
    let existing: Record<string, unknown> = {};
    if (existsSync(this.configPath)) {
      try {
        const parsed = JSON.parse(await readFile(this.configPath, 'utf8')) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          existing = parsed as Record<string, unknown>;
        }
      } catch {
        existing = {};
      }
    }

    const existingScheme = (existing.scheme && typeof existing.scheme === 'object'
      ? existing.scheme
      : {}) as Record<string, unknown>;
    const existingDb = (existing.database && typeof existing.database === 'object'
      ? existing.database
      : {}) as Record<string, unknown>;
    const existingLog = (existing.log && typeof existing.log === 'object'
      ? existing.log
      : {}) as Record<string, unknown>;
    const existingS3 = (existing.s3 && typeof existing.s3 === 'object'
      ? existing.s3
      : {}) as Record<string, unknown>;
    const existingFtp = (existing.ftp && typeof existing.ftp === 'object'
      ? existing.ftp
      : {}) as Record<string, unknown>;
    const existingSftp = (existing.sftp && typeof existing.sftp === 'object'
      ? existing.sftp
      : {}) as Record<string, unknown>;

    const jwtSecret = typeof existing.jwt_secret === 'string' && existing.jwt_secret.length >= 16
      ? existing.jwt_secret
      : randomBytes(16).toString('hex');

    const config = {
      ...existing,
      force: false,
      site_url: this.siteUrlPrefix,
      cdn: '',
      dist_dir: '',
      jwt_secret: jwtSecret,
      token_expires_in: typeof existing.token_expires_in === 'number' && existing.token_expires_in > 0
        ? existing.token_expires_in
        : 48,
      database: {
        ...existingDb,
        type: 'sqlite3',
        port: 0,
        table_prefix: typeof existingDb.table_prefix === 'string' && existingDb.table_prefix
          ? existingDb.table_prefix
          : 'x_',
        db_file: this.dbPath,
      },
      scheme: {
        ...existingScheme,
        address: '127.0.0.1',
        http_port: port,
        https_port: -1,
        force_https: false,
        cert_file: '',
        key_file: '',
        unix_file: '',
      },
      temp_dir: path.join(this.dataDir, 'temp'),
      bleve_dir: path.join(this.dataDir, 'bleve'),
      log: {
        ...existingLog,
        enable: true,
        name: path.join(this.dataDir, 'log', 'log.log'),
        max_size: typeof existingLog.max_size === 'number' ? existingLog.max_size : 25,
        max_backups: typeof existingLog.max_backups === 'number' ? existingLog.max_backups : 5,
        max_age: typeof existingLog.max_age === 'number' ? existingLog.max_age : 14,
      },
      s3: {
        ...existingS3,
        enable: existingS3.enable === true,
      },
      ftp: {
        ...existingFtp,
        enable: existingFtp.enable === true,
      },
      sftp: {
        ...existingSftp,
        enable: existingSftp.enable === true,
      },
    };

    await writeFile(this.configPath, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  }

  private async runAdminSet(binaryPath: string, password: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        binaryPath,
        buildOpenListAdminSetArgs(password, this.dataDir),
        {
          cwd: this.dataDir,
          stdio: 'pipe',
          windowsHide: true,
          env: buildOpenListBackendEnv(process.env, {
            OPENLIST_ADMIN_PASSWORD: password,
          }),
        },
      );

      let output = '';
      child.stdout.on('data', (chunk: Buffer) => {
        output = `${output}${chunk.toString('utf8')}`.slice(-2000);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        output = `${output}${chunk.toString('utf8')}`.slice(-2000);
      });

      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`Timed out bootstrapping OpenList admin credential.${output ? `\n${output}` : ''}`));
      }, 20_000);

      const onAbort = (): void => {
        clearTimeout(timer);
        child.kill();
        reject(new Error('OpenList admin bootstrap aborted.'));
      };
      this.lifetime.signal.addEventListener('abort', onAbort, { once: true });

      child.once('error', (err) => {
        clearTimeout(timer);
        this.lifetime.signal.removeEventListener('abort', onAbort);
        reject(err);
      });

      child.once('exit', (code, signal) => {
        clearTimeout(timer);
        this.lifetime.signal.removeEventListener('abort', onAbort);
        if (code === 0) {
          resolve();
          return;
        }
        reject(
          new Error(
            `openlist admin set failed (${signal || `exit ${String(code)}`}).${output ? `\n${output}` : ''}`,
          ),
        );
      });
    });
  }

  private async authenticateAdmin(port: number): Promise<string> {
    const loginUrl = this.endpointUrl(port, '/api/auth/login');
    const response = await fetch(loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        username: 'admin',
        password: this.adminSecret,
      }),
      signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(10_000)]),
    });

    if (!response.ok) {
      throw new Error(`OpenList /api/auth/login HTTP error (${response.status}).`);
    }

    const body = (await response.json()) as OpenListApiEnvelope<{ readonly token?: string } | null>;
    if (body.code !== 200 || !body.data?.token) {
      throw new Error(`OpenList /api/auth/login failed (${body.code}): ${body.message || 'missing token'}`);
    }

    this.adminToken = body.data.token;
    this.tokenIssuedAt = Date.now();
    return this.adminToken;
  }

  private async fetchPublicVersion(port: number): Promise<string> {
    try {
      const res = await fetch(this.endpointUrl(port, '/api/public/settings'), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(5_000)]),
      });
      if (res.ok) {
        const body = (await res.json()) as OpenListApiEnvelope<Record<string, unknown> | null>;
        if (body.code === 200 && body.data && typeof body.data.version === 'string' && body.data.version.trim()) {
          return body.data.version.trim();
        }
      }
    } catch {
      // Fallback version string if settings endpoint briefly raced.
    }
    return 'v4.2.10';
  }

  private async start(): Promise<OpenListServerInfo> {
    await mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    await mkdir(this.defaultFilesDir, { recursive: true });
    await mkdir(path.join(this.dataDir, 'log'), { recursive: true });
    await mkdir(path.join(this.dataDir, 'temp'), { recursive: true });
    this.lifetime.signal.throwIfAborted();

    const binaryPath = this.resolveBinaryPath();
    if (!existsSync(binaryPath)) {
      throw new Error(
        `OpenList Go binary not found at ${binaryPath}. Run "pnpm run build:backend" first.`,
      );
    }

    const port = await selectAvailablePort(this.options.preferredPort ?? 0);
    this.lifetime.signal.throwIfAborted();

    const { secret } = await this.loadOrCreateAdminSecret();
    this.adminSecret = secret;
    await this.writeLoopbackConfig(port);
    this.lifetime.signal.throwIfAborted();

    // Bootstrap or synchronize the per-profile local admin credential in SQLite before starting server.
    await this.runAdminSet(binaryPath, secret);
    this.lifetime.signal.throwIfAborted();

    const child = spawn(binaryPath, buildOpenListServerArgs(this.dataDir), {
      cwd: this.dataDir,
      stdio: 'pipe',
      windowsHide: true,
      env: buildOpenListBackendEnv(),
    });
    this.child = child;

    let recentOutput = '';
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      recentOutput = `${recentOutput}${text}`.slice(-3000);
      process.stderr.write(text);
    });
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      recentOutput = `${recentOutput}${text}`.slice(-3000);
    });

    const processExitController = new AbortController();
    let exitError: Error | null = null;

    child.once('error', (err) => {
      exitError = err;
      processExitController.abort();
    });
    child.once('exit', (code, signal) => {
      exitError = new Error(
        `OpenList server exited unexpectedly (${signal || `code ${String(code)}`}).${recentOutput ? `\n${recentOutput}` : ''}`,
      );
      processExitController.abort();
    });

    const bootSignal = AbortSignal.any([this.lifetime.signal, processExitController.signal]);
    const pingUrl = this.endpointUrl(port, '/ping');
    try {
      await waitForOpenListPing(pingUrl, bootSignal, this.startupTimeoutMs);
    } catch (err) {
      if (exitError) {
        throw exitError;
      }
      throw err;
    }

    await this.authenticateAdmin(port);
    const version = await this.fetchPublicVersion(port);

    const info: OpenListServerInfo = {
      baseUrl: `http://127.0.0.1:${port}${this.siteUrlPrefix}`,
      guiPath: this.siteUrlPrefix ? `${this.siteUrlPrefix}/` : '/',
      port,
      dataDir: this.dataDir,
      defaultFilesDir: this.defaultFilesDir,
      dbPath: this.dbPath,
      version,
      status: 'ready',
    };
    this.activeInfo = info;

    if (this.autoMountDefaultLocal) {
      await this.ensureDefaultLocalMount(port);
    }

    return info;
  }

  private async ensureDefaultLocalMount(port: number): Promise<void> {
    const storages = await this.fetchStoragesRaw(port);
    if (storages.length > 0) {
      return;
    }
    await this.createLocalStorageDirect(port, {
      mountPath: '/local-files',
      rootFolderPath: this.defaultFilesDir,
      remark: 'Default local folder inside OpenList profile',
    });
  }

  private async ensureAdminToken(port: number, forceRefresh = false): Promise<string> {
    const tokenAgeMs = Date.now() - this.tokenIssuedAt;
    if (!forceRefresh && this.adminToken && tokenAgeMs < 12 * 60 * 60 * 1000) {
      return this.adminToken;
    }
    return this.authenticateAdmin(port);
  }

  private async requestApiEnvelope<T>(
    port: number,
    apiPath: string,
    init: {
      readonly method?: string;
      readonly body?: unknown;
      readonly query?: Record<string, string | number | boolean | undefined>;
      readonly timeoutMs?: number;
      readonly retryOn401?: boolean;
    } = {},
  ): Promise<OpenListApiEnvelope<T>> {
    const token = await this.ensureAdminToken(port);
    const url = new URL(this.endpointUrl(port, apiPath));
    if (init.query) {
      for (const [key, value] of Object.entries(init.query)) {
        if (value !== undefined && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers = new Headers({
      Authorization: token,
      Accept: 'application/json',
    });
    const method = init.method ?? 'GET';
    let bodyText: string | undefined;
    if (init.body !== undefined) {
      headers.set('Content-Type', 'application/json');
      bodyText = JSON.stringify(init.body);
    }

    const response = await fetch(url, {
      method,
      headers,
      ...(bodyText !== undefined ? { body: bodyText } : {}),
      signal: AbortSignal.any([
        this.lifetime.signal,
        AbortSignal.timeout(init.timeoutMs ?? 15_000),
      ]),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(
        `OpenList API ${method} ${apiPath} HTTP ${response.status}: ${errorText.trim() || response.statusText}`,
      );
    }

    const envelope = (await response.json()) as OpenListApiEnvelope<T>;
    if (envelope.code === 401 && init.retryOn401 !== false) {
      await this.ensureAdminToken(port, true);
      return this.requestApiEnvelope<T>(port, apiPath, {
        ...init,
        retryOn401: false,
      });
    }
    return envelope;
  }

  private async fetchStoragesRaw(port: number): Promise<readonly OpenListRawStorage[]> {
    const envelope = await this.requestApiEnvelope<{
      readonly content?: readonly OpenListRawStorage[] | null;
      readonly total?: number;
    }>(port, '/api/admin/storage/list', {
      method: 'GET',
      query: { page: 1, per_page: 200 },
    });
    if (envelope.code !== 200) {
      throw new Error(`OpenList /api/admin/storage/list failed (${envelope.code}): ${envelope.message}`);
    }
    return Array.isArray(envelope.data?.content) ? envelope.data.content : [];
  }

  private async createLocalStorageDirect(
    port: number,
    input: {
      readonly mountPath: string;
      readonly rootFolderPath: string;
      readonly remark?: string;
    },
  ): Promise<number> {
    const normalizedMount = sanitizeVirtualPath(input.mountPath);
    if (normalizedMount === '/') {
      throw new Error('OPENLIST_INVALID_MOUNT_PATH');
    }
    const addition = JSON.stringify({
      root_folder_path: path.resolve(input.rootFolderPath),
      thumbnail: false,
      thumb_cache_folder: '',
      show_hidden: true,
      mkdir_perm: '777',
    });

    const envelope = await this.requestApiEnvelope<{ readonly id?: number }>(
      port,
      '/api/admin/storage/create',
      {
        method: 'POST',
        body: {
          mount_path: normalizedMount,
          order: 0,
          driver: 'Local',
          cache_expiration: 30,
          remark: input.remark ?? '',
          web_proxy: false,
          webdav_policy: 'native_proxy',
          order_by: 'name',
          order_direction: 'asc',
          extract_folder: '',
          addition,
        },
      },
    );
    if (envelope.code !== 200 || typeof envelope.data?.id !== 'number') {
      throw new Error(`OpenList /api/admin/storage/create failed (${envelope.code}): ${envelope.message}`);
    }
    return envelope.data.id;
  }

  async waitForReady(): Promise<OpenListServerInfo> {
    return this.ready;
  }

  async ping(): Promise<boolean> {
    const info = await this.ready;
    const res = await fetch(this.endpointUrl(info.port, '/ping'), {
      method: 'GET',
      signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(5_000)]),
    });
    return res.status === 200 && (await res.text()).trim() === 'pong';
  }

  async loginWithProfileAdmin(): Promise<string> {
    const info = await this.ready;
    return this.authenticateAdmin(info.port);
  }

  async listMounts(): Promise<readonly OpenListMountSummary[]> {
    const info = await this.ready;
    const raw = await this.fetchStoragesRaw(info.port);
    return raw.map(toSanitizedMountSummary);
  }

  async createLocalMount(input: {
    readonly mountPath: string;
    readonly rootFolderPath: string;
    readonly remark?: string;
  }): Promise<number> {
    const info = await this.ready;
    return this.createLocalStorageDirect(info.port, input);
  }

  async listFiles(
    virtualPath: string,
    options: {
      readonly page?: number;
      readonly perPage?: number;
      readonly refresh?: boolean;
    } = {},
  ): Promise<OpenListFsListResult> {
    const info = await this.ready;
    const cleanPath = sanitizeVirtualPath(virtualPath);
    const page = options.page ?? 1;
    const perPage = options.perPage ?? 100;
    const refresh = options.refresh === true;

    const envelope = await this.requestApiEnvelope<{
      readonly content?: readonly OpenListFsObject[] | null;
      readonly total?: number;
      readonly provider?: string;
      readonly write?: boolean;
    }>(info.port, '/api/fs/list', {
      method: 'POST',
      body: {
        path: cleanPath,
        password: '',
        page,
        per_page: perPage,
        refresh,
      },
    });

    if (envelope.code !== 200) {
      if (envelope.code === 404 || /not found|no such/iu.test(envelope.message)) {
        throw new Error('OPENLIST_PATH_NOT_FOUND');
      }
      throw new Error(`OpenList /api/fs/list failed (${envelope.code}): ${envelope.message}`);
    }

    const rawItems = Array.isArray(envelope.data?.content) ? envelope.data.content : [];
    const items: OpenListFileItem[] = rawItems.map((obj) => ({
      name: obj.name,
      path: joinVirtualPath(cleanPath, obj.name),
      size: typeof obj.size === 'number' ? obj.size : 0,
      isDir: obj.is_dir === true,
      modified: obj.modified || '',
      created: obj.created || '',
      type: typeof obj.type === 'number' ? obj.type : 0,
    }));

    return {
      path: cleanPath,
      provider: envelope.data?.provider || 'unknown',
      total: typeof envelope.data?.total === 'number' ? envelope.data.total : items.length,
      write: envelope.data?.write === true,
      items,
    };
  }

  async getFileInfo(virtualPath: string): Promise<OpenListFileDetail> {
    const info = await this.ready;
    const cleanPath = sanitizeVirtualPath(virtualPath);
    const envelope = await this.requestApiEnvelope<
      OpenListFsObject & {
        readonly raw_url?: string;
        readonly provider?: string;
        readonly readme?: string;
      }
    >(info.port, '/api/fs/get', {
      method: 'POST',
      body: {
        path: cleanPath,
        password: '',
      },
    });

    if (envelope.code !== 200 || !envelope.data) {
      if (envelope.code === 404 || /not found|no such/iu.test(envelope.message)) {
        throw new Error('OPENLIST_PATH_NOT_FOUND');
      }
      if (envelope.code === 403) {
        throw new Error('OPENLIST_ACCESS_DENIED');
      }
      throw new Error(`OpenList /api/fs/get failed (${envelope.code}): ${envelope.message}`);
    }

    const obj = envelope.data;
    return {
      name: obj.name || path.posix.basename(cleanPath),
      path: cleanPath,
      size: typeof obj.size === 'number' ? obj.size : 0,
      isDir: obj.is_dir === true,
      modified: obj.modified || '',
      created: obj.created || '',
      type: typeof obj.type === 'number' ? obj.type : 0,
      rawUrl: typeof obj.raw_url === 'string' ? obj.raw_url : '',
      provider: typeof obj.provider === 'string' && obj.provider ? obj.provider : 'unknown',
      sign: typeof obj.sign === 'string' ? obj.sign : '',
      readme: typeof obj.readme === 'string' ? obj.readme : '',
    };
  }

  async getStorageSnapshot(activePath = '/'): Promise<OpenListStorageSnapshot> {
    const info = await this.ready;
    let cleanPath = '/';
    try {
      cleanPath = sanitizeVirtualPath(activePath, { allowUndefined: true });
    } catch {
      cleanPath = '/';
    }

    const mounts = await this.listMounts();
    let activeListing: OpenListFsListResult = {
      path: cleanPath,
      provider: 'unknown',
      total: 0,
      write: false,
      items: [],
    };
    let listingError: string | null = null;

    try {
      activeListing = await this.listFiles(cleanPath, { page: 1, perPage: 100 });
    } catch (error) {
      listingError = error instanceof Error ? error.message : 'Unable to list files at path.';
      if (cleanPath !== '/') {
        try {
          activeListing = await this.listFiles('/', { page: 1, perPage: 100 });
          cleanPath = '/';
        } catch {
          // Keep original listing error.
        }
      }
    }

    return {
      capturedAt: new Date().toISOString(),
      version: info.version,
      dataDir: info.dataDir,
      defaultFilesDir: info.defaultFilesDir,
      port: info.port,
      activePath: cleanPath,
      mounts,
      activeListing,
      listingError,
    };
  }

  async proxyRequest(
    pathname: string,
    search: string,
    request: Request,
    rendererOrigin: string,
  ): Promise<Response> {
    try {
      validateOpenListProxyPath(pathname, this.siteUrlPrefix);
    } catch {
      return Response.json(
        { error: 'Invalid OpenList storage path.' },
        { status: 403 },
      );
    }

    const info = await this.ready;
    const signal = AbortSignal.any([request.signal, this.lifetime.signal]);
    signal.throwIfAborted();

    const targetUrl = new URL(`http://127.0.0.1:${info.port}`);
    targetUrl.pathname = pathname;
    targetUrl.search = search;

    const renderer = new URL(rendererOrigin);
    const headers = new Headers();
    request.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (STRIPPED_REQUEST_HEADERS.has(lower) || lower.startsWith('sec-fetch-')) {
        return;
      }
      headers.set(key, value);
    });

    headers.set('X-Forwarded-Proto', renderer.protocol.replace(':', ''));
    headers.set('X-Forwarded-Host', renderer.host);

    // Inject the host-managed loopback admin JWT when the browser sends no Authorization header
    // so OpenList works immediately without a login wall or leaking credentials into renderer JS.
    const existingAuth = headers.get('authorization')?.trim() || '';
    if (!existingAuth) {
      const token = await this.ensureAdminToken(info.port);
      headers.set('Authorization', token);
    }

    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      ...(hasBody ? { body: request.body, duplex: 'half' } : {}),
      signal,
      redirect: 'manual',
    } as RequestInit);

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (STRIPPED_RESPONSE_HEADERS.has(lower) || lower === 'set-cookie') {
        return;
      }
      if (lower === 'location') {
        const rewritten = value.replace(
          new RegExp(`^http://127\\.0\\.0\\.1:${info.port}(?=/|$)`, 'iu'),
          renderer.origin,
        );
        responseHeaders.set(key, rewritten);
        return;
      }
      responseHeaders.append(key, value);
    });
    responseHeaders.set('x-content-type-options', 'nosniff');

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  stop(): void {
    if (!this.lifetime.signal.aborted) {
      this.lifetime.abort();
    }
    this.activeInfo = undefined;
    this.adminToken = '';
    this.tokenIssuedAt = 0;
    const child = this.child;
    this.child = undefined;
    if (child && !child.killed && child.exitCode === null) {
      if (process.platform === 'win32' && child.pid) {
        try {
          child.kill();
        } catch {
          // Fall through to taskkill check.
        }
      } else {
        child.kill('SIGTERM');
      }
    }
  }

  async stopAsync(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    const child = this.child;
    if (!this.lifetime.signal.aborted) {
      this.lifetime.abort();
    }
    this.activeInfo = undefined;
    this.adminToken = '';
    this.tokenIssuedAt = 0;
    this.child = undefined;

    if (!child || child.exitCode !== null) {
      return;
    }

    const stopTask = (async (): Promise<void> => {
      const waitForExit = (timeoutMs: number): Promise<boolean> =>
        new Promise<boolean>((resolve) => {
          if (child.exitCode !== null) {
            resolve(true);
            return;
          }
          const timer = setTimeout(() => {
            child.off('exit', onExit);
            resolve(child.exitCode !== null);
          }, timeoutMs);
          const onExit = (): void => {
            clearTimeout(timer);
            resolve(true);
          };
          child.once('exit', onExit);
        });

      try {
        child.kill(process.platform === 'win32' ? undefined : 'SIGTERM');
      } catch {
        // Ignore kill errors if process already exited.
      }

      const exited = await waitForExit(3_000);
      if (!exited && child.exitCode === null) {
        if (process.platform === 'win32' && child.pid) {
          spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
        } else {
          try {
            child.kill('SIGKILL');
          } catch {
            // Process already exited.
          }
        }
        await waitForExit(2_000);
      }
    })();

    this.stopPromise = stopTask;
    return stopTask;
  }
}
