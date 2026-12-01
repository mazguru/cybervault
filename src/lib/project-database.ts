import fs from 'node:fs';
import path from 'node:path';

export type ProjectDatabaseDriver = 'mysql' | 'postgres';

export interface ProjectDatabaseConfig {
  driver: ProjectDatabaseDriver;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function normalizeDriver(value: string): ProjectDatabaseDriver | null {
  const driver = value.trim().toLowerCase();
  if (['mysql', 'mariadb', 'mysqli'].includes(driver)) return 'mysql';
  if (['postgres', 'postgresql', 'pgsql', 'postgre'].includes(driver)) return 'postgres';
  return null;
}

function createConfig(
  driver: ProjectDatabaseDriver | null,
  values: { database: string; username: string; host: string; port: string; password: string }
): ProjectDatabaseConfig | null {
  if (!driver) return null;
  const database = values.database.trim();
  const username = values.username.trim();
  const host = values.host.trim();
  const port = Number(values.port || (driver === 'postgres' ? '5432' : '3306'));
  if (!/^[a-zA-Z0-9_$-]{1,64}$/.test(database)) return null;
  if (!/^[a-zA-Z0-9_.@-]{1,64}$/.test(username)) return null;
  if (!/^[a-zA-Z0-9.:-]{1,128}$/.test(host)) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { driver, host, port, database, username, password: values.password };
}

function parseEnvFile(filePath: string): ProjectDatabaseConfig | null {
  let source: string;
  try {
    source = fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }

  const vars: Record<string, string> = {};
  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    vars[trimmed.slice(0, eqIndex).trim()] = stripQuotes(trimmed.slice(eqIndex + 1));
  }

  return createConfig(
    normalizeDriver(
      vars.DB_CONNECTION ||
      vars.DB_DRIVER ||
      vars.DB_TYPE ||
      vars['database.default.DBDriver'] ||
      'mysql'
    ),
    {
      database: vars.DB_DATABASE || vars['database.default.database'] || '',
      username: vars.DB_USERNAME || vars['database.default.username'] || '',
      host: vars.DB_HOST || vars.DB_HOSTNAME || vars['database.default.hostname'] || '127.0.0.1',
      port: vars.DB_PORT || vars['database.default.port'] || '',
      password: vars.DB_PASSWORD ?? vars['database.default.password'] ?? '',
    }
  );
}

function extractPhpString(source: string, expression: RegExp): string {
  return source.match(expression)?.[2]?.trim() || '';
}

function readPhpFile(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function parseMoodleConfig(projectPath: string): ProjectDatabaseConfig | null {
  const roots = [projectPath, path.dirname(projectPath)];
  for (const root of roots) {
    const source = readPhpFile(path.join(root, 'config.php'));
    if (!source) continue;
    const readConfig = (key: string) =>
      extractPhpString(
        source,
        new RegExp(`^\\s*\\$CFG\\s*->\\s*${key}\\s*=\\s*(['"])(.*?)\\1\\s*;`, 'im')
      );
    const portMatch = source.match(/['"]dbport['"]\s*=>\s*['"]?(\d+)['"]?/i);
    const config = createConfig(normalizeDriver(readConfig('dbtype')), {
      host: readConfig('dbhost'),
      database: readConfig('dbname'),
      username: readConfig('dbuser'),
      password: readConfig('dbpass'),
      port: portMatch?.[1] || '',
    });
    if (config) return config;
  }
  return null;
}

function parseCodeIgniter3Config(projectPath: string): ProjectDatabaseConfig | null {
  const roots = [projectPath, path.dirname(projectPath)];
  for (const root of roots) {
    const source = readPhpFile(path.join(root, 'application', 'config', 'database.php'));
    if (!source) continue;
    const readSetting = (key: string) => {
      const directValue = extractPhpString(
        source,
        new RegExp(
          `^\\s*\\$db\\s*\\[\\s*['"]default['"]\\s*\\]\\s*\\[\\s*['"]${key}['"]\\s*\\]\\s*=\\s*(['"])(.*?)\\1\\s*;`,
          'im'
        )
      );
      if (directValue) return directValue;
      return extractPhpString(source, new RegExp(`['"]${key}['"]\\s*=>\\s*(['"])(.*?)\\1`, 'i'));
    };
    const portMatch = source.match(/['"]port['"]\s*=>\s*['"]?(\d+)['"]?/i);
    const config = createConfig(normalizeDriver(readSetting('dbdriver')), {
      host: readSetting('hostname'),
      database: readSetting('database'),
      username: readSetting('username'),
      password: readSetting('password'),
      port: portMatch?.[1] || '',
    });
    if (config) return config;
  }
  return null;
}

export function parseProjectDatabaseConfig(projectPath: string): ProjectDatabaseConfig | null {
  const roots = [projectPath, path.dirname(projectPath)];
  for (const root of roots) {
    const envConfig = parseEnvFile(path.join(root, '.env'));
    if (envConfig) return envConfig;
  }
  return parseMoodleConfig(projectPath) || parseCodeIgniter3Config(projectPath);
}

export function getMoodleDataPath(projectPath: string): string | null {
  for (const root of [projectPath, path.dirname(projectPath)]) {
    const source = readPhpFile(path.join(root, 'config.php'));
    if (!source) continue;
    const match = source.match(/^\s*\$CFG\s*->\s*dataroot\s*=\s*(['"])(.*?)\1\s*;/m);
    const dataPath = match?.[2]?.trim();
    if (dataPath && path.isAbsolute(dataPath)) return dataPath;
  }
  return null;
}
