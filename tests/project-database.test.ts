import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { getMoodleDataPath, parseProjectDatabaseConfig } from '../src/lib/project-database.ts';

test('reads CodeIgniter 4 database settings from its .env file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-ci4-db-'));
  try {
    fs.writeFileSync(
      path.join(root, '.env'),
      [
        'database.default.DBDriver = MySQLi',
        'database.default.hostname = 127.0.0.1',
        'database.default.database = ci4_app',
        'database.default.username = ci4_user',
        'database.default.password = sample',
      ].join('\n')
    );

    assert.deepEqual(parseProjectDatabaseConfig(root), {
      driver: 'mysql',
      host: '127.0.0.1',
      port: 3306,
      database: 'ci4_app',
      username: 'ci4_user',
      password: 'sample',
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reads CodeIgniter 3 database settings from literal PHP config values', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-ci3-db-'));
  try {
    const configDir = path.join(root, 'application', 'config');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'database.php'),
      `<?php
$db['default'] = array(
  'hostname' => 'localhost',
  'username' => 'ci3_user',
  'password' => 'sample',
  'database' => 'ci3_app',
  'dbdriver' => 'mysqli',
  'port' => '3307',
);`
    );

    assert.deepEqual(parseProjectDatabaseConfig(root), {
      driver: 'mysql',
      host: 'localhost',
      port: 3307,
      database: 'ci3_app',
      username: 'ci3_user',
      password: 'sample',
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reads Moodle database and external data directory from literal config values', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cybervault-moodle-db-'));
  try {
    const dataPath = '/var/lib/cybervault-moodledata';
    fs.writeFileSync(
      path.join(root, 'config.php'),
      `<?php
$CFG->dbtype = 'pgsql';
$CFG->dbhost = 'localhost';
$CFG->dbname = 'moodle_app';
$CFG->dbuser = 'moodle_user';
$CFG->dbpass = 'sample';
$CFG->dboptions = array('dbport' => '5433');
$CFG->dataroot = '${dataPath}';`
    );

    assert.deepEqual(parseProjectDatabaseConfig(root), {
      driver: 'postgres',
      host: 'localhost',
      port: 5433,
      database: 'moodle_app',
      username: 'moodle_user',
      password: 'sample',
    });
    assert.equal(getMoodleDataPath(root), dataPath);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
