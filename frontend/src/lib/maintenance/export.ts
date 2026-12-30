import ExcelJS from 'exceljs';
import type {
  MaintenanceReportData,
  MaintenanceTransactionRecord,
  VehicleRecord,
} from '@/types/maintenance';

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

/**
 * Generates Maintenance Center History Excel export.
 * Intentionally excludes any monetary, price, or cost column per PRD §17.
 */
export async function buildMaintenanceHistoryXlsx(
  transactions: MaintenanceTransactionRecord[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DTL ONE Maintenance Center';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Maintenance History');
  sheet.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Transaction ID', key: 'code', width: 22 },
    { header: 'Type', key: 'type', width: 12 },
    { header: 'Date & Time', key: 'dateTime', width: 20 },
    { header: 'Vehicle', key: 'vehicle', width: 18 },
    { header: 'Sparepart', key: 'sparepart', width: 26 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Quantity', key: 'quantity', width: 12 },
    { header: 'Unit', key: 'unit', width: 10 },
    { header: 'Description', key: 'description', width: 32 },
    { header: 'Evidence', key: 'evidence', width: 24 },
  ];
  styleHeaderRow(sheet.getRow(1));

  let rowNum = 1;
  for (const tx of transactions) {
    const typeLabel = tx.type === 'stock_in' ? 'Stock In' : 'Stock Out';
    const evidenceText =
      tx.attachments.length > 0 ? tx.attachments.map((a) => a.fileName).join(', ') : '-';
    const vehicleText = tx.plateNumber ? `${tx.plateNumber}` : '-';

    if (tx.items.length === 0) {
      sheet.addRow({
        no: rowNum++,
        code: tx.transactionCode,
        type: typeLabel,
        dateTime: `${tx.transactionDate} ${tx.transactionTime}`,
        vehicle: vehicleText,
        sparepart: '-',
        category: '-',
        quantity: 0,
        unit: '-',
        description: tx.description || '-',
        evidence: evidenceText,
      });
      continue;
    }

    for (const item of tx.items) {
      const row = sheet.addRow({
        no: rowNum++,
        code: tx.transactionCode,
        type: typeLabel,
        dateTime: `${tx.transactionDate} ${tx.transactionTime}`,
        vehicle: vehicleText,
        sparepart: item.sparepartName,
        category: item.categoryName,
        quantity: item.quantity,
        unit: item.unit,
        description: tx.description || '-',
        evidence: evidenceText,
      });
      row.getCell('quantity').numFmt = '#,##0.####';
    }
  }

  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Generates Vehicle Maintenance History Excel export.
 * Exact required columns per PRD §17.1 (ZERO price/cost columns).
 */
export async function buildVehicleHistoryXlsx(
  vehicle: VehicleRecord,
  transactions: MaintenanceTransactionRecord[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DTL ONE Maintenance Center';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Vehicle History');
  sheet.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Plat Nomor', key: 'plate', width: 16 },
    { header: 'Sopir', key: 'driver', width: 20 },
    { header: 'Tanggal & Jam', key: 'dateTime', width: 20 },
    { header: 'Kebutuhan', key: 'item', width: 28 },
    { header: 'Jumlah', key: 'qty', width: 16 },
    { header: 'Keterangan', key: 'notes', width: 32 },
    { header: 'Bukti', key: 'evidence', width: 24 },
  ];
  styleHeaderRow(sheet.getRow(1));

  let rowNum = 1;
  for (const tx of transactions) {
    const evidenceText =
      tx.attachments.length > 0 ? tx.attachments.map((a) => a.fileName).join(', ') : '-';
    for (const item of tx.items) {
      sheet.addRow({
        no: rowNum++,
        plate: vehicle.plateNumber,
        driver: tx.driverName || vehicle.driver,
        dateTime: `${tx.transactionDate} ${tx.transactionTime}`,
        item: `${item.sparepartName} (${item.categoryName})`,
        qty: `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(item.quantity)} ${item.unit}`,
        notes: tx.description || '-',
        evidence: evidenceText,
      });
    }
  }

  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Generates Maintenance Center Summary Report Excel export (quantity-only).
 */
export async function buildMaintenanceReportXlsx(
  report: MaintenanceReportData,
  filterLabel: string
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
