import { NextRequest, NextResponse } from 'next/server';
import { assertWorkspaceMember, getSessionUserFromRequest } from '@/lib/auth/session';
import { toMinor } from '@/lib/finance/money';
import type { SessionUser, UserRole } from '@/types/finance';

export function resolveMinorAmount(minor: unknown, major: unknown): number | undefined {
  if (minor !== undefined && minor !== null && minor !== '') {
    const n = Number(minor);
    return Number.isFinite(n) ? Math.round(n) : NaN;
  }
  if (major !== undefined && major !== null && major !== '') {
    const n = Number(major);
    return Number.isFinite(n) ? toMinor(n) : NaN;
  }
  return undefined;
}

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

export function ok<T>(data: T, message = 'OK', status = 200) {
  return NextResponse.json(
    { success: true, message, data },
    { status, headers: NO_STORE_HEADERS }
  );
}

export function fail(message: string, status = 400, errors?: Record<string, string[]>) {
  return NextResponse.json(
    { success: false, message, ...(errors ? { errors } : {}) },
    { status, headers: NO_STORE_HEADERS }
  );
}

export async function requireAuth(req: NextRequest): Promise<
  | { user: SessionUser; workspaceId: number; role: UserRole; error?: undefined }
  | { error: NextResponse; user?: undefined; workspaceId?: undefined; role?: undefined }
> {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return { error: fail('Authentication required', 401) };
  }
  const wsParam = req.nextUrl.searchParams.get('workspaceId') ?? req.headers.get('x-workspace-id');
  const requestedId = wsParam ? Number(wsParam) : null;
  const access = await assertWorkspaceMember(user, requestedId);
  if (!access) {
    return { error: fail('You do not have access to this workspace', 403) };
  }
  return { user, workspaceId: access.workspaceId, role: access.role };
}

export async function requireSuperAdmin(req: NextRequest): Promise<
  | { user: SessionUser; workspaceId: number; role: UserRole; error?: undefined }
  | { error: NextResponse; user?: undefined; workspaceId?: undefined; role?: undefined }
> {
  const auth = await requireAuth(req);
  if (auth.error) return auth;
  if (auth.user.role !== 'super_admin') {
    return { error: fail('Super Admin authorization required', 403) };
  }
  return auth;
}

export function parseIntId(raw: string): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}
