import type { Metadata } from 'next';
import { AssetsView } from '@/features/assets/AssetsView';

export const metadata: Metadata = {
  title: 'Assets & Investments',
};

export default function AssetsPage() {
  return <AssetsView />;
}
