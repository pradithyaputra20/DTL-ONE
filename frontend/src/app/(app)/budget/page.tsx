import type { Metadata } from 'next';
import { BudgetView } from '@/features/budget/BudgetView';

export const metadata: Metadata = {
  title: 'Budget & Categories',
};

export default function BudgetPage() {
  return <BudgetView />;
}
