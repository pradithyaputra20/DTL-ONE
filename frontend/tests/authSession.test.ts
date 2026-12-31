import assert from 'node:assert/strict';
import test from 'node:test';
import { createIsolatedTestDb } from '@/lib/db/client';
import {
  clearCookieOptions,
  cookieOptions,
  createSession,
  destroySession,
  getSessionUserFromToken,
  setActiveWorkspaceForToken,
  verifySignedSessionToken,
} from '@/lib/auth/session';

async function withEnv(overrides: Record<string, string | undefined>, fn: () => Promise<void>) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  try {
    await fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  }
}

test('signed session works across two isolated Vercel serverless containers', async () => {
  await withEnv(
    {
      VERCEL: '1',
      AUTH_SECRET: 'test-deployment-secret-for-unit-tests-only',
      ALLOW_INSECURE_COOKIE: undefined,
    },
    async () => {
      const containerA = await createIsolatedTestDb(':memory:');
      const containerB = await createIsolatedTestDb(':memory:');

      const { token, expiresAt } = await createSession(2, 1, containerA);
      assert.equal(token.startsWith('v1.'), true);

      const userB = await getSessionUserFromToken(token, containerB);
      assert.ok(userB);
      assert.equal(userB.id, 2);
      assert.equal(userB.email, 'dithsya@dtlone.app');
      assert.equal(userB.activeWorkspaceId, 1);

      const switched = await setActiveWorkspaceForToken(token, 3, 2, containerA);
      assert.equal(switched.ok, true);
      assert.ok(switched.rotatedToken);
      const userBAfterSwitch = await getSessionUserFromToken(switched.rotatedToken, containerB);
      assert.equal(userBAfterSwitch?.activeWorkspaceId, 3);

      const opts = cookieOptions(expiresAt);
      assert.equal(opts.httpOnly, true);
      assert.equal(opts.sameSite, 'lax');
      assert.equal(opts.secure, true);
      assert.equal(opts.path, '/');
      assert.ok(opts.maxAge > 0);
      assert.equal('domain' in opts, false);

      const cleared = clearCookieOptions();
      assert.equal(cleared.secure, true);
      assert.equal(cleared.maxAge, 0);

      await destroySession(switched.rotatedToken, containerA);
      assert.equal(await getSessionUserFromToken(switched.rotatedToken, containerA), null);
    }
  );
});

test('tampered or malformed signed session tokens are rejected', async () => {
  await withEnv({ VERCEL: '1', AUTH_SECRET: 'test-deployment-secret-for-unit-tests-only' }, async () => {
    const db = await createIsolatedTestDb(':memory:');
    const { token } = await createSession(2, 1, db);
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}${parts[2].endsWith('a') ? 'b' : 'a'}`;

    assert.equal(verifySignedSessionToken(tampered), null);
    assert.equal(await getSessionUserFromToken(tampered, db), null);
    assert.equal(await getSessionUserFromToken('v1.invalid', db), null);
    assert.equal(await getSessionUserFromToken(undefined, db), null);
  });
});

test('local persistent mode enforces DB session revocation immediately on logout', async () => {
  await withEnv(
    {
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      AWS_LAMBDA_FUNCTION_NAME: undefined,
      NETLIFY: undefined,
      AUTH_SECRET: 'test-deployment-secret-for-unit-tests-only',
    },
    async () => {
      const db = await createIsolatedTestDb(':memory:');
      const { token } = await createSession(2, 1, db);
      assert.ok(await getSessionUserFromToken(token, db));

      await destroySession(token, db);
      assert.equal(await getSessionUserFromToken(token, db), null);
    }
  );
});
