import { Suspense } from 'react';
import { ResetPasswordView } from '@/features/auth/ResetPasswordView';

export const dynamic = 'force-dynamic';

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-[100dvh] bg-surface-container" />}>
      <ResetPasswordView />
    </Suspense>
  );
}
