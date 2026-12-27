import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthView } from '@/features/auth/AuthView';
import { getSessionUserServer } from '@/lib/auth/session';

export const metadata: Metadata = {
  title: 'Sign In',
};

export default async function LoginPage() {
  const user = await getSessionUserServer();
  if (user) redirect('/');
  return <AuthView mode="login" />;
}
