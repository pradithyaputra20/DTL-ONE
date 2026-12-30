import { Suspense } from 'react';
import { VerifyEmailView } from '@/features/auth/VerifyEmailView';

export const dynamic = 'force-dynamic';

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="min-h-[100dvh] bg-surface-container" />}>
      <VerifyEmailView />
    </Suspense>
  );
}
