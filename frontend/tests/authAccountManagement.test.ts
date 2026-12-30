import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFullUsername,
  checkPasswordStrength,
  normalizePhoneID,
  validateAccountHandle,
  validatePasswordRules,
} from '../src/lib/auth/accountValidation';
import { createIsolatedTestDb } from '../src/lib/db/client';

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

test('Seeded accounts have verified status and @DTL.Id usernames after schema init', () => {
  const db = createIsolatedTestDb(':memory:');
  const users = db
    .prepare('SELECT email, username, role, email_verified_at FROM users ORDER BY id ASC')
    .all() as Array<{ email: string; username: string; role: string; email_verified_at: string | null }>;

  assert.ok(users.length >= 3);
  for (const u of users) {
    assert.ok(u.username.endsWith('@DTL.Id'), `Expected @DTL.Id username, got ${u.username}`);
    assert.ok(u.email_verified_at !== null, `Seeded user ${u.email} should be verified`);
  }
});
