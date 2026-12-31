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
import { createIsolatedTestDb } from '../src/lib/db/client';
import { ensureReferenceRates, seedWorkspaceStarters } from '../src/lib/db/seed';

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
