import { VehicleDetailView } from '@/features/maintenance/VehicleDetailView';

export const dynamic = 'force-dynamic';

export default async function VehicleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <VehicleDetailView vehicleId={Number(id)} />;
}
