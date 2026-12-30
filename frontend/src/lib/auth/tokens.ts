import { createHash, randomBytes } from 'node:crypto';

export function generateActionToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString('hex');
  const hash = hashActionToken(raw);
  return { raw, hash };
}

export function hashActionToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}
