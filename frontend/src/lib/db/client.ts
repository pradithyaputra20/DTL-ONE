import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client, type InValue, type Transaction } from '@libsql/client';
import { DatabaseSync } from 'node:sqlite';
import { assertLocalStorageAllowed, getDbPath, getTursoConfig } from '@/lib/config/runtime';
import { initSchema } from './schema';
import { ensureMaintenanceSeeded, ensureReferenceRates, seedIfEmpty } from './seed';

export { getDbPath };

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface DbClient {
  readonly isRemote: boolean;
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): void;
}

function normalizeParam(val: unknown): InValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number' || typeof val === 'string' || typeof val === 'bigint') return val;
  if (val instanceof Uint8Array) return val;
  return String(val);
}

function wrapRow<T>(row: Record<string, unknown> | undefined): T | undefined {
  if (!row) return undefined;
  return { ...row } as T;
}

function createLibsqlAdapter(executor: Client | Transaction, isRemote: boolean, rootClient?: Client): DbClient {
  const self: DbClient = {
    isRemote,
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const res = await executor.execute({ sql, args: params.map(normalizeParam) });
      const first = res.rows[0] as unknown as Record<string, unknown> | undefined;
      return wrapRow<T>(first);
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const res = await executor.execute({ sql, args: params.map(normalizeParam) });
      return res.rows.map((r) => ({ ...(r as unknown as Record<string, unknown>) }) as T);
    },
    async run(sql: string, ...params: unknown[]): Promise<RunResult> {
      const res = await executor.execute({ sql, args: params.map(normalizeParam) });
      return {
        lastInsertRowid: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : 0,
        changes: Number(res.rowsAffected ?? 0),
      };
    },
    async exec(sql: string): Promise<void> {
      if ('executeMultiple' in executor && typeof executor.executeMultiple === 'function') {
        await executor.executeMultiple(sql);
      } else {
        // Fallback inside a transaction: run statements sequentially.
        const parts = sql
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const stmt of parts) {
          await executor.execute(stmt);
        }
      }
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      if (!rootClient) {
        // Already inside a transaction.
        return fn(self);
      }
      const tx = await rootClient.transaction('write');
      const txAdapter = createLibsqlAdapter(tx, isRemote);
      try {
        const result = await fn(txAdapter);
        await tx.commit();
        return result;
      } catch (err) {
        try {
          await tx.rollback();
        } catch {
          // ignore rollback errors on already closed tx
        }
        throw err;
      } finally {
        tx.close();
      }
    },
    close(): void {
      if (rootClient) {
        rootClient.close();
      }
    },
  };
  return self;
}

function createSqliteAdapter(sqlite: DatabaseSync): DbClient {
  let txDepth = 0;

  const self: DbClient = {
    isRemote: false,
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const row = sqlite.prepare(sql).get(...(params.map(normalizeParam) as Array<string | number | bigint | Uint8Array | null>)) as Record<string, unknown> | undefined;
      return wrapRow<T>(row);
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const rows = sqlite.prepare(sql).all(...(params.map(normalizeParam) as Array<string | number | bigint | Uint8Array | null>)) as Array<Record<string, unknown>>;
      return rows.map((r) => ({ ...r }) as T);
    },
    async run(sql: string, ...params: unknown[]): Promise<RunResult> {
      const res = sqlite.prepare(sql).run(...(params.map(normalizeParam) as Array<string | number | bigint | Uint8Array | null>));
      return {
        lastInsertRowid: Number(res.lastInsertRowid ?? 0),
        changes: Number(res.changes ?? 0),
      };
    },
    async exec(sql: string): Promise<void> {
      sqlite.exec(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      const spName = `sp_dtl_${txDepth + 1}`;
      const isTop = txDepth === 0;
      txDepth += 1;
      sqlite.exec(isTop ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${spName}`);
      try {
        const result = await fn(self);
        sqlite.exec(isTop ? 'COMMIT' : `RELEASE SAVEPOINT ${spName}`);
        return result;
      } catch (err) {
        try {
          sqlite.exec(isTop ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${spName}`);
        } catch {
          // ignore rollback errors
        }
        throw err;
      } finally {
        txDepth -= 1;
      }
    },
    close(): void {
      sqlite.close();
    },
  };

  return self;
}

declare global {
  // eslint-disable-next-line no-var
  var __dtlOneDbClient: DbClient | undefined;
  // eslint-disable-next-line no-var
  var __dtlOneDbKey: string | undefined;
  // eslint-disable-next-line no-var
  var __dtlOneDbInitPromise: Promise<DbClient> | undefined;
}

export async function getDb(): Promise<DbClient> {
  assertLocalStorageAllowed();

  const turso = getTursoConfig();
  const targetKey = turso ? `turso:${turso.url}` : `sqlite:${getDbPath()}`;

  if (globalThis.__dtlOneDbClient && globalThis.__dtlOneDbKey === targetKey) {
    return globalThis.__dtlOneDbClient;
  }
  if (globalThis.__dtlOneDbInitPromise && globalThis.__dtlOneDbKey === targetKey) {
    return globalThis.__dtlOneDbInitPromise;
  }

  globalThis.__dtlOneDbKey = targetKey;
  const initPromise = (async () => {
    let client: DbClient;
    if (turso) {
      const libsql = createClient({
        url: turso.url,
        authToken: turso.authToken,
      });
      client = createLibsqlAdapter(libsql, true, libsql);
    } else {
      const dbPath = getDbPath();
      if (dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      }
      const sqlite = new DatabaseSync(dbPath);
      client = createSqliteAdapter(sqlite);
    }

    await initSchema(client);
    await ensureReferenceRates(client);
    await seedIfEmpty(client);
    await ensureMaintenanceSeeded(client);

    globalThis.__dtlOneDbClient = client;
    return client;
  })();

  globalThis.__dtlOneDbInitPromise = initPromise;
  try {
    return await initPromise;
  } catch (err) {
    globalThis.__dtlOneDbInitPromise = undefined;
    throw err;
  }
}

export async function createIsolatedTestDb(filePath = ':memory:'): Promise<DbClient> {
  const sqlite = new DatabaseSync(filePath);
  const client = createSqliteAdapter(sqlite);
  await initSchema(client);
  await ensureReferenceRates(client);
  await seedIfEmpty(client);
  return client;
}

export function closeDb(): void {
  if (globalThis.__dtlOneDbClient) {
    globalThis.__dtlOneDbClient.close();
    globalThis.__dtlOneDbClient = undefined;
    globalThis.__dtlOneDbKey = undefined;
    globalThis.__dtlOneDbInitPromise = undefined;
  }
}
