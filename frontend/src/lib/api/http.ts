import { NextRequest, NextResponse } from 'next/server';
import { assertWorkspaceMember, getSessionUserFromRequest } from '@/lib/auth/session';
import type { SessionUser, UserRole } from '@/types/finance';

export function ok<T>(data: T, message = 'OK', status = 200) {
  return NextResponse.json({ success: true, message, data }, { status });
}

export function fail(message: string, status = 400, errors?: Record<string, string[]>) {
  return NextResponse.json(
    { success: false, message, ...(errors ? { errors } : {}) },
    { status }
  );
}

export function requireAuth(req: NextRequest):
  | { user: SessionUser; workspaceId: number; role: UserRole; error?: undefined }
  | { error: NextResponse; user?: undefined; workspaceId?: undefined; role?: undefined } {
  const user = getSessionUserFromRequest(req);
  if (!user) {
    return { error: fail('Authentication required', 401) };
  }
  const wsParam = req.nextUrl.searchParams.get('workspaceId') ?? req.headers.get('x-workspace-id');
  const requestedId = wsParam ? Number(wsParam) : null;
  const access = assertWorkspaceMember(user, requestedId);
  if (!access) {
    return { error: fail('You do not have access to this workspace', 403) };
  }
  return { user, workspaceId: access.workspaceId, role: access.role };
}

export function parseIntId(raw: string): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}
