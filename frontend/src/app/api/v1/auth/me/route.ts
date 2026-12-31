import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { getSessionUserFromRequest } from '@/lib/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return fail('Authentication required', 401);
  }
  return ok(user);
}
