import type { Metadata } from 'next';
import { ForgotPasswordView } from '@/features/auth/ForgotPasswordView';

export const metadata: Metadata = {
  title: 'Reset Password',
};

export const dynamic = 'force-dynamic';

export default function ForgotPasswordPage() {
  return <ForgotPasswordView />;
}
