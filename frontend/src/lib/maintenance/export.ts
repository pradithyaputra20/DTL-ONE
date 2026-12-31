import ExcelJS from 'exceljs';
import type {
  MaintenanceReportData,
  MaintenanceTransactionRecord,
  VehicleRecord,
} from '@/types/maintenance';

export const UNIFIED_MAINTENANCE_EXPORT_HEADERS = [
  'No',
  'Tanggal',
  'Jam',
  'Jenis Maintenance (In/Out)',
  'Nomor Invoice',
  'Plat Nomor',
  'Driver/Supplier',
  'Category',
  'Nama Sparepart',
  'Jumlah',
  'Keterangan',
  'Bukti',
] as const;

function styleHeaderRow(row: ExcelJS.Row): void {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1B1E17' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
}

export function formatDriverOrSupplier(
  tx: MaintenanceTransactionRecord,
  fallbackVehicle?: VehicleRecord
): string {
  if (tx.type === 'stock_in') {
    const name = tx.supplierName?.trim() || '';
    const origin = tx.supplierOrigin?.trim() || '';
    if (name && origin) return `${name} (${origin})`;
    if (name) return name;
    if (origin) return origin;
    return '-';
  }
  return tx.driverName?.trim() || fallbackVehicle?.driver?.trim() || '-';
}

function populateUnifiedMaintenanceSheet(
  sheet: ExcelJS.Worksheet,
  transactions: MaintenanceTransactionRecord[],
  fallbackVehicle?: VehicleRecord
): void {
  sheet.columns = [
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[0], key: 'no', width: 6 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[1], key: 'tanggal', width: 14 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[2], key: 'jam', width: 10 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[3], key: 'jenis', width: 26 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[4], key: 'invoice', width: 20 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[5], key: 'plat', width: 16 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[6], key: 'actor', width: 28 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[7], key: 'category', width: 18 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[8], key: 'sparepart', width: 26 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[9], key: 'jumlah', width: 16 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[10], key: 'keterangan', width: 32 },
    { header: UNIFIED_MAINTENANCE_EXPORT_HEADERS[11], key: 'bukti', width: 24 },
  ];
  styleHeaderRow(sheet.getRow(1));

  const qtyFmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 });
  let rowNum = 1;

  for (const tx of transactions) {
    const isIn = tx.type === 'stock_in';
    const jenisLabel = isIn ? 'In' : 'Out';
    const invoiceText = tx.invoiceNumber?.trim() || '-';
    // Stock In intentionally leaves Plat Nomor blank.
    const plateText = isIn ? '' : tx.plateNumber || fallbackVehicle?.plateNumber || '-';
    const actorText = formatDriverOrSupplier(tx, fallbackVehicle);
    const evidenceText =
      tx.attachments.length > 0 ? tx.attachments.map((a) => a.fileName).join(', ') : '-';

    if (tx.items.length === 0) {
      sheet.addRow({
        no: rowNum++,
        tanggal: tx.transactionDate,
        jam: tx.transactionTime,
        jenis: jenisLabel,
        invoice: invoiceText,
        plat: plateText,
        actor: actorText,
        category: '-',
        sparepart: '-',
        jumlah: '-',
        keterangan: tx.description || '-',
        bukti: evidenceText,
      });
      continue;
    }

    for (const item of tx.items) {
      sheet.addRow({
        no: rowNum++,
        tanggal: tx.transactionDate,
        jam: tx.transactionTime,
        jenis: jenisLabel,
        invoice: invoiceText,
        plat: plateText,
        actor: actorText,
        category: item.categoryName,
        sparepart: item.sparepartName,
        jumlah: `${qtyFmt.format(item.quantity)} ${item.unit}`,
        keterangan: tx.description || '-',
        bukti: evidenceText,
      });
    }
  }

  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

/**
 * Generates Maintenance Center History Excel export (Stock In & Stock Out).
 * Uses unified quantity-only columns with zero price/cost fields.
 */
export async function buildMaintenanceHistoryXlsx(
  transactions: MaintenanceTransactionRecord[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DTL ONE Maintenance Center';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Maintenance History');
  populateUnifiedMaintenanceSheet(sheet, transactions);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Generates Vehicle Maintenance History Excel export using the unified format.
 */
export async function buildVehicleHistoryXlsx(
  vehicle: VehicleRecord,
  transactions: MaintenanceTransactionRecord[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DTL ONE Maintenance Center';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Vehicle History');
  populateUnifiedMaintenanceSheet(sheet, transactions, vehicle);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Generates Maintenance Center Summary Report Excel export (quantity-only),
 * including a synchronized "Transactions (In & Out)" sheet matching the unified format.
 */
export async function buildMaintenanceReportXlsx(
  report: MaintenanceReportData,
  filterLabel: string,
  transactions: MaintenanceTransactionRecord[] = []
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DTL ONE Maintenance Center';
  wb.created = new Date();

  const summarySheet = wb.addWorksheet('Summary');
  summarySheet.columns = [
    { header: 'Metric', key: 'metric', width: 34 },
    { header: 'Value', key: 'value', width: 22 },
  ];
  styleHeaderRow(summarySheet.getRow(1));
  summarySheet.addRow({ metric: 'Report Filter', value: filterLabel });
  summarySheet.addRow({ metric: 'Period', value: `${report.startDate} s/d ${report.endDate}` });
  summarySheet.addRow({ metric: 'Total Stock In Transactions', value: report.summary.totalStockInTx });
  summarySheet.addRow({ metric: 'Total Stock In Quantity', value: report.summary.totalStockInQty });
  summarySheet.addRow({ metric: 'Total Stock Out Transactions', value: report.summary.totalStockOutTx });
  summarySheet.addRow({ metric: 'Total Stock Out Quantity', value: report.summary.totalStockOutQty });
  summarySheet.addRow({ metric: 'Current Total Stock Quantity', value: report.summary.currentStockQty });
  summarySheet.addRow({ metric: 'Low / Out of Stock Spareparts', value: report.summary.lowStockCount });

  const txSheet = wb.addWorksheet('Transactions (In & Out)');
  populateUnifiedMaintenanceSheet(txSheet, transactions);

  const topSheet = wb.addWorksheet('Top Used Spareparts');
  topSheet.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Sparepart', key: 'name', width: 26 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Quantity Used', key: 'qty', width: 16 },
    { header: 'Unit', key: 'unit', width: 10 },
    { header: 'Usage Count', key: 'count', width: 14 },
  ];
  styleHeaderRow(topSheet.getRow(1));
  report.topUsedSpareparts.forEach((it, idx) => {
    const r = topSheet.addRow({
      no: idx + 1,
      name: it.sparepartName,
      category: it.categoryName,
      qty: it.totalOutQty,
      unit: it.unit,
      count: it.usageCount,
    });
    r.getCell('qty').numFmt = '#,##0.####';
  });

  const vehicleSheet = wb.addWorksheet('Usage By Vehicle');
  vehicleSheet.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Plat Nomor', key: 'plate', width: 16 },
    { header: 'Vehicle Name', key: 'name', width: 24 },
    { header: 'Driver', key: 'driver', width: 20 },
    { header: 'Transactions', key: 'txCount', width: 14 },
    { header: 'Total Qty Used', key: 'totalQty', width: 16 },
  ];
  styleHeaderRow(vehicleSheet.getRow(1));
  report.vehicleUsage.forEach((v, idx) => {
    const r = vehicleSheet.addRow({
      no: idx + 1,
      plate: v.plateNumber,
      name: v.vehicleName,
      driver: v.driver,
      txCount: v.txCount,
      totalQty: v.totalOutQty,
    });
    r.getCell('totalQty').numFmt = '#,##0.####';
  });

  const lowSheet = wb.addWorksheet('Low Stock Alert');
  lowSheet.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Sparepart', key: 'name', width: 26 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Current Stock', key: 'current', width: 14 },
    { header: 'Minimum Stock', key: 'min', width: 14 },
    { header: 'Unit', key: 'unit', width: 10 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  styleHeaderRow(lowSheet.getRow(1));
  report.lowStockSpareparts.forEach((s, idx) => {
    lowSheet.addRow({
      no: idx + 1,
      name: s.name,
      category: s.categoryName,
      current: s.currentStock,
      min: s.minStock,
      unit: s.unit,
      status: s.status === 'out_of_stock' ? 'Out of Stock' : 'Low Stock',
    });
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
