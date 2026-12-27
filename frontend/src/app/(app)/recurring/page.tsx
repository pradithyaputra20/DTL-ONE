import type { Metadata } from 'next';
import { RecurringView } from '@/features/recurring/RecurringView';

export const metadata: Metadata = {
  title: 'Recurring & Installments',
};

export default function RecurringPage() {
  return <RecurringView />;
}
