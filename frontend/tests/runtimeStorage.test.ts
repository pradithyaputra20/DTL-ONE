import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assertLocalStorageAllowed,
  getDbPath,
  getLaravelApiUrl,
  getLocalDataDir,
  getUploadsDir,
  withTempFile,
} from '@/lib/config/runtime';
import { getSessionUserFromToken } from '@/lib/auth/session';

function withEnv(overrides: Record<string, string | undefined>, fn: () => void) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  }
}

test('serverless runtime routes storage to ephemeral os.tmpdir(), never /var/task/frontend/data', () => {
  withEnv(
    {
      VERCEL: '1',
      DTL_DATA_DIR: undefined,
      DTL_DB_PATH: undefined,
      DTL_UPLOADS_DIR: undefined,
    },
    () => {
      const expectedRoot = path.join(os.tmpdir(), 'dtl-one');
      assert.equal(getLocalDataDir(), expectedRoot);
      assert.equal(getDbPath(), path.join(expectedRoot, 'dtl_one.db'));
      assert.equal(getUploadsDir(), path.join(expectedRoot, 'uploads'));
      assert.equal(getDbPath().startsWith(path.join(process.cwd(), 'data')), false);
    }
  );
});

test('local development preserves frontend/data paths when not serverless', () => {
  withEnv(
    {
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      AWS_LAMBDA_FUNCTION_NAME: undefined,
      NETLIFY: undefined,
      DTL_DATA_DIR: undefined,
      DTL_DB_PATH: undefined,
      DTL_UPLOADS_DIR: undefined,
    },
    () => {
      const expectedRoot = path.join(process.cwd(), 'data');
      assert.equal(getLocalDataDir(), expectedRoot);
      assert.equal(getDbPath(), path.join(expectedRoot, 'dtl_one.db'));
      assert.equal(getUploadsDir(), path.join(expectedRoot, 'uploads'));
    }
  );
});

test('getSessionUserFromToken returns null without creating DB directory when token is missing', async () => {
  const nonexistentDir = path.join(os.tmpdir(), `dtl-no-create-${Date.now()}`);
  const dbPath = path.join(nonexistentDir, 'should_not_exist.db');
  const prev = process.env.DTL_DB_PATH;
  process.env.DTL_DB_PATH = dbPath;
  try {
    const user = await getSessionUserFromToken(undefined);
    assert.equal(user, null);
    assert.equal(fs.existsSync(nonexistentDir), false);
  } finally {
    if (prev === undefined) delete process.env.DTL_DB_PATH;
    else process.env.DTL_DB_PATH = prev;
  }
});

test('getLaravelApiUrl validates and normalizes backend URL', () => {
  withEnv({ LARAVEL_API_URL: 'https://api.example.com/api/v1///' }, () => {
    assert.equal(getLaravelApiUrl(), 'https://api.example.com/api/v1');
  });
  withEnv({ LARAVEL_API_URL: 'not-a-valid-url' }, () => {
    assert.equal(getLaravelApiUrl(), null);
  });
  withEnv({ LARAVEL_API_URL: '   ' }, () => {
    assert.equal(getLaravelApiUrl(), null);
  });
});

test('assertLocalStorageAllowed blocks SQLite fallback when DTL_REQUIRE_LARAVEL_API=true', () => {
  withEnv({ DTL_REQUIRE_LARAVEL_API: 'true', LARAVEL_API_URL: undefined }, () => {
    assert.throws(() => assertLocalStorageAllowed(), /LARAVEL_API_URL/);
  });
  withEnv(
    { DTL_REQUIRE_LARAVEL_API: 'true', LARAVEL_API_URL: 'https://api.example.com/api/v1' },
    () => {
      assert.doesNotThrow(() => assertLocalStorageAllowed());
    }
  );
});

test('withTempFile writes inside os.tmpdir() and cleans up even on error', async () => {
  let createdPath = '';
  await assert.rejects(
    async () => {
      await withTempFile('dtl-test', '.tmp', (fp) => {
        createdPath = fp;
        assert.equal(path.dirname(fp), os.tmpdir());
        fs.writeFileSync(fp, 'temporary');
        assert.equal(fs.existsSync(fp), true);
        throw new Error('simulated failure');
      });
    },
    /simulated failure/
  );
  assert.equal(fs.existsSync(createdPath), false);
});
