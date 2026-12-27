import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TransactionsView } from '@/features/transactions/TransactionsView';
import { LoadingSkeleton } from '@/components/ui/StateViews';

export const metadata: Metadata = {
  title: 'Transactions',
};

export default function TransactionsPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} height="h-14" />}>
      <TransactionsView />
    </Suspense>
  );
}
