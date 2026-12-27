import type { Metadata } from 'next';
import { ReportsView } from '@/features/reports/ReportsView';

export const metadata: Metadata = {
  title: 'Financial Reports',
};

export default function ReportsPage() {
  return <ReportsView />;
}
