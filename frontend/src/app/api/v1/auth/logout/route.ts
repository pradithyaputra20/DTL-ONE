import { NextRequest } from 'next/server';
import { ok } from '@/lib/api/http';
import {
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
    const user = getSessionUserFromToken(token);
    if (user) {
      destroyAllUserSessions(user.id);
    } else {
      destroySession(token);
    }
  } else {
    destroySession(token);
  }

  const response = ok({ loggedOut: true, allSessions }, 'Signed out');
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.ALLOW_INSECURE_COOKIE !== 'true',
    path: '/',
    expires: new Date(0),
    maxAge: 0,
  });
  return response;
}
