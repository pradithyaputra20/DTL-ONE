import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHmac, randomUUID } from 'node:crypto';

export function getLaravelApiUrl(): string | null {
  const raw = process.env.LARAVEL_API_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return raw.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function isExternalLaravelBackendEnabled(): boolean {
  return Boolean(getLaravelApiUrl());
}

export interface TursoConfig {
  url: string;
  authToken?: string;
}

export function getTursoConfig(): TursoConfig | null {
  const candidates = [
    process.env.TURSO_DATABASE_URL?.trim(),
    process.env.LIBSQL_URL?.trim(),
    process.env.DATABASE_URL?.trim(),
  ];
  const rawUrl = candidates.find(
    (c) =>
      c &&
      (c.startsWith('libsql://') ||
        c.startsWith('https://') && c.includes('.turso.io') ||
        c.startsWith('http://127.0.0.1') ||
        c.startsWith('http://localhost'))
  );
  if (!rawUrl) return null;
  const authToken =
    process.env.TURSO_AUTH_TOKEN?.trim() ||
    process.env.LIBSQL_AUTH_TOKEN?.trim() ||
    undefined;
  return { url: rawUrl, authToken };
}

export type StorageMode = 'laravel' | 'turso' | 'local_sqlite' | 'ephemeral_tmp';

export function getStorageMode(): StorageMode {
  if (isExternalLaravelBackendEnabled()) return 'laravel';
  if (getTursoConfig()) return 'turso';
  if (isServerlessReadOnlyEnv()) return 'ephemeral_tmp';
  return 'local_sqlite';
}

export function isServerlessReadOnlyEnv(): boolean {
  return (
    process.env.VERCEL === '1' ||
    Boolean(process.env.VERCEL_ENV) ||
    Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME) ||
    Boolean(process.env.NETLIFY)
  );
}

export function assertLocalStorageAllowed(): void {
  if (process.env.DTL_REQUIRE_LARAVEL_API === 'true' && !isExternalLaravelBackendEnabled()) {
    throw new Error(
      'LARAVEL_API_URL must be configured when DTL_REQUIRE_LARAVEL_API=true. Next.js local SQLite storage is disabled.'
    );
  }
}

export function getLocalDataDir(): string {
  const explicit = process.env.DTL_DATA_DIR?.trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  // Serverless runtimes (Vercel, Lambda, Netlify) mount /var/task read-only.
  // Never create persistent directories inside the deployment bundle; fall back to ephemeral /tmp.
  if (isServerlessReadOnlyEnv()) {
    return path.join(os.tmpdir(), 'dtl-one');
  }
  return path.join(process.cwd(), 'data');
}

export function getDbPath(): string {
  const explicit = process.env.DTL_DB_PATH?.trim();
  if (explicit) {
    return explicit;
  }
  return path.join(getLocalDataDir(), 'dtl_one.db');
}

export function getUploadsDir(): string {
  const explicit = process.env.DTL_UPLOADS_DIR?.trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  return path.join(getLocalDataDir(), 'uploads');
}

export function getSessionSecret(): string {
  const explicit = process.env.AUTH_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  // Deterministic per-deployment fallback so all serverless containers in one Vercel
  // deployment share the same HMAC verification key. Set AUTH_SECRET explicitly in production.
  const scope =
    process.env.VERCEL_PROJECT_ID?.trim() ||
    process.env.VERCEL_URL?.trim() ||
    'dtl-one-local-dev';
  return createHmac('sha256', 'dtl-one-session-key-v1').update(scope).digest('hex');
}

export function shouldUseSecureCookie(): boolean {
  if (process.env.ALLOW_INSECURE_COOKIE === 'true') return false;
  return process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

export async function withTempFile<T>(
  prefix: string,
  ext: string,
  fn: (filePath: string) => Promise<T> | T
): Promise<T> {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
  const filePath = path.join(os.tmpdir(), `${safePrefix}-${randomUUID()}${safeExt}`);
  try {
    return await fn(filePath);
  } finally {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore cleanup failures on already-removed ephemeral temp files.
    }
  }
}
