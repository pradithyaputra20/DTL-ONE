import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import type { NotificationRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const db = getDb();
  const rows = db
    .prepare(`
      SELECT id, title, message, notification_type, read_at, created_at
      FROM notifications
      WHERE user_id = ? AND (workspace_id = ? OR workspace_id IS NULL)
      ORDER BY created_at DESC, id DESC
      LIMIT 50
    `)
    .all(auth.user.id, auth.workspaceId) as Array<{
    id: number;
    title: string;
    message: string;
    notification_type: string;
    read_at: string | null;
    created_at: string;
  }>;

  const notifications: NotificationRecord[] = rows.map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    message: String(r.message),
    notificationType: String(r.notification_type) as NotificationRecord['notificationType'],
    isRead: Boolean(r.read_at),
    createdAt: String(r.created_at),
  }));

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  return ok({ notifications, unreadCount });
}

export async function PATCH(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    id?: unknown;
    markAllRead?: unknown;
    all?: unknown;
  } | null;

  const db = getDb();
  const now = new Date().toISOString();

  if (body?.markAllRead === true || body?.all === true) {
    db.prepare(`
      UPDATE notifications
      SET read_at = ?
      WHERE user_id = ? AND read_at IS NULL AND (workspace_id = ? OR workspace_id IS NULL)
    `).run(now, auth.user.id, auth.workspaceId);
  } else {
    const id = Number(body?.id);
    if (!Number.isInteger(id) || id <= 0) {
      return fail('Provide a valid notification id or markAllRead: true', 400);
    }
    const res = db
      .prepare(`
        UPDATE notifications
        SET read_at = ?
        WHERE id = ? AND user_id = ? AND (workspace_id = ? OR workspace_id IS NULL)
      `)
      .run(now, id, auth.user.id, auth.workspaceId);
    if (Number(res.changes) === 0) {
      return fail('Notification not found', 404);
    }
  }

  const unreadRow = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM notifications
      WHERE user_id = ? AND read_at IS NULL AND (workspace_id = ? OR workspace_id IS NULL)
    `)
    .get(auth.user.id, auth.workspaceId) as { cnt: number };

  return ok({ unreadCount: Number(unreadRow.cnt) }, 'Notifications updated');
}
