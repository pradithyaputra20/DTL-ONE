import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { shouldUseSecureCookie } from '@/lib/config/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const mode = req.nextUrl.searchParams.get('mode') === 'register' ? 'register' : 'login';

  if (!clientId || !clientSecret) {
    const target = mode === 'register' ? '/register?google=unconfigured' : '/login?google=unconfigured';
    return NextResponse.redirect(new URL(target, req.url));
  }

  const origin = req.nextUrl.origin;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || `${origin}/api/v1/auth/google/callback`;
  const state = randomBytes(16).toString('hex');

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('prompt', 'select_account');

  const res = NextResponse.redirect(authUrl);
  res.cookies.set('dtl_google_oauth_state', state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(),
    path: '/',
    maxAge: 600,
  });
  return res;
}
