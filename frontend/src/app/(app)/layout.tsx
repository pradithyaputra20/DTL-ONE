import { redirect } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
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
  return <AppShell initialUser={user}>{children}</AppShell>;
}
