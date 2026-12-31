import { NextRequest } from 'next/server';
import { ok } from '@/lib/api/http';
import {
  clearCookieOptions,
  destroyAllUserSessions,
  destroySession,
  getSessionUserFromToken,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { allSessions?: unknown } | null;
  const allSessions = body?.allSessions === true;
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (allSessions && token) {
    const user = await getSessionUserFromToken(token);
    if (user) {
      await destroyAllUserSessions(user.id);
    } else {
      await destroySession(token);
    }
  } else {
    await destroySession(token);
  }

  const response = ok({ loggedOut: true, allSessions }, 'Signed out');
  response.cookies.set(SESSION_COOKIE_NAME, '', clearCookieOptions());
  return response;
}
