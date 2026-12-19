import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const forceRebuild = process.argv.includes('--force');
const forceFrontend = process.argv.includes('--force-frontend');
const exeName = process.platform === 'win32' ? 'openlist.exe' : 'openlist';
const outDir = path.join(appRoot, 'dist-electron', 'bin');
const outBinary = path.join(outDir, exeName);
const publicDistDir = path.join(appRoot, 'public', 'dist');
const publicIndexHtml = path.join(publicDistDir, 'index.html');
const publicVersionFile = path.join(publicDistDir, 'VERSION');

const FRONTEND_REPO = process.env.FRONTEND_REPO || 'OpenListTeam/OpenList-Frontend';
const FALLBACK_FRONTEND_VERSION = 'v4.2.10';
const FALLBACK_FRONTEND_URL = `https://github.com/${FRONTEND_REPO}/releases/download/${FALLBACK_FRONTEND_VERSION}/openlist-frontend-dist-${FALLBACK_FRONTEND_VERSION}.tar.gz`;
const FRONTEND_DIST_PATTERN = /openlist-frontend-dist-v[0-9][^/]*\.tar\.gz$/u;

function resolveGoExecutable() {
  if (process.env.GO_BIN && existsSync(process.env.GO_BIN)) {
    return process.env.GO_BIN;
  }
  if (process.platform === 'win32') {
    const standardPath = 'C:\\Program Files\\Go\\bin\\go.exe';
    if (existsSync(standardPath)) {
      return standardPath;
    }
  }
  return 'go';
}

function resolveWindowsGccDir() {
  if (process.platform !== 'win32') {
    return null;
  }
  if (process.env.CC && existsSync(process.env.CC)) {
    return path.dirname(process.env.CC);
  }
  const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const entry of pathEntries) {
    if (existsSync(path.join(entry, 'gcc.exe'))) {
      return entry;
    }
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    'D:\\tools\\w64devkit\\bin',
    path.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
    'C:\\msys64\\mingw64\\bin',
    'C:\\msys64\\ucrt64\\bin',
    'C:\\mingw64\\bin',
    'C:\\TDM-GCC-64\\bin',
  ];
  const wingetPackages = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  if (existsSync(wingetPackages)) {
    for (const entry of readdirSync(wingetPackages, { withFileTypes: true })) {
      if (entry.isDirectory() && /winlibs|mingw|gcc/iu.test(entry.name)) {
        candidates.unshift(
          path.join(wingetPackages, entry.name, 'mingw64', 'bin'),
          path.join(wingetPackages, entry.name, 'mingw32', 'bin'),
        );
      }
    }
  }
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'gcc.exe'))) {
      return dir;
    }
  }
  return null;
}

function resolveGitCommit() {
  const res = spawnSync('git', ['log', '--pretty=format:%h', '-1'], {
    cwd: appRoot,
    encoding: 'utf8',
    windowsHide: true,
  });
  return res.status === 0 && res.stdout.trim() ? res.stdout.trim() : 'nimi';
}

function latestMtimeMs(targetPath, matcher = null) {
  if (!existsSync(targetPath)) {
    return 0;
  }
  const stat = statSync(targetPath);
  if (!stat.isDirectory()) {
    return stat.mtimeMs;
  }
  let latest = stat.mtimeMs;
  for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
    if (
      entry.name === 'node_modules'
      || entry.name === '.git'
      || entry.name === 'dist'
      || entry.name === 'dist-electron'
      || entry.name === 'dist-electron-package'
    ) {
      continue;
    }
    const child = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      latest = Math.max(latest, latestMtimeMs(child, matcher));
    } else if (!matcher || matcher(entry.name)) {
      latest = Math.max(latest, statSync(child).mtimeMs);
    }
  }
  return latest;
}

async function resolveOfficialFrontendRelease() {
  const headers = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'nimi-openlist-builder',
    ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
  };
  try {
    const res = await fetch(`https://api.github.com/repos/${FRONTEND_REPO}/releases/latest`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const json = await res.json();
      const assets = Array.isArray(json?.assets) ? json.assets : [];
      const matches = assets
        .map((a) => (typeof a?.browser_download_url === 'string' ? a.browser_download_url : ''))
        .filter((url) => FRONTEND_DIST_PATTERN.test(url));
      if (matches.length === 1) {
        const tag = typeof json?.tag_name === 'string' && json.tag_name.trim()
          ? json.tag_name.trim()
          : FALLBACK_FRONTEND_VERSION;
        return { version: tag, url: matches[0] };
      }
    }
  } catch {
    // Fall back to the verified pinned official OpenList-Frontend release tarball.
  }
  return { version: FALLBACK_FRONTEND_VERSION, url: FALLBACK_FRONTEND_URL };
}

function cleanPublicDistPreservingReadme() {
  mkdirSync(publicDistDir, { recursive: true });
  for (const entry of readdirSync(publicDistDir, { withFileTypes: true })) {
    if (entry.name === 'README.md') {
      continue;
    }
    rmSync(path.join(publicDistDir, entry.name), { recursive: true, force: true });
  }
}

async function ensureOfficialFrontendCached() {
  if (!forceFrontend && existsSync(publicIndexHtml)) {
    return;
  }

  const release = await resolveOfficialFrontendRelease();
  process.stdout.write(`[openlist] Fetching official OpenList-Frontend (${release.version}) from ${release.url}...\n`);

  const tempDir = path.join(appRoot, '.nimi', 'local', 'build');
  mkdirSync(tempDir, { recursive: true });
  const tempTarPath = path.join(tempDir, `openlist-frontend-${Date.now()}.tar.gz`);

  try {
    const res = await fetch(release.url, {
      headers: {
        'User-Agent': 'nimi-openlist-builder',
        ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      throw new Error(`Failed to download OpenList-Frontend tarball (${res.status} ${res.statusText}).`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    writeFileSync(tempTarPath, buffer);

    cleanPublicDistPreservingReadme();
    const extractResult = spawnSync('tar', ['-xzf', tempTarPath, '-C', publicDistDir], {
      cwd: appRoot,
      stdio: 'inherit',
      windowsHide: true,
    });
    if (extractResult.status !== 0) {
      throw extractResult.error || new Error(`Failed to extract OpenList-Frontend tarball (exit ${String(extractResult.status)}).`);
    }
    if (!existsSync(publicIndexHtml)) {
      throw new Error(`Extracted OpenList-Frontend tarball did not produce ${publicIndexHtml}.`);
    }
    if (!existsSync(publicVersionFile)) {
      writeFileSync(publicVersionFile, `${release.version}\n`, 'utf8');
    }
    process.stdout.write(`[openlist] Cached official OpenList-Frontend (${release.version}) in public/dist/\n`);
  } finally {
    rmSync(tempTarPath, { force: true });
  }
}

function readCachedFrontendVersion() {
  if (existsSync(publicVersionFile)) {
    const raw = readFileSync(publicVersionFile, 'utf8').trim();
    if (raw) {
      return raw.startsWith('v') ? raw : `v${raw}`;
    }
  }
  return FALLBACK_FRONTEND_VERSION;
}

await ensureOfficialFrontendCached();

const isGoSource = (name) => name.endsWith('.go') || name === 'go.mod' || name === 'go.sum';

if (!forceRebuild && existsSync(outBinary)) {
  const binaryMtime = statSync(outBinary).mtimeMs;
  const sourceMtime = Math.max(
    latestMtimeMs(path.join(appRoot, 'main.go'), isGoSource),
    latestMtimeMs(path.join(appRoot, 'go.mod'), isGoSource),
    latestMtimeMs(path.join(appRoot, 'go.sum'), isGoSource),
    latestMtimeMs(path.join(appRoot, 'cmd'), isGoSource),
    latestMtimeMs(path.join(appRoot, 'drivers'), isGoSource),
    latestMtimeMs(path.join(appRoot, 'internal'), isGoSource),
    latestMtimeMs(path.join(appRoot, 'pkg'), isGoSource),
    latestMtimeMs(path.join(appRoot, 'server'), isGoSource),
    latestMtimeMs(path.join(appRoot, 'public')),
  );
  if (binaryMtime >= sourceMtime) {
    process.stdout.write(`[openlist] Go backend binary up-to-date: ${outBinary}\n`);
    process.exit(0);
  }
}

mkdirSync(outDir, { recursive: true });
const pkg = JSON.parse(readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
const appVersion = typeof pkg.version === 'string' && pkg.version ? `v${pkg.version.replace(/^v/u, '')}` : FALLBACK_FRONTEND_VERSION;
const webVersion = readCachedFrontendVersion();
const gitCommit = resolveGitCommit();
const builtAt = new Date().toISOString();
const goBin = resolveGoExecutable();
const useCgo = process.env.OPENLIST_USE_CGO === '1';
const gccDir = useCgo ? resolveWindowsGccDir() : null;

if (useCgo && process.platform === 'win32' && !gccDir) {
  throw new Error('OPENLIST_USE_CGO=1 requested, but gcc.exe was not found on PATH, w64devkit, or WinGet WinLibs.');
}

const env = {
  ...process.env,
  CGO_ENABLED: useCgo ? '1' : '0',
  GOTOOLCHAIN: process.env.GOTOOLCHAIN || 'auto',
  ...(gccDir
    ? {
        PATH: `${gccDir}${path.delimiter}${process.env.PATH || ''}`,
        CC: path.join(gccDir, 'gcc.exe'),
      }
    : {}),
};

const ldflags = [
  '-w',
  '-s',
  `-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.BuiltAt=${builtAt}'`,
  `-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.GitAuthor=The OpenList Projects Contributors <noreply@oplist.org>'`,
  `-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.GitCommit=${gitCommit}'`,
  `-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.Version=${appVersion}'`,
  `-X 'github.com/OpenListTeam/OpenList/v4/internal/conf.WebVersion=${webVersion}'`,
].join(' ');

process.stdout.write(
  `[openlist] Building real OpenList Go binary (${exeName}, CGO_ENABLED=${env.CGO_ENABLED}, frontend ${webVersion})...\n`,
);
const buildResult = spawnSync(
  goBin,
  [
    'build',
    '-trimpath',
    '-tags', 'jsoniter',
    '-ldflags', ldflags,
    '-o', outBinary,
    '.',
  ],
  {
    cwd: appRoot,
    env,
    stdio: 'inherit',
    windowsHide: true,
  },
);

if (buildResult.status !== 0) {
  throw buildResult.error || new Error(`OpenList Go backend build failed with exit code ${String(buildResult.status)}`);
}

process.stdout.write(`[openlist] Built OpenList Go binary: ${outBinary}\n`);
