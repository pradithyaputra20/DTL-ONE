import { ok } from '@/lib/api/http';
import { getStorageMode } from '@/lib/config/runtime';
import { getEmailConfigStatus } from '@/lib/mail/mailer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const email = getEmailConfigStatus();
  return ok({
    status: 'ok',
    storageMode: getStorageMode(),
    emailProvider: email.provider,
    emailConfigured: email.configured,
    demoSeedEnabled:
      process.env.DTL_ENABLE_LOCAL_SEED === 'true' ||
      process.env.NODE_ENV !== 'production',
  });
}
