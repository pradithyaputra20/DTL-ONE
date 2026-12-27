import type { Metadata } from 'next';
import { SplitBillsView } from '@/features/split-bills/SplitBillsView';

export const metadata: Metadata = {
  title: 'Split Bills',
};

export default function SplitBillsPage() {
  return <SplitBillsView />;
}
