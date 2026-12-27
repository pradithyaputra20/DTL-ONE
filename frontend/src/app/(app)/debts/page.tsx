import type { Metadata } from 'next';
import { DebtsView } from '@/features/debts/DebtsView';

export const metadata: Metadata = {
  title: 'Debts & Receivables',
};

export default function DebtsPage() {
  return <DebtsView />;
}
