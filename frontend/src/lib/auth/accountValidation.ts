export const USERNAME_SUFFIX = '@DTL.Id';

export function normalizeAccountHandle(raw: string): string {
  const trimmed = raw.trim();
  const withoutSuffix = trimmed.toLowerCase().endsWith(USERNAME_SUFFIX.toLowerCase())
    ? trimmed.slice(0, trimmed.length - USERNAME_SUFFIX.length)
    : trimmed;
  return withoutSuffix.replace(/\s+/g, '');
}

export function buildFullUsername(rawAccountName: string): string {
  const handle = normalizeAccountHandle(rawAccountName);
  return handle ? `${handle}${USERNAME_SUFFIX}` : '';
}

export function validateAccountHandle(rawAccountName: string): { valid: boolean; error?: string; username?: string } {
  const handle = normalizeAccountHandle(rawAccountName);
  if (!handle || handle.length < 3 || handle.length > 40) {
    return { valid: false, error: 'Account name must be between 3 and 40 characters.' };
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(handle)) {
    return { valid: false, error: 'Account name may only contain letters, numbers, dots, underscores, or hyphens.' };
  }
  return { valid: true, username: `${handle}${USERNAME_SUFFIX}` };
}

export function normalizePhoneID(raw: string): { valid: boolean; phone?: string; error?: string } {
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return { valid: false, error: 'Phone number is required.' };
  }
  let local = digits;
  if (local.startsWith('62')) {
    local = local.slice(2);
  } else if (local.startsWith('0')) {
    local = local.slice(1);
  }
  if (local.length < 8 || local.length > 13) {
    return { valid: false, error: 'Enter a valid Indonesian phone number (8 to 13 digits after +62).' };
  }
  return { valid: true, phone: `+62${local}` };
}

export interface PasswordChecks {
  minLength: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  allValid: boolean;
}

export function checkPasswordStrength(password: string): PasswordChecks {
  const minLength = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  return {
    minLength,
    hasUppercase,
    hasNumber,
    allValid: minLength && hasUppercase && hasNumber,
  };
}

export function validatePasswordRules(password: string): string | null {
  const checks = checkPasswordStrength(password);
  if (!checks.minLength) return 'Password must be at least 8 characters long.';
  if (!checks.hasUppercase) return 'Password must contain at least one uppercase letter.';
  if (!checks.hasNumber) return 'Password must contain at least one number.';
  return null;
}
