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

test('signed session works across two isolated Vercel serverless containers', () => {
  withEnv(
    {
      VERCEL: '1',
      AUTH_SECRET: 'test-deployment-secret-for-unit-tests-only',
      ALLOW_INSECURE_COOKIE: undefined,
    },
    () => {
      const containerA = createIsolatedTestDb(':memory:');
      const containerB = createIsolatedTestDb(':memory:'); // empty sessions table

      const { token, expiresAt } = createSession(2, 1, containerA);
      assert.equal(token.startsWith('v1.'), true);

      // Container B has NO row in its own sessions table, yet validates the signed token cleanly.
      const userB = getSessionUserFromToken(token, containerB);
      assert.ok(userB);
      assert.equal(userB.id, 2);
      assert.equal(userB.email, 'dithsya@dtlone.app');
      assert.equal(userB.activeWorkspaceId, 1);

      // Workspace switch rotates signed token so Container B reflects the switched workspace.
      const switched = setActiveWorkspaceForToken(token, 3, 2, containerA);
      assert.equal(switched.ok, true);
      assert.ok(switched.rotatedToken);
      const userBAfterSwitch = getSessionUserFromToken(switched.rotatedToken, containerB);
      assert.equal(userBAfterSwitch?.activeWorkspaceId, 3);

      // Cookie options match HTTPS Vercel requirements with no hardcoded domain.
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

      // Logout writes a revocation tombstone so replaying the logged-out token fails immediately.
      destroySession(switched.rotatedToken, containerA);
      assert.equal(getSessionUserFromToken(switched.rotatedToken, containerA), null);
    }
  );
});

test('tampered or malformed signed session tokens are rejected', () => {
  withEnv({ VERCEL: '1', AUTH_SECRET: 'test-deployment-secret-for-unit-tests-only' }, () => {
    const db = createIsolatedTestDb(':memory:');
    const { token } = createSession(2, 1, db);
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}${parts[2].endsWith('a') ? 'b' : 'a'}`;

    assert.equal(verifySignedSessionToken(tampered), null);
    assert.equal(getSessionUserFromToken(tampered, db), null);
    assert.equal(getSessionUserFromToken('v1.invalid', db), null);
    assert.equal(getSessionUserFromToken(undefined, db), null);
  });
});

test('local persistent mode enforces DB session revocation immediately on logout', () => {
  withEnv(
    {
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      AWS_LAMBDA_FUNCTION_NAME: undefined,
      NETLIFY: undefined,
      AUTH_SECRET: 'test-deployment-secret-for-unit-tests-only',
    },
    () => {
      const db = createIsolatedTestDb(':memory:');
      const { token } = createSession(2, 1, db);
      assert.ok(getSessionUserFromToken(token, db));

      destroySession(token, db);
      assert.equal(getSessionUserFromToken(token, db), null);
    }
  );
});
