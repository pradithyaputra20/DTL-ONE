import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from './schema';
import { seedIfEmpty } from './seed';

declare global {
  // eslint-disable-next-line no-var
  var __dtlOneDb: DatabaseSync | undefined;
  // eslint-disable-next-line no-var
  var __dtlOneDbPath: string | undefined;
}

export function getDbPath(): string {
  if (process.env.DTL_DB_PATH) {
    return process.env.DTL_DB_PATH;
  }
  return path.join(process.cwd(), 'data', 'dtl_one.db');
}

export function getDb(): DatabaseSync {
  const targetPath = getDbPath();
  if (globalThis.__dtlOneDb && globalThis.__dtlOneDbPath === targetPath) {
    return globalThis.__dtlOneDb;
  }
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }
  const db = new DatabaseSync(targetPath);
  initSchema(db);
  seedIfEmpty(db);
  globalThis.__dtlOneDb = db;
  globalThis.__dtlOneDbPath = targetPath;
  return db;
}

export function createIsolatedTestDb(filePath = ':memory:'): DatabaseSync {
  const db = new DatabaseSync(filePath);
  initSchema(db);
  seedIfEmpty(db);
  return db;
}

export function closeDb(): void {
  if (globalThis.__dtlOneDb) {
    globalThis.__dtlOneDb.close();
    globalThis.__dtlOneDb = undefined;
    globalThis.__dtlOneDbPath = undefined;
  }
}
