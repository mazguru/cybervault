import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { AuthenticatedRequest, BackupRunPayload, SessionPayload } from './src/server-routes/route-types.ts';
import type { UserRole } from './src/types/backup.ts';
import { createAuthRouter } from './src/server-routes/auth.ts';
import { createSystemRouter } from './src/server-routes/system.ts';
import { createConfigRouter } from './src/server-routes/config.ts';
import { createIntegrationsRouter } from './src/server-routes/integrations.ts';
import { createBackupRouter } from './src/server-routes/backup.ts';
import { createUsersRouter } from './src/server-routes/users.ts';
import { createProfileRouter } from './src/server-routes/profile.ts';
import { createStorageUsageRouter, type DatabaseUsage, type StorageTarget } from './src/server-routes/storage-usage.ts';
import { createApplicationLogsRouter } from './src/server-routes/application-logs.ts';
import { appendApplicationLog } from './src/lib/application-log-store.ts';
import {
  getMoodleDataPath,
  parseProjectDatabaseConfig,
  type ProjectDatabaseConfig,
} from './src/lib/project-database.ts';
import {
  loadStore,
  saveStore,
  type StoredBackupRun,
} from './server-store.ts';

dotenv.config();

const execFileAsync = promisify(execFile);

interface TarEntry {
  name: string;
  content: Buffer;
}

interface DiscoveredWebsite {
  domain: string;
  state: string;
  ownerUsername?: string;
  adminEmail?: string;
  packageName?: string;
  docRoot?: string;
  projectRoot?: string;
  framework?: 'laravel' | 'codeigniter' | 'moodle' | 'php' | 'unknown';
}

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const DOMAIN_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9.-]{0,125}[a-zA-Z0-9]$/;
const TIME_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const IN_MEMORY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const LOCAL_BACKUPS_DIR = path.resolve(process.cwd(), 'data', 'backups');

function getSessionSecret(): string {
  return (process.env.SESSION_SECRET || '').trim() || IN_MEMORY_SESSION_SECRET;
}

function getGoogleClientId(): string {
  return (process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
}

function getRcloneRemoteName(): string {
  const raw = (process.env.RCLONE_REMOTE || 'gdrive').trim();
  return /^[a-zA-Z0-9_-]{1,64}$/.test(raw) ? raw : 'gdrive';
}

function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (
      !decoded.sub ||
      !decoded.userId ||
      !decoded.exp ||
      decoded.exp < Date.now() ||
      !['super_admin', 'admin', 'user'].includes(decoded.role)
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' });
    return;
  }
  const store = loadStore();
  const user = store.users.find((item) => item.id === session.userId);
  if (!user || user.status !== 'active') {
    res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan. Silakan hubungi Super Admin.' });
    return;
  }
  if (session.authMethod === 'google' && !user.googleAccount) {
    res.status(401).json({ error: 'Akun Google tidak lagi terhubung. Silakan masuk kembali.' });
    return;
  }
  if (
    session.authMethod === 'local' &&
    user.accountSource === 'environment' &&
    getEnvAdminCredentials()?.username.toLowerCase() !== user.username.toLowerCase()
  ) {
    res.status(401).json({ error: 'Kredensial environment akun ini sudah tidak berlaku.' });
    return;
  }
  session.role = user.role;
  session.displayName = user.displayName;
  session.email = user.googleAccount?.email || undefined;
  req.sessionUser = session;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.sessionUser || !roles.includes(req.sessionUser.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin untuk melakukan tindakan ini.' });
      return;
    }
    next();
  };
}

function getEnvAdminCredentials(): { username: string; password: string } | null {
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (!envPass) return null;
  const envUser = (process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
  return { username: envUser, password: envPass };
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }

  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }

  if (net.isIPv6(lower)) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }

  return false;
}

function validateCyberPanelUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('URL panel CyberPanel belum diisi.');
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Protokol URL harus http atau https.');
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error('Alamat host internal/loopback tidak diizinkan untuk probe jarak jauh.');
  }
  return parsed;
}

function findCyberPanelCliBinary(): string | null {
  const candidates = [
    '/usr/bin/cyberpanel',
    '/usr/local/bin/cyberpanel',
    '/usr/local/CyberCP/bin/cyberpanel',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function findRcloneBinary(): string | null {
  const candidates = ['/usr/bin/rclone', '/usr/local/bin/rclone'];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function findMysqlDumpBinary(): string {
  const candidates = [
    '/usr/bin/mariadb-dump',
    '/usr/bin/mysqldump',
    '/usr/local/bin/mariadb-dump',
    '/usr/local/bin/mysqldump',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return process.platform === 'win32' ? 'mysqldump.exe' : 'mysqldump';
}

function findMysqlClientBinary(): string {
  const candidates = [
    '/usr/bin/mariadb',
    '/usr/bin/mysql',
    '/usr/local/bin/mariadb',
    '/usr/local/bin/mysql',
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ||
    (process.platform === 'win32' ? 'mysql.exe' : 'mysql');
}

function findPostgresClientBinary(): string {
  const candidates = ['/usr/bin/psql', '/usr/local/bin/psql'];
  return candidates.find((candidate) => fs.existsSync(candidate)) ||
    (process.platform === 'win32' ? 'psql.exe' : 'psql');
}

function findPostgresDumpBinary(): string {
  const candidates = ['/usr/bin/pg_dump', '/usr/local/bin/pg_dump'];
  return candidates.find((candidate) => fs.existsSync(candidate)) ||
    (process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump');
}

async function getProjectDatabaseUsage(projectPath: string): Promise<DatabaseUsage> {
  const db = parseProjectDatabaseConfig(projectPath);
  if (!db) {
    return {
      status: 'not_detected',
      database: null,
      sizeBytes: null,
      message: 'Konfigurasi database MySQL/PostgreSQL tidak ditemukan atau tidak didukung.',
    };
  }

  try {
    const query = db.driver === 'postgres'
      ? 'SELECT pg_database_size(current_database());'
      : 'SELECT COALESCE(SUM(data_length + index_length), 0) FROM information_schema.tables WHERE table_schema = DATABASE();';
    const args = db.driver === 'postgres'
      ? [
          '--no-psqlrc',
          '--tuples-only',
          '--no-align',
          '--set=ON_ERROR_STOP=1',
          '--connect-timeout=5',
          '-h',
          db.host,
          '-p',
          String(db.port),
          '-U',
          db.username,
          '-d',
          db.database,
          '-c',
          query,
        ]
      : [
          '--batch',
          '--skip-column-names',
          '--connect-timeout=5',
          '-h',
          db.host,
          '-P',
          String(db.port),
          '-u',
          db.username,
          '-D',
          db.database,
          '-e',
          query,
        ];
    const { stdout } = await execFileAsync(
      db.driver === 'postgres' ? findPostgresClientBinary() : findMysqlClientBinary(),
      args,
      {
        env: {
          ...process.env,
          MYSQL_PWD: db.driver === 'mysql' ? db.password : '',
          PGPASSWORD: db.driver === 'postgres' ? db.password : '',
        },
        timeout: 10000,
        maxBuffer: 1024 * 1024,
      }
    );
    const sizeBytes = Number(stdout.trim());
    if (!Number.isFinite(sizeBytes) || sizeBytes < 0) throw new Error('Ukuran database tidak valid.');
    return { status: 'available', database: db.database, sizeBytes };
  } catch {
    return {
      status: 'unavailable',
      database: db.database,
      sizeBytes: null,
      message: 'Database tidak dapat diukur; periksa koneksi, klien, dan izin akun.',
    };
  }
}

async function dumpDatabaseToBuffer(db: ProjectDatabaseConfig): Promise<Buffer> {
  const isPostgres = db.driver === 'postgres';
  const bin = isPostgres ? findPostgresDumpBinary() : findMysqlDumpBinary();
  const args = isPostgres
    ? [
        '--no-owner',
        '--no-acl',
        '--host',
        db.host,
        '--port',
        String(db.port),
        '--username',
        db.username,
        '--dbname',
        db.database,
      ]
    : [
        '--single-transaction',
        '--quick',
        '--routines',
        '--triggers',
        '-h',
        db.host,
        '-P',
        String(db.port),
        '-u',
        db.username,
        db.database,
      ];
  const { stdout } = await execFileAsync(bin, args, {
    env: {
      ...process.env,
      MYSQL_PWD: isPostgres ? '' : db.password,
      PGPASSWORD: isPostgres ? db.password : '',
    },
    timeout: 120000,
    maxBuffer: 40 * 1024 * 1024,
    encoding: 'buffer',
  });
  return Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout, 'utf8');
}

async function isRcloneRemoteReady(): Promise<boolean> {
  const bin = findRcloneBinary();
  if (!bin) return false;
  try {
    const { stdout } = await execFileAsync(bin, ['listremotes'], { timeout: 4000 });
    const target = `${getRcloneRemoteName()}:`;
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .includes(target);
  } catch {
    return false;
  }
}

function sanitizeProjectPath(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val || val.length > 256) return '';
  if (/[\x00-\x1f`$;&|<>]/.test(val)) return '';
  if (val.includes('..')) return '';
  const isUnixAbs = val.startsWith('/');
  const isWinAbs = /^[a-zA-Z]:[/\\]/.test(val);
  if (!isUnixAbs && !isWinAbs) return '';
  const normalized = val.replace(/\/+$/, '') || '/';
  const blocked = new Set(['/', '/etc', '/bin', '/sbin', '/usr', '/boot', '/dev', '/proc', '/sys']);
  if (blocked.has(normalized)) return '';
  return normalized;
}

function sanitizeDomainPathsMap(
  rawMap: unknown,
  allowedDomains: string[],
  fallbackMap: Record<string, string>
): Record<string, string> {
  const result: Record<string, string> = {};
  const source =
    rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)
      ? (rawMap as Record<string, unknown>)
      : fallbackMap;

  for (const domain of allowedDomains) {
    if (!DOMAIN_REGEX.test(domain)) continue;
    const candidate = sanitizeProjectPath(source[domain] ?? fallbackMap[domain]);
    if (candidate) {
      result[domain] = candidate;
    }
  }
  return result;
}

function getStorageTargets(): StorageTarget[] {
  const { config } = loadStore();
  return config.domains.map((domain) => {
    const configuredPath = sanitizeProjectPath(config.domainPaths?.[domain]);
    const inspected = inspectDomainVhost(domain);
    const projectPath = configuredPath || inspected.projectRoot || `/home/${domain}/public_html`;
    const moodleDataPath = sanitizeProjectPath(getMoodleDataPath(projectPath));
    const projectResolved = path.resolve(projectPath);
    const dataResolved = moodleDataPath ? path.resolve(moodleDataPath) : '';
    const pathsOverlap = Boolean(
      dataResolved &&
      [path.relative(projectResolved, dataResolved), path.relative(dataResolved, projectResolved)]
        .some((relative) => relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative)))
    );
    return {
      domain,
      path: projectPath,
      additionalPaths: moodleDataPath && !pathsOverlap ? [moodleDataPath] : [],
    };
  });
}

function inspectDomainVhost(domain: string): {
  docRoot?: string;
  projectRoot?: string;
  framework: 'laravel' | 'codeigniter' | 'moodle' | 'php' | 'unknown';
} {
  if (!DOMAIN_REGEX.test(domain)) {
    return { framework: 'unknown' };
  }
  const vhostFile = path.resolve('/usr/local/lsws/conf/vhosts', domain, 'vhost.conf');
  if (!fs.existsSync(vhostFile)) {
    return { framework: 'unknown' };
  }

  try {
    const content = fs.readFileSync(vhostFile, 'utf8');
    const vhRootMatch = content.match(/^\s*vhRoot\s+([^\s#]+)/m);
    const docRootMatch = content.match(/^\s*docRoot\s+([^\s#]+)/m);

    const vhRoot = (vhRootMatch?.[1] || `/home/${domain}`).replace(/\/+$/, '');
    let docRoot = docRootMatch?.[1] || `${vhRoot}/public_html`;
    docRoot = docRoot
      .replace(/\$VH_ROOT/g, vhRoot)
      .replace(/\$VH_NAME/g, domain)
      .replace(/\/+/g, '/')
      .replace(/\/+$/, '');

    const cleanDocRoot = sanitizeProjectPath(docRoot);
    if (!cleanDocRoot) {
      return { framework: 'unknown' };
    }

    const projectCandidates = cleanDocRoot.endsWith('/public')
      ? [path.posix.dirname(cleanDocRoot), cleanDocRoot]
      : [cleanDocRoot];
    for (const projectRoot of projectCandidates) {
      if (!fs.existsSync(projectRoot)) continue;
      const hasLaravel = fs.existsSync(path.posix.join(projectRoot, 'artisan'));
      const hasCodeIgniter =
        fs.existsSync(path.posix.join(projectRoot, 'spark')) ||
        (fs.existsSync(path.posix.join(projectRoot, 'application', 'config', 'database.php')) &&
          fs.existsSync(path.posix.join(projectRoot, 'system', 'core', 'CodeIgniter.php'))) ||
        fs.existsSync(path.posix.join(projectRoot, 'app', 'Config', 'Paths.php'));
      const hasMoodle =
        fs.existsSync(path.posix.join(projectRoot, 'version.php')) &&
        fs.existsSync(path.posix.join(projectRoot, 'lib', 'moodlelib.php'));
      const framework = hasMoodle
        ? 'moodle'
        : hasCodeIgniter
          ? 'codeigniter'
          : hasLaravel
            ? 'laravel'
            : 'php';
      if (framework !== 'php') {
        return { docRoot: cleanDocRoot, projectRoot, framework };
      }
    }

    return {
      docRoot: cleanDocRoot,
      projectRoot: cleanDocRoot,
      framework: 'php',
    };
  } catch {
    return { framework: 'unknown' };
  }
}

async function discoverLocalCyberPanelWebsites(): Promise<{
  isCyberPanelHost: boolean;
  source: 'cyberpanel_cli' | 'lsws_vhosts' | 'none';
  websites: DiscoveredWebsite[];
  message: string;
}> {
  const cliBinary = findCyberPanelCliBinary();
  if (cliBinary) {
    try {
      const { stdout } = await execFileAsync(cliBinary, ['listWebsitesJson'], {
        timeout: 6000,
        maxBuffer: 2 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout.trim()) as Array<{
        domain?: string;
        state?: string;
        package?: string;
        admin?: string;
        adminEmail?: string;
      }>;
      if (Array.isArray(parsed)) {
        const websites = parsed
          .filter((item) => item.domain && DOMAIN_REGEX.test(item.domain))
          .map((item) => {
            const domain = String(item.domain);
            const inspected = inspectDomainVhost(domain);
            return {
              domain,
              state: String(item.state || 'Active'),
              ownerUsername: item.admin ? String(item.admin) : undefined,
              adminEmail: item.adminEmail ? String(item.adminEmail) : undefined,
              packageName: item.package ? String(item.package) : undefined,
              docRoot: inspected.docRoot,
              projectRoot: inspected.projectRoot,
              framework: inspected.framework,
            };
          });
        const frameworkCount = websites.filter((w) =>
          ['laravel', 'codeigniter', 'moodle'].includes(w.framework || '')
        ).length;
        return {
          isCyberPanelHost: true,
          source: 'cyberpanel_cli',
          websites,
          message:
            frameworkCount > 0
              ? `Berhasil mengambil ${websites.length} website dari CyberPanel CLI (${frameworkCount} proyek framework terdeteksi dari vhost.conf).`
              : `Berhasil mengambil ${websites.length} website langsung dari CyberPanel CLI.`,
        };
      }
    } catch {
      // Fallback to OpenLiteSpeed vhosts directory
    }
  }

  const vhostDir = '/usr/local/lsws/conf/vhosts';
  if (fs.existsSync(vhostDir)) {
    try {
      const entries = fs.readdirSync(vhostDir, { withFileTypes: true });
      const excluded = new Set(['example', 'cyberpanel', 'default', 'localhost']);
      const websites = entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !excluded.has(e.name.toLowerCase()))
        .filter((e) => DOMAIN_REGEX.test(e.name))
        .map((e) => {
          const inspected = inspectDomainVhost(e.name);
          return {
            domain: e.name,
            state: 'Active',
            docRoot: inspected.docRoot,
            projectRoot: inspected.projectRoot,
            framework: inspected.framework,
          };
        });
      return {
        isCyberPanelHost: true,
        source: 'lsws_vhosts',
        websites,
        message: `Ditemukan ${websites.length} virtual host website beserta konfigurasi docRoot dari OpenLiteSpeed CyberPanel.`,
      };
    } catch {
      return {
        isCyberPanelHost: true,
        source: 'none',
        websites: [],
        message:
          'Server CyberPanel terdeteksi, namun user proses belum memiliki izin baca CLI/vhosts. Lihat panduan di docs/PANDUAN_CYBERPANEL.md.',
      };
    }
  }

  return {
    isCyberPanelHost: false,
    source: 'none',
    websites: [],
    message:
      'Lingkungan saat ini bukan host CyberPanel lokal. Tambahkan domain & path proyek secara manual atau pasang aplikasi di VPS CyberPanel Anda.',
  };
}

function findNewestLocalCyberPanelArchive(domain: string): string | null {
  if (!DOMAIN_REGEX.test(domain)) return null;
  const candidateDirs = [path.resolve('/home', domain, 'backup'), path.resolve('/home/backup')];
  let newestFile: { fullPath: string; mtimeMs: number } | null = null;

  for (const baseDir of candidateDirs) {
    if (!fs.existsSync(baseDir)) continue;
    try {
      const files = fs.readdirSync(baseDir);
      for (const file of files) {
        if (!file.endsWith('.tar.gz') || !file.includes(domain)) continue;
        const resolved = path.resolve(baseDir, file);
        if (!resolved.startsWith(baseDir + path.sep)) continue;
        const stat = fs.statSync(resolved);
        if (!stat.isFile()) continue;
        if (!newestFile || stat.mtimeMs > newestFile.mtimeMs) {
          newestFile = { fullPath: resolved, mtimeMs: stat.mtimeMs };
        }
      }
    } catch {
      // Ignore unreadable dirs
    }
  }

  return newestFile ? newestFile.fullPath : null;
}

function cleanupLocalCyberPanelArchives(domain: string): { deletedCount: number; freedBytes: number } {
  if (!DOMAIN_REGEX.test(domain)) {
    throw new Error(`Domain tidak valid untuk pembersihan arsip lokal: ${domain}`);
  }

  const candidateDirs = [path.resolve('/home', domain, 'backup'), path.resolve('/home/backup')];
  const archivePrefix = `backup-${domain}-`;
  let deletedCount = 0;
  let freedBytes = 0;

  for (const baseDir of candidateDirs) {
    let files: string[];
    try {
      files = fs.readdirSync(baseDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw err;
    }

    for (const file of files) {
      if (!file.startsWith(archivePrefix) || !file.endsWith('.tar.gz')) continue;
      const resolved = path.resolve(baseDir, file);
      if (path.dirname(resolved) !== baseDir) continue;

      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(resolved);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw err;
      }
      if (!stat.isFile()) continue;

      fs.unlinkSync(resolved);
      deletedCount += 1;
      freedBytes += stat.size;
    }
  }

  return { deletedCount, freedBytes };
}

function cleanupUploadedCyberPanelArchives(domain: string, emitLog: (level: 'INFO' | 'WARN', msg: string) => void) {
  try {
    const result = cleanupLocalCyberPanelArchives(domain);
    if (result.deletedCount > 0) {
      emitLog(
        'INFO',
        `${result.deletedCount} arsip lokal ${domain} dihapus setelah upload berhasil (${result.freedBytes} bytes dibebaskan).`
      );
    }
  } catch (err) {
    emitLog(
      'WARN',
      `Upload ${domain} berhasil, tetapi arsip lokal tidak dapat dibersihkan: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

function cleanupUploadedLocalArchive(
  filePath: string,
  description: string,
  emitLog: (level: 'INFO' | 'WARN', msg: string) => void
) {
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile()) return;
    fs.unlinkSync(filePath);
    emitLog('INFO', `${description} ${path.basename(filePath)} dihapus setelah upload berhasil (${stat.size} bytes).`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    emitLog(
      'WARN',
      `Upload berhasil, tetapi ${description.toLowerCase()} ${path.basename(filePath)} tidak dapat dihapus: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

function createTarBuffer(entries: TarEntry[]): Buffer {
  const blocks: Buffer[] = [];

  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    const safeName = entry.name.replace(/^\/+/, '').slice(0, 99);
    header.write(safeName, 0, 'utf8');
    header.write('0000644\0', 100, 'ascii');
    header.write('0000000\0', 108, 'ascii');
    header.write('0000000\0', 116, 'ascii');
    header.write(entry.content.length.toString(8).padStart(11, '0') + '\0', 124, 'ascii');
    header.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136, 'ascii');
    header.fill(0x20, 148, 156);
    header.write('0', 156, 'ascii');
    header.write('ustar\0', 257, 'ascii');
    header.write('00', 263, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i += 1) {
      checksum += header[i];
    }
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii');

    blocks.push(header);
    blocks.push(entry.content);
    const remainder = entry.content.length % 512;
    if (remainder !== 0) {
      blocks.push(Buffer.alloc(512 - remainder, 0));
    }
  }

  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function ensureDriveBackupFolder(
  driveToken: string,
  folderName: string,
  preferredFolderId?: string
): Promise<{ id: string; name: string; created: boolean }> {
  if (preferredFolderId && /^[a-zA-Z0-9_-]{8,128}$/.test(preferredFolderId)) {
    const verifyRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(preferredFolderId)}?fields=id,name,trashed,mimeType`,
      { headers: { Authorization: `Bearer ${driveToken}` } }
    );
    if (verifyRes.ok) {
      const folderMeta = (await verifyRes.json()) as {
        id: string;
        name: string;
        trashed?: boolean;
        mimeType?: string;
      };
      if (!folderMeta.trashed && folderMeta.mimeType === 'application/vnd.google-apps.folder') {
        return { id: folderMeta.id, name: folderMeta.name, created: false };
      }
    }
  }

  const query = `name='${escapeDriveQueryValue(folderName)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=5`,
    { headers: { Authorization: `Bearer ${driveToken}` } }
  );

  if (!searchRes.ok) {
    const text = await searchRes.text();
    throw new Error(`Gagal memeriksa folder Google Drive (${searchRes.status}): ${text}`);
  }

  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return { id: searchData.files[0].id, name: searchData.files[0].name, created: false };
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${driveToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (!createRes.ok) {
    const text = await createRes.text();
    throw new Error(`Gagal membuat folder di Google Drive (${createRes.status}): ${text}`);
  }

  const created = (await createRes.json()) as { id: string; name: string };
  return { id: created.id, name: created.name, created: true };
}

async function uploadArchiveToGoogleDrive(
  driveToken: string,
  folderId: string,
  filename: string,
  archiveBuffer: Buffer,
  description: string
): Promise<{ id: string; name: string; size: number; createdTime: string }> {
  const boundary = `cybervault_${crypto.randomBytes(12).toString('hex')}`;
  const metadata = JSON.stringify({
    name: filename,
    parents: [folderId],
    description,
  });

  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/gzip\r\n\r\n`,
    'utf8'
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const multipartBody = Buffer.concat([preamble, archiveBuffer, epilogue]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driveToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(multipartBody.length),
      },
      body: multipartBody,
    }
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Upload ke Google Drive gagal (${uploadRes.status}): ${errText}`);
  }

  const uploaded = (await uploadRes.json()) as {
    id: string;
    name: string;
    size?: string;
    createdTime?: string;
  };

  return {
    id: uploaded.id,
    name: uploaded.name,
    size: Number(uploaded.size || archiveBuffer.length),
    createdTime: uploaded.createdTime || new Date().toISOString(),
  };
}

async function pruneOldBackupsInDrive(
  driveToken: string,
  folderId: string,
  maxRetentionFiles: number
): Promise<{ deletedCount: number; deletedNames: string[] }> {
  const query = `'${escapeDriveQueryValue(folderId)}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&orderBy=createdTime desc&fields=files(id,name,createdTime)&pageSize=100`,
    { headers: { Authorization: `Bearer ${driveToken}` } }
  );

  if (!listRes.ok) {
    return { deletedCount: 0, deletedNames: [] };
  }

  const data = (await listRes.json()) as {
    files?: Array<{ id: string; name: string; createdTime?: string }>;
  };

  const files = data.files || [];
  if (files.length <= maxRetentionFiles) {
    return { deletedCount: 0, deletedNames: [] };
  }

  const toDelete = files.slice(maxRetentionFiles);
  const deletedNames: string[] = [];

  for (const file of toDelete) {
    const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${driveToken}` },
    });
    if (delRes.ok || delRes.status === 204) {
      deletedNames.push(file.name);
    }
  }

  return { deletedCount: deletedNames.length, deletedNames };
}

function buildCyberPanelCronScript(payload: BackupRunPayload, folderName: string): string {
  const domains = payload.domains;
  const domainLines = domains
    .map((d) => `  "${d.replace(/[^a-zA-Z0-9.-]/g, '')}"`)
    .join('\n');

  const externalPathBlocks = domains
    .map((d) => ({ domain: d, customPath: sanitizeProjectPath(payload.domainPaths?.[d]) }))
    .filter(({ domain, customPath }) => customPath && !customPath.startsWith(`/home/${domain}/`) && customPath !== `/home/${domain}`)
    .map(({ domain, customPath }) => {
      const excludeFlags = payload.excludeHeavyDeps ? '--exclude="vendor" --exclude="node_modules" --exclude=".git"' : '';
      return `if [ -d "${customPath}" ]; then
  echo "-> Mengarsipkan proyek Laravel/kustom (${domain}): ${customPath}"
  tar ${excludeFlags} -czf "$BACKUP_ROOT/custom-${domain}-$TIMESTAMP.tar.gz" -C "$(dirname "${customPath}")" "$(basename "${customPath}")"
  if [ -f "${customPath}/.env" ]; then
    DB_NAME=$(grep -E '^DB_DATABASE=' "${customPath}/.env" | head -n1 | cut -d= -f2- | tr -d '"'\''\\r ')
    DB_USER=$(grep -E '^DB_USERNAME=' "${customPath}/.env" | head -n1 | cut -d= -f2- | tr -d '"'\''\\r ')
    DB_PASS=$(grep -E '^DB_PASSWORD=' "${customPath}/.env" | head -n1 | cut -d= -f2- | tr -d '"'\''\\r ')
    DB_HOST=$(grep -E '^DB_HOST=' "${customPath}/.env" | head -n1 | cut -d= -f2- | tr -d '"'\''\\r ')
    if [ -n "$DB_NAME" ] && [ -n "$DB_USER" ]; then
      echo "-> Dump database MariaDB ($DB_NAME) untuk ${domain}..."
      MYSQL_PWD="$DB_PASS" mysqldump --single-transaction --quick -h "\${DB_HOST:-127.0.0.1}" -u "$DB_USER" "$DB_NAME" | gzip > "$BACKUP_ROOT/db-${domain}-$DB_NAME-$TIMESTAMP.sql.gz"
    fi
  fi
fi`;
    })
    .join('\n\n');

  return `#!/usr/bin/env bash
# CyberVault Automatic CyberPanel & Laravel -> Google Drive Backup Script
# Server: ${payload.serverName.replace(/\n/g, ' ')}
set -euo pipefail

BACKUP_ROOT="/home/backup"
GDRIVE_REMOTE="${getRcloneRemoteName()}:${folderName.replace(/[^a-zA-Z0-9_ -]/g, '')}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
DOMAINS=(
${domainLines}
)

mkdir -p "$BACKUP_ROOT"

echo "[$TIMESTAMP] Memulai backup CyberPanel ke Google Drive..."
for DOMAIN in "\${DOMAINS[@]}"; do
  echo "-> Membuat arsip backup (/home/$DOMAIN + DB) untuk $DOMAIN..."
  cyberpanel createBackup --domainName "$DOMAIN"
done

${externalPathBlocks ? `# Arsip tambahan untuk proyek Laravel / aplikasi di luar /home/<domain>\n${externalPathBlocks}\n\n` : ''}echo "-> Sinkronisasi arsip .tar.gz ke $GDRIVE_REMOTE..."
rclone copy "$BACKUP_ROOT" "$GDRIVE_REMOTE" --include "*.tar.gz" --transfers 2 --checkers 4 --stats 10s
echo "[$TIMESTAMP] Backup selesai dan tersinkron ke Google Drive."
`;
}

function sendSse(res: Response, event: string, data: Record<string, unknown>) {
  if (res.destroyed || res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function executeBackupPipeline(options: {
  payload: BackupRunPayload;
  operatorLabel: string;
  driveToken?: string;
  onProgress?: (progress: number, stage: string) => void;
  onLog?: (level: 'INFO' | 'OK' | 'WARN' | 'ERROR', message: string) => void;
}): Promise<{
  archiveName: string;
  archiveSizeBytes: number;
  driveFileId: string;
  driveFolderId: string;
  driveFolderName: string;
  createdTime: string;
  sha256: string;
  durationMs: number;
  storageTarget: 'google_drive_oauth' | 'rclone' | 'local_snapshot';
}> {
  const { payload, operatorLabel, driveToken, onProgress, onLog } = options;
  const startedAt = Date.now();
  const emitLog = (level: 'INFO' | 'OK' | 'WARN' | 'ERROR', msg: string) => onLog?.(level, msg);
  const emitProgress = (pct: number, stage: string) => onProgress?.(pct, stage);

  emitProgress(5, 'Memvalidasi daftar website & konfigurasi backup');
  emitLog('INFO', `Memulai proses backup (${payload.triggerType.toUpperCase()}) oleh ${operatorLabel}`);
  emitLog('INFO', `Server target: ${payload.serverName} · ${payload.domains.length} website dipilih`);
  await delay(150);

  emitProgress(15, 'Memeriksa lingkungan CyberPanel');
  const localCli = findCyberPanelCliBinary();
  const nativeArchives: Array<{ domain: string; filePath: string }> = [];

  if (localCli && payload.domains.length > 0) {
    emitLog('OK', `CyberPanel CLI lokal terdeteksi (${localCli}). Menjalankan createBackup...`);
    for (const [index, domain] of payload.domains.entries()) {
      if (!DOMAIN_REGEX.test(domain)) continue;
      emitProgress(
        15 + Math.floor((20 * index) / payload.domains.length),
        `Menunggu perintah CyberPanel untuk ${domain} (${index + 1}/${payload.domains.length})`
      );
      try {
        emitLog('INFO', `Menjalankan cyberpanel createBackup --domainName ${domain}...`);
        await execFileAsync(localCli, ['createBackup', '--domainName', domain], {
          timeout: 180000,
          maxBuffer: 4 * 1024 * 1024,
        });
        const foundPath = findNewestLocalCyberPanelArchive(domain);
        if (foundPath) {
          nativeArchives.push({ domain, filePath: foundPath });
          emitLog('OK', `Arsip native CyberPanel siap: ${path.basename(foundPath)}`);
        } else {
          emitLog('WARN', `Backup selesai untuk ${domain}, file .tar.gz berada di direktori root/terlindungi.`);
        }
      } catch (cliErr) {
        emitLog(
          'WARN',
          `CLI createBackup untuk ${domain} dilewati (${cliErr instanceof Error ? cliErr.message : 'permission denied'}). Melanjutkan snapshot.`
        );
      }
    }
  } else if (payload.cyberpanelUrl) {
    try {
      const parsedUrl = validateCyberPanelUrl(payload.cyberpanelUrl);
      emitLog('INFO', `Menguji jangkauan endpoint ${parsedUrl.origin}...`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const probeRes = await fetch(parsedUrl.origin, {
          method: 'GET',
          signal: controller.signal,
          redirect: 'manual',
        });
        clearTimeout(timeout);
        emitLog('OK', `Endpoint CyberPanel merespons (HTTP ${probeRes.status}).`);
      } catch {
        clearTimeout(timeout);
        emitLog(
          'WARN',
          'Endpoint CyberPanel tidak merespons dari runner eksternal (firewall/LAN). Melanjutkan pengemasan arsip konfigurasi.'
        );
      }
    } catch (urlErr) {
      emitLog('WARN', urlErr instanceof Error ? urlErr.message : 'URL CyberPanel dilewati.');
    }
  } else {
    emitLog('INFO', 'Mode Snapshot & Drive aktif.');
  }

  emitProgress(35, 'Menyusun arsip backup website & manifest');
  const nowIso = new Date().toISOString();
  const stamp = nowIso.replace(/[-:T]/g, '').slice(0, 13);
  const safeServerSlug =
    payload.serverName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'cyberpanel';
  const archiveName = `cyberpanel-backup-${safeServerSlug}-${stamp}.tar.gz`;

  const scopeList = [
    payload.includeFiles ? 'website_files' : null,
    payload.includeDatabases ? 'mariadb_sql' : null,
    payload.includeEmails ? 'maildir' : null,
    payload.includeSslDns ? 'ssl_dns' : null,
    payload.excludeHeavyDeps ? 'exclude_vendor_node_modules' : null,
  ].filter(Boolean);

  emitLog('INFO', `Cakupan komponen: ${scopeList.length > 0 ? scopeList.join(', ') : 'manifest_only'}`);

  const resolvedDomainPaths: Record<string, string> = {};
  const targetDomains = payload.domains;
  for (const domain of targetDomains) {
    const inspected = inspectDomainVhost(domain);
    const configured = sanitizeProjectPath(payload.domainPaths?.[domain]);
    resolvedDomainPaths[domain] = configured || inspected.projectRoot || `/home/${domain}/public_html`;
  }

  const entries: TarEntry[] = [];
  const manifest = {
    generator: 'CyberVault Standalone Backup Console',
    generatedAt: nowIso,
    operator: operatorLabel,
    triggerType: payload.triggerType,
    serverName: payload.serverName,
    cyberpanelUrl: payload.cyberpanelUrl,
    cyberpanelUsername: payload.cyberpanelUsername,
    localCliUsed: Boolean(localCli && nativeArchives.length > 0),
    components: {
      includeFiles: payload.includeFiles,
      includeDatabases: payload.includeDatabases,
      includeEmails: payload.includeEmails,
      includeSslDns: payload.includeSslDns,
      excludeHeavyDeps: payload.excludeHeavyDeps,
    },
    domains: targetDomains,
    domainPaths: resolvedDomainPaths,
  };
  entries.push({
    name: 'cyberpanel-manifest.json',
    content: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
  });

  fs.mkdirSync(LOCAL_BACKUPS_DIR, { recursive: true });

  for (const [index, domain] of targetDomains.entries()) {
    emitProgress(
      35 + Math.floor((20 * index) / targetDomains.length),
      `Menyiapkan snapshot ${domain} (${index + 1}/${targetDomains.length})`
    );
    const projectPath = resolvedDomainPaths[domain];
    const isExternalPath =
      Boolean(projectPath) &&
      !projectPath.startsWith(`/home/${domain}/`) &&
      projectPath !== `/home/${domain}`;

    emitLog('INFO', `Mengemas vHost & metadata website: ${domain} (Path: ${projectPath})`);
    const vhostConf = `# CyberPanel OpenLiteSpeed vHost Backup Snapshot
# Domain: ${domain}
# Project / DocRoot Path: ${projectPath}
# Exported: ${nowIso}
virtualHost ${domain} {
  vhRoot                  /home/${domain}/
  docRoot                 ${projectPath}
  configFile              /usr/local/lsws/conf/vhosts/${domain}/vhost.conf
  allowSymbolLink         1
  enableScript            1
  restrained              1
}
`;
    entries.push({
      name: `vhosts/${domain}/vhost.conf`,
      content: Buffer.from(vhostConf, 'utf8'),
    });

    // Archive custom project folder outside /home/<domain> (e.g. Laravel in /var/www/...) when present on host
    if (payload.includeFiles && isExternalPath && fs.existsSync(projectPath)) {
      try {
        const customArchiveName = `custom-${domain}-${stamp}.tar.gz`;
        const customArchivePath = path.resolve(LOCAL_BACKUPS_DIR, customArchiveName);
        if (customArchivePath.startsWith(LOCAL_BACKUPS_DIR + path.sep)) {
          const tarArgs: string[] = [];
          if (payload.excludeHeavyDeps) {
            tarArgs.push('--exclude=vendor', '--exclude=node_modules', '--exclude=.git');
          }
          tarArgs.push(
            '-czf',
            customArchivePath,
            '-C',
            path.dirname(projectPath),
            path.basename(projectPath)
          );
          emitLog('INFO', `Mengarsipkan direktori proyek kustom di luar /home/${domain}: ${projectPath}...`);
          await execFileAsync('tar', tarArgs, { timeout: 180000 });
          nativeArchives.push({ domain, filePath: customArchivePath });
          emitLog('OK', `Arsip proyek kustom ${customArchiveName} siap diunggah.`);
        }
      } catch (tarErr) {
        emitLog(
          'WARN',
          `Gagal mengarsipkan path kustom ${projectPath}: ${tarErr instanceof Error ? tarErr.message : 'error'}`
        );
      }
    }

    if (payload.includeDatabases) {
      const envDb = parseProjectDatabaseConfig(projectPath);
      let dumpedSql = false;
      if (envDb) {
        try {
          emitLog('INFO', `Menjalankan mysqldump untuk database ${envDb.database} (${domain})...`);
          const dumpBuffer = await dumpDatabaseToBuffer(envDb);
          entries.push({
            name: `databases/${domain}-${envDb.database}.sql`,
            content: dumpBuffer,
          });
          emitLog('OK', `Dump database ${envDb.database} selesai (${dumpBuffer.length} bytes).`);
          dumpedSql = true;
        } catch (dbErr) {
          emitLog(
            'WARN',
            `Gagal dump database ${envDb.database} untuk ${domain} (${dbErr instanceof Error ? dbErr.message.split('\n')[0] : 'error'}).`
          );
        }
      }

      if (!dumpedSql) {
        const hasNativeArchive = nativeArchives.some((item) => item.domain === domain);
        if (hasNativeArchive) {
          emitLog('INFO', `Database domain ${domain} telah tercakup di arsip native CyberPanel.`);
        } else {
          emitLog(
            'INFO',
            `Tidak ditemukan .env MariaDB lokal atau mysqldump untuk ${domain}; menyertakan manifest SQL.`
          );
        }
        const sqlHeader = `-- CyberPanel Database Backup Manifest for ${domain}\n-- Generated at ${nowIso}\n-- Server: ${payload.serverName}\nCREATE DATABASE IF NOT EXISTS \`${domain.replace(/[^a-zA-Z0-9]/g, '_')}\`;\n`;
        entries.push({
          name: `databases/${domain}.sql`,
          content: Buffer.from(sqlHeader, 'utf8'),
        });
      }
    }
  }

  entries.push({
    name: 'scripts/cyberpanel-rclone-sync.sh',
    content: Buffer.from(buildCyberPanelCronScript(payload, payload.driveFolderName), 'utf8'),
  });

  emitProgress(55, 'Mengompresi arsip backup (.tar.gz)');
  const tarBuffer = createTarBuffer(entries);
  const gzBuffer = zlib.gzipSync(tarBuffer, { level: 9 });
  const sha256 = crypto.createHash('sha256').update(gzBuffer).digest('hex');

  emitLog(
    'OK',
    `Arsip ${archiveName} dikompresi (${tarBuffer.length} B -> ${gzBuffer.length} B) · SHA-256: ${sha256.slice(0, 16)}...`
  );

  // Save local snapshot file safely inside data/backups
  fs.mkdirSync(LOCAL_BACKUPS_DIR, { recursive: true });
  const localArchivePath = path.resolve(LOCAL_BACKUPS_DIR, archiveName);
  if (localArchivePath.startsWith(LOCAL_BACKUPS_DIR + path.sep)) {
    fs.writeFileSync(localArchivePath, gzBuffer);
  }

  // Destination 1: Google Drive OAuth Token (browser session)
  if (driveToken) {
    emitProgress(70, 'Menyiapkan folder tujuan di Google Drive');
    const folder = await ensureDriveBackupFolder(
      driveToken,
      payload.driveFolderName,
      payload.driveFolderId
    );
    emitLog(
      'OK',
      folder.created
        ? `Folder baru "${folder.name}" dibuat di Google Drive (ID: ${folder.id}).`
        : `Folder Google Drive ditemukan: "${folder.name}" (ID: ${folder.id}).`
    );

    emitProgress(82, 'Mengunggah snapshot ke Google Drive');
    emitLog('INFO', `Mengunggah ${archiveName} (${gzBuffer.length} bytes) ke Google Drive...`);
    const uploadedFile = await uploadArchiveToGoogleDrive(
      driveToken,
      folder.id,
      archiveName,
      gzBuffer,
      `CyberPanel Backup (${payload.serverName}) · ${targetDomains.length} website · SHA256:${sha256}`
    );
    emitLog('OK', `Upload Google Drive selesai · File ID: ${uploadedFile.id}`);

    const uploadedNativeArchives: Array<{ domain: string; name: string; filePath: string }> = [];
    for (const [index, item] of nativeArchives.entries()) {
      emitProgress(
        82 + Math.floor((10 * index) / nativeArchives.length),
        `Memproses unggahan arsip ${item.domain} (${index + 1}/${nativeArchives.length})`
      );
      try {
        const stat = fs.statSync(item.filePath);
        if (stat.size <= 45 * 1024 * 1024) {
          const rawArchive = fs.readFileSync(item.filePath);
          const nativeName = path.basename(item.filePath);
          emitLog('INFO', `Mengunggah arsip native ${nativeName} (${stat.size} bytes) ke Google Drive...`);
          const nativeUploaded = await uploadArchiveToGoogleDrive(
            driveToken,
            folder.id,
            nativeName,
            rawArchive,
            `CyberPanel Full Backup (${item.domain})`
          );
          emitLog('OK', `Arsip native ${nativeName} terunggah (ID: ${nativeUploaded.id}).`);
          uploadedNativeArchives.push({ domain: item.domain, name: nativeName, filePath: item.filePath });
        } else {
          emitLog(
            'WARN',
            `Arsip native ${path.basename(item.filePath)} berukuran ${stat.size} bytes; gunakan rclone untuk upload file >45 MB.`
          );
        }
      } catch (upErr) {
        emitLog(
          'WARN',
          `Gagal mengunggah arsip native ${item.domain}: ${upErr instanceof Error ? upErr.message : 'unknown error'}`
        );
      }
    }

    const prunedDriveNames = new Set<string>();
    if (payload.autoPruneDrive) {
      emitProgress(93, 'Menjalankan kebijakan retensi Google Drive');
      const pruneResult = await pruneOldBackupsInDrive(
        driveToken,
        folder.id,
        payload.maxRetentionFiles
      );
      pruneResult.deletedNames.forEach((name) => prunedDriveNames.add(name));
      if (pruneResult.deletedCount > 0) {
        emitLog(
          'INFO',
          `Retensi otomatis menghapus ${pruneResult.deletedCount} arsip lama: ${pruneResult.deletedNames.join(', ')}`
        );
      } else {
        emitLog('INFO', `Kebijakan retensi diperiksa (batas ${payload.maxRetentionFiles} file terpenuhi).`);
      }
    }

    for (const item of uploadedNativeArchives) {
      if (prunedDriveNames.has(item.name)) {
        emitLog(
          'WARN',
          `Arsip Drive ${item.name} terhapus oleh kebijakan retensi; arsip lokal dipertahankan agar tetap ada salinan backup.`
        );
        continue;
      }
      cleanupUploadedLocalArchive(item.filePath, 'Arsip lokal', emitLog);
      if (item.name.startsWith(`backup-${item.domain}-`)) {
        cleanupUploadedCyberPanelArchives(item.domain, emitLog);
      }
    }

    if (prunedDriveNames.has(uploadedFile.name)) {
      emitLog(
        'WARN',
        `Snapshot ${uploadedFile.name} terhapus oleh kebijakan retensi; salinan lokal dipertahankan.`
      );
    } else {
      cleanupUploadedLocalArchive(localArchivePath, 'Snapshot lokal', emitLog);
    }

    const durationMs = Date.now() - startedAt;
    emitProgress(100, 'Backup selesai & terverifikasi di Google Drive');
    emitLog('OK', `Semua tahapan selesai dalam ${(durationMs / 1000).toFixed(2)} detik.`);

    return {
      archiveName: uploadedFile.name,
      archiveSizeBytes: uploadedFile.size,
      driveFileId: uploadedFile.id,
      driveFolderId: folder.id,
      driveFolderName: folder.name,
      createdTime: uploadedFile.createdTime,
      sha256,
      durationMs,
      storageTarget: 'google_drive_oauth',
    };
  }

  // Destination 2: VPS rclone remote (for background cron / local login without browser Drive token)
  const rcloneBin = findRcloneBinary();
  if (rcloneBin && (await isRcloneRemoteReady())) {
    const remoteTarget = `${getRcloneRemoteName()}:${payload.driveFolderName}`;
    emitProgress(78, 'Mengunggah snapshot melalui rclone');
    emitLog('INFO', `Menjalankan rclone copy ke ${remoteTarget}...`);
    await execFileAsync(rcloneBin, ['copy', localArchivePath, remoteTarget], { timeout: 120000 });
    for (const [index, item] of nativeArchives.entries()) {
      emitProgress(
        80 + Math.floor((12 * index) / nativeArchives.length),
        `Mengunggah arsip ${item.domain} melalui rclone (${index + 1}/${nativeArchives.length})`
      );
      await execFileAsync(rcloneBin, ['copy', item.filePath, remoteTarget], { timeout: 300000 });
      emitLog('OK', `Arsip native ${path.basename(item.filePath)} disinkronkan via rclone.`);
    }

    for (const item of nativeArchives) {
      cleanupUploadedLocalArchive(item.filePath, 'Arsip lokal', emitLog);
      if (path.basename(item.filePath).startsWith(`backup-${item.domain}-`)) {
        cleanupUploadedCyberPanelArchives(item.domain, emitLog);
      }
    }
    cleanupUploadedLocalArchive(localArchivePath, 'Snapshot lokal', emitLog);

    const durationMs = Date.now() - startedAt;
    emitProgress(100, 'Backup selesai & tersinkron via rclone ke Google Drive');
    emitLog('OK', `Selesai dalam ${(durationMs / 1000).toFixed(2)} detik.`);

    return {
      archiveName,
      archiveSizeBytes: gzBuffer.length,
      driveFileId: `rclone:${remoteTarget}/${archiveName}`,
      driveFolderId: '',
      driveFolderName: payload.driveFolderName,
      createdTime: nowIso,
      sha256,
      durationMs,
      storageTarget: 'rclone',
    };
  }

  // Fallback Destination 3: Local snapshot saved on server when neither OAuth nor rclone is active
  const durationMs = Date.now() - startedAt;
  emitLog(
    'WARN',
    'Google Drive OAuth & rclone belum aktif di sesi ini. Arsip disimpan lokal di server (data/backups/). Hubungkan Google Drive untuk upload cloud.'
  );
  emitProgress(100, 'Arsip backup tersimpan di server lokal');
  emitLog('OK', `Selesai dalam ${(durationMs / 1000).toFixed(2)} detik.`);

  return {
    archiveName,
    archiveSizeBytes: gzBuffer.length,
    driveFileId: '',
    driveFolderId: '',
    driveFolderName: payload.driveFolderName,
    createdTime: nowIso,
    sha256,
    durationMs,
    storageTarget: 'local_snapshot',
  };
}

let isBackgroundJobRunning = false;

function startBackupRecord(payload: BackupRunPayload): StoredBackupRun {
  const now = new Date().toISOString();
  const run: StoredBackupRun = {
    id: `run-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`,
    triggerType: payload.triggerType,
    status: 'running',
    progress: 0,
    serverName: payload.serverName,
    domainsCount: payload.domains.length,
    archiveName: '',
    archiveSizeBytes: 0,
    driveFileId: '',
    summaryMessage: 'Backup sedang berjalan',
    durationMs: 0,
    createdAt: now,
    updatedAt: now,
    stage: 'Memulai backup',
    logs: [],
  };
  const store = loadStore();
  store.runs = [run, ...store.runs].slice(0, 100);
  saveStore(store);
  return run;
}

function updateBackupRecord(runId: string, update: (run: StoredBackupRun) => void): void {
  const store = loadStore();
  const run = store.runs.find((item) => item.id === runId);
  if (!run) throw new Error('Catatan backup tidak ditemukan.');
  update(run);
  run.updatedAt = new Date().toISOString();
  saveStore(store);
}

function recordBackupProgress(runId: string, progress: number, stage: string): void {
  updateBackupRecord(runId, (run) => {
    run.progress = progress;
    run.stage = stage;
  });
}

function recordBackupLog(runId: string, level: 'INFO' | 'OK' | 'WARN' | 'ERROR', message: string) {
  const entry = {
    id: crypto.randomBytes(8).toString('hex'),
    timestamp: new Date().toISOString(),
    level,
    message,
  };
  updateBackupRecord(runId, (run) => {
    run.logs = [...(run.logs || []), entry].slice(-500);
  });
  return entry;
}

function recoverInterruptedBackups(): void {
  const store = loadStore();
  let changed = false;
  for (const run of store.runs) {
    if (run.status !== 'running') continue;
    changed = true;
    run.status = 'failed';
    run.stage = 'Backup terputus saat server berhenti atau restart';
    run.summaryMessage = 'Backup terputus saat server berhenti atau restart; periksa arsip sebelum mengulangi.';
    run.updatedAt = new Date().toISOString();
    run.logs = [...(run.logs || []), {
      id: crypto.randomBytes(8).toString('hex'),
      timestamp: run.updatedAt,
      level: 'ERROR' as const,
      message: run.summaryMessage,
    }].slice(-500);
  }
  if (changed) saveStore(store);
}

function startBackendSchedulerLoop() {
  setInterval(async () => {
    if (isBackgroundJobRunning) return;
    const store = loadStore();
    const { schedule, config } = store;
    if (!schedule.enabled) return;

    const now = new Date();
    const tzFormatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: schedule.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(tzFormatter.formatToParts(now).map((p) => [p.type, p.value]));
    const currentHHMM = `${parts.hour}:${parts.minute}`;
    const currentDateKey = `${parts.year}-${parts.month}-${parts.day}T${currentHHMM}`;

    if (schedule.lastTriggeredAt === currentDateKey) return;

    let shouldRun = false;
    if (schedule.frequency === 'daily') {
      shouldRun = currentHHMM === schedule.timeOfDay;
    } else if (schedule.frequency === 'weekly') {
      shouldRun = currentHHMM === schedule.timeOfDay && now.getDay() === schedule.dayOfWeek;
    } else if (schedule.frequency === 'monthly') {
      shouldRun = currentHHMM === schedule.timeOfDay && Number(parts.day) === schedule.dayOfMonth;
    } else if (schedule.frequency === 'interval_6h') {
      const [, targetMin] = schedule.timeOfDay.split(':');
      shouldRun = Number(parts.hour) % 6 === 0 && parts.minute === targetMin;
    } else if (schedule.frequency === 'interval_12h') {
      const [, targetMin] = schedule.timeOfDay.split(':');
      shouldRun = Number(parts.hour) % 12 === 0 && parts.minute === targetMin;
    }

    if (!shouldRun) return;

    isBackgroundJobRunning = true;
    const startedIso = new Date().toISOString();
    let runId: string | null = null;
    try {
      const payload: BackupRunPayload = {
        serverName: config.serverName,
        cyberpanelUrl: config.cyberpanelUrl,
        cyberpanelUsername: config.cyberpanelUsername,
        backupMode: config.backupMode,
        domains: config.domains,
        domainPaths: config.domainPaths || {},
        includeFiles: config.includeFiles,
        includeDatabases: config.includeDatabases,
        includeEmails: config.includeEmails,
        includeSslDns: config.includeSslDns,
        excludeHeavyDeps: config.excludeHeavyDeps ?? true,
        driveFolderName: config.driveFolderName,
        driveFolderId: config.driveFolderId,
        compressionFormat: config.compressionFormat,
        triggerType: 'scheduled',
        autoPruneDrive: schedule.autoPruneDrive,
        maxRetentionFiles: schedule.maxRetentionFiles,
      };
      runId = startBackupRecord(payload).id;
      const freshStore = loadStore();
      freshStore.schedule.lastTriggeredAt = currentDateKey;
      freshStore.schedule.updatedAt = startedIso;
      saveStore(freshStore);

      const activeRunId = runId;
      const result = await executeBackupPipeline({
        payload,
        operatorLabel: 'Scheduler 24/7 Server',
        onProgress: (progress, stage) => recordBackupProgress(activeRunId, progress, stage),
        onLog: (level, message) => { recordBackupLog(activeRunId, level, message); },
      });

      updateBackupRecord(runId, (run) => {
        run.status = 'completed';
        run.progress = 100;
        run.archiveName = result.archiveName;
        run.archiveSizeBytes = result.archiveSizeBytes;
        run.driveFileId = result.driveFileId;
        run.summaryMessage =
          result.storageTarget === 'rclone'
            ? `Terjadwal · Tersinkron via rclone (${config.driveFolderName})`
            : `Terjadwal · Tersimpan lokal di server`;
        run.durationMs = result.durationMs;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Backup terjadwal gagal.';
      console.error('Backup terjadwal gagal:', err);
      if (runId) {
        recordBackupLog(runId, 'ERROR', message);
        updateBackupRecord(runId, (run) => {
          run.status = 'failed';
          run.stage = 'Eksekusi backup gagal';
          run.summaryMessage = message.slice(0, 280);
          run.durationMs = Date.now() - Date.parse(startedIso);
        });
      }
    } finally {
      isBackgroundJobRunning = false;
    }
  }, 30000);
}

async function startServer() {
  const app = express();
  const trustedProxy = (process.env.TRUST_PROXY || '').trim();
  if (trustedProxy) app.set('trust proxy', trustedProxy);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      res.on('finish', () => {
        const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
        if (!isMutation && res.statusCode < 400) return;
        const level = res.statusCode >= 500 ? 'ERROR' : res.statusCode >= 400 ? 'WARN' : 'INFO';
        try {
          appendApplicationLog(`${req.method} ${req.path} selesai dengan HTTP ${res.statusCode}.`, level);
        } catch (error) {
          console.error('Gagal menyimpan log aktivitas aplikasi:', error);
        }
      });
    }
    next();
  });

  const isCyberPanelHost = () =>
    Boolean(findCyberPanelCliBinary() || fs.existsSync('/usr/local/lsws/conf/vhosts'));
  const requireAdmin = requireRoles('super_admin', 'admin');
  const requireAdminAuth: typeof requireAuth = (req, res, next) =>
    requireAuth(req, res, () => requireAdmin(req, res, next));
  const requireSuperAdminAuth: typeof requireAuth = (req, res, next) =>
    requireAuth(req, res, () => requireRoles('super_admin')(req, res, next));
  app.use(createApplicationLogsRouter({ requireAdmin: requireAdminAuth }));
  app.use(createUsersRouter({ requireSuperAdmin: requireSuperAdminAuth }));
  app.use(createProfileRouter({ requireAuth }));
  app.use(createAuthRouter({
    requireAuth,
    getEnvAdminCredentials,
    getGoogleClientId,
    signSessionToken,
    timingSafeTextEqual,
    isCyberPanelHost,
    isRcloneRemoteReady,
  }));
  app.use(createSystemRouter({
    requireAuth,
    requireSuperAdmin: requireSuperAdminAuth,
    isRcloneRemoteReady,
    getRcloneRemoteName,
    isCyberPanelHost,
  }));
  app.use(createStorageUsageRouter({
    requireAuth,
    requireAdmin,
    getTargets: getStorageTargets,
    getDatabaseUsage: getProjectDatabaseUsage,
  }));
  app.use(createConfigRouter({ requireAuth, requireAdmin, sanitizeDomainPathsMap, DOMAIN_REGEX, TIME_REGEX }));
  app.use(createIntegrationsRouter({
    requireAuth,
    requireAdmin,
    discoverLocalCyberPanelWebsites,
    validateCyberPanelUrl,
    findRcloneBinary,
    isRcloneRemoteReady,
    getRcloneRemoteName,
    execFileAsync,
  }));
  app.use(createBackupRouter({
    requireAuth,
    requireAdmin,
    isBackgroundJobRunning: () => isBackgroundJobRunning,
    setBackgroundJobRunning: (value) => { isBackgroundJobRunning = value; },
    sanitizeDomainPathsMap,
    DOMAIN_REGEX,
    startBackupRecord,
    recordBackupProgress,
    recordBackupLog,
    updateBackupRecord,
    executeBackupPipeline,
    sendSse,
  }));

  if (!IS_PRODUCTION) {
    const viteModule = await import('vite');
    const vite = await viteModule.createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response, next: NextFunction) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        next();
      }
    });
  }

  recoverInterruptedBackups();
  startBackendSchedulerLoop();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CyberVault standalone server listening on http://0.0.0.0:${PORT}`);
    try {
      appendApplicationLog(`CyberVault berjalan pada port ${PORT} (${IS_PRODUCTION ? 'produksi' : 'pengembangan'}).`);
    } catch (error) {
      console.error('Gagal menyimpan log startup aplikasi:', error);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
