import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import {
  cookieOptions,
  loadUserWithWorkspaces,
  SESSION_COOKIE_NAME,
  setActiveWorkspaceForToken,
} from '@/lib/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as { workspaceId?: unknown } | null;
  const workspaceId = Number(body?.workspaceId);

  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    return fail('Valid workspaceId is required', 400);
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return fail('Authentication required', 401);
  }

  const switched = await setActiveWorkspaceForToken(token, workspaceId, auth.user.id);
  if (!switched.ok) {
    return fail('You do not have access to this workspace', 403);
  }

  const updatedUser = await loadUserWithWorkspaces(auth.user.id, workspaceId);
  if (!updatedUser) {
    return fail('Failed to reload user session', 500);
  }

  const response = ok(updatedUser, 'Workspace switched');
  if (switched.rotatedToken && switched.expiresAt) {
    response.cookies.set(SESSION_COOKIE_NAME, switched.rotatedToken, cookieOptions(switched.expiresAt));
  }
  return response;
}
