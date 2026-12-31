import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFullUsername,
  checkPasswordStrength,
  normalizePhoneID,
  validateAccountHandle,
  validatePasswordRules,
} from '../src/lib/auth/accountValidation';
import { generateNumericOtp, hashOtpCode, verifyOtpHash } from '../src/lib/auth/otp';
import { canAccessPath, getHomePathForRole } from '../src/lib/auth/roles';
import {
  assertWorkspaceMember,
  createSession,
  getSessionUserFromToken,
  setActiveWorkspaceForToken,
} from '../src/lib/auth/session';
import { createIsolatedTestDb } from '../src/lib/db/client';
import { ensureReferenceRates, seedWorkspaceStarters } from '../src/lib/db/seed';
import { TRANSLATIONS, t } from '../src/lib/i18n/translations';

test('Username @DTL.Id auto-suffix, phone +62, and password validation rules', () => {
  assert.equal(buildFullUsername('BudiOps'), 'BudiOps@DTL.Id');
  assert.equal(buildFullUsername('BudiOps@DTL.Id'), 'BudiOps@DTL.Id');
  assert.equal(validateAccountHandle('ab').valid, false);
  assert.equal(validateAccountHandle('valid.user_1').username, 'valid.user_1@DTL.Id');

  assert.equal(normalizePhoneID('081234567890').phone, '+6281234567890');
  assert.equal(normalizePhoneID('81234567890').phone, '+6281234567890');
  assert.equal(normalizePhoneID('+6281234567890').phone, '+6281234567890');
  assert.equal(normalizePhoneID('1234').valid, false);

  assert.equal(checkPasswordStrength('lowercase1').hasUppercase, false);
  assert.equal(checkPasswordStrength('UPPERCASE').hasNumber, false);
  assert.equal(checkPasswordStrength('StrongPass1').allValid, true);
  assert.equal(validatePasswordRules('StrongPass1'), null);
  assert.ok(validatePasswordRules('weakpass') !== null);
});

test('6-digit numeric OTP generation and constant-time hash verification', () => {
  const code = generateNumericOtp();
  assert.match(code, /^\d{6}$/);

  const hash = hashOtpCode('RealUser@Example.com', code);
  assert.equal(verifyOtpHash('realuser@example.com', code, hash), true);
  assert.equal(verifyOtpHash('realuser@example.com', code === '000000' ? '111111' : '000000', hash), false);
  assert.equal(verifyOtpHash('other@example.com', code, hash), false);
});

test('Seeded accounts have verified status and @DTL.Id usernames after schema init', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const users = await db.all<{
    email: string;
    username: string;
    role: string;
    email_verified_at: string | null;
  }>('SELECT email, username, role, email_verified_at FROM users ORDER BY id ASC');

  assert.ok(users.length >= 3);
  for (const u of users) {
    assert.ok(u.username.endsWith('@DTL.Id'), `Expected @DTL.Id username, got ${u.username}`);
    assert.ok(u.email_verified_at !== null, `Seeded user ${u.email} should be verified`);
  }
});

test('ensureReferenceRates and seedWorkspaceStarters work cleanly without demo seed', async () => {
  const prevSeedFlag = process.env.DTL_ENABLE_LOCAL_SEED;
  process.env.DTL_ENABLE_LOCAL_SEED = 'false';
  try {
    const db = await createIsolatedTestDb(':memory:');
    await ensureReferenceRates(db);
    const fxRows = await db.all<{ pair: string }>('SELECT pair FROM exchange_rates');
    assert.ok(fxRows.length >= 5, 'Expected baseline FX rates even when demo seed is disabled');

    const now = new Date().toISOString();
    const uRes = await db.run(
      `
        INSERT INTO users (public_id, name, first_name, last_name, username, email, password_hash, role, email_verified_at, status, created_at, updated_at)
        VALUES ('real-user-pub-1', 'Real User', 'Real', 'User', 'realuser@DTL.Id', 'real@example.com', 'hash', 'admin', ?, 'active', ?, ?)
      `,
      now,
      now,
      now
    );
    const wsRes = await db.run(
      `
        INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
        VALUES ('real-ws-pub-1', 'Personal', 'personal', ?, 'IDR', ?, ?)
      `,
      Number(uRes.lastInsertRowid),
      now,
      now
    );
    const wsId = Number(wsRes.lastInsertRowid);
    await seedWorkspaceStarters(db, wsId, 'IDR', true);

    const wallets = await db.all<{ name: string }>('SELECT name FROM wallets WHERE workspace_id = ?', wsId);
    const finCats = await db.all<{ name: string }>('SELECT name FROM transaction_categories WHERE workspace_id = ?', wsId);
    const mcCats = await db.all<{ name: string }>('SELECT name FROM maintenance_categories WHERE workspace_id = ?', wsId);

    assert.equal(wallets.length, 1);
    assert.equal(wallets[0].name, 'Cash');
    assert.ok(finCats.length >= 10);
    assert.equal(mcCats.length, 8);
  } finally {
    if (prevSeedFlag === undefined) delete process.env.DTL_ENABLE_LOCAL_SEED;
    else process.env.DTL_ENABLE_LOCAL_SEED = prevSeedFlag;
  }
});

test('Bare handle lookup resolves DUDUI to DUDUI@DTL.Id (case-insensitive)', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const now = new Date().toISOString();
  await db.run(
    `
      INSERT INTO users (public_id, name, first_name, last_name, username, email, password_hash, role, email_verified_at, status, created_at, updated_at)
      VALUES ('bare-handle-pub-1', 'Dudui Test', 'Dudui', 'Test', 'DUDUI@DTL.Id', 'dudui@example.com', 'hash', 'admin', ?, 'active', ?, ?)
    `,
    now,
    now,
    now
  );

  const rawIdentifier = 'dudui';
  const withSuffix = rawIdentifier.includes('@') ? rawIdentifier : `${rawIdentifier}@dtl.id`;
  const row = await db.get<{ username: string; email: string }>(
    'SELECT username, email FROM users WHERE LOWER(email) = ? OR LOWER(username) = ? OR LOWER(username) = ?',
    rawIdentifier,
    rawIdentifier,
    withSuffix
  );
  assert.ok(row);
  assert.equal(row.username, 'DUDUI@DTL.Id');
  assert.equal(row.email, 'dudui@example.com');
});

test('Role portal routing and path access isolation', () => {
  assert.equal(getHomePathForRole('admin'), '/maintenance');
  assert.equal(getHomePathForRole('super_admin'), '/');

  assert.equal(canAccessPath('admin', '/maintenance'), true);
  assert.equal(canAccessPath('admin', '/maintenance/vehicles/1'), true);
  assert.equal(canAccessPath('admin', '/settings'), true);
  assert.equal(canAccessPath('admin', '/settings?tab=security'), true);
  assert.equal(canAccessPath('admin', '/'), false);
  assert.equal(canAccessPath('admin', '/wallets'), false);
  assert.equal(canAccessPath('admin', '/transactions'), false);
  assert.equal(canAccessPath('admin', '/reports'), false);

  assert.equal(canAccessPath('super_admin', '/'), true);
  assert.equal(canAccessPath('super_admin', '/wallets'), true);
  assert.equal(canAccessPath('super_admin', '/maintenance'), true);
  assert.equal(canAccessPath('super_admin', '/settings'), true);
});

test('Translations dictionary parity between en and id', () => {
  const enKeys = Object.keys(TRANSLATIONS.en) as Array<keyof typeof TRANSLATIONS.en>;
  const idKeys = Object.keys(TRANSLATIONS.id);

  assert.ok(enKeys.length > 0);
  for (const key of enKeys) {
    assert.ok(idKeys.includes(key), `Missing Indonesian translation for key: ${key}`);
    assert.ok(TRANSLATIONS.en[key].trim().length > 0, `Empty English translation for key: ${key}`);
    assert.ok(TRANSLATIONS.id[key].trim().length > 0, `Empty Indonesian translation for key: ${key}`);
  }
  assert.equal(t('id', 'settings.changePasswordTitle'), 'Ganti Password');
  assert.equal(t('en', 'settings.changePasswordTitle'), 'Change Password');
});

test('Super Admin has full access to all workspaces even without workspace_members rows', async () => {
  const db = await createIsolatedTestDb(':memory:');
  // Simulate legacy local DB where seeded Super Admin (id=1) had zero workspace_members entries.
  await db.run('DELETE FROM workspace_members WHERE user_id = 1');

  const sess = await createSession(1, undefined, db);
  const sa = await getSessionUserFromToken(sess.token, db);
  assert.ok(sa, 'Super Admin session must load');
  assert.equal(sa.role, 'super_admin');
  assert.ok(sa.activeWorkspaceId > 0, `Expected valid activeWorkspaceId, got ${sa.activeWorkspaceId}`);
  assert.ok(sa.workspaces.length >= 4, `Expected all >=4 workspaces, got ${sa.workspaces.length}`);

  for (const ws of sa.workspaces) {
    const access = await assertWorkspaceMember(sa, ws.id, db);
    assert.ok(access, `Super Admin must have access to workspace ${ws.id} (${ws.name})`);
    assert.equal(access.workspaceId, ws.id);
    assert.equal(access.role, 'super_admin');
  }

  // Fallback to first workspace if activeWorkspaceId is somehow 0.
  const fallback = await assertWorkspaceMember({ ...sa, activeWorkspaceId: 0 }, null, db);
  assert.ok(fallback && fallback.workspaceId > 0);
  assert.equal(fallback.role, 'super_admin');

  // Must be able to switch to a workspace it does not own (id=4, Nadia Personal).
  const switched = await setActiveWorkspaceForToken(sess.token, 4, 1, db);
  assert.equal(switched.ok, true, 'Super Admin must be able to switch to workspace 4');
});
