import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { canAccessPath, getHomePathForRole } from '@/lib/auth/roles';
import { getSessionUserServer } from '@/lib/auth/session';

export default async function AppGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUserServer();
  if (!user) {
    redirect('/login');
  }

  const reqHeaders = await headers();
  const pathname = reqHeaders.get('x-dtl-pathname') || '/';
  if (!canAccessPath(user.role, pathname)) {
    redirect(getHomePathForRole(user.role));
  }

  return <AppShell initialUser={user}>{children}</AppShell>;
}
