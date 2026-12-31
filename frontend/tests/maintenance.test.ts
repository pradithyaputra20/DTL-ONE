import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { createIsolatedTestDb } from '../src/lib/db/client';
import {
  buildMaintenanceHistoryXlsx,
  buildMaintenanceReportXlsx,
  buildVehicleHistoryXlsx,
  UNIFIED_MAINTENANCE_EXPORT_HEADERS,
} from '../src/lib/maintenance/export';
import {
  computeDeadlineInfo,
  getMaintenanceDashboard,
  getMaintenanceReport,
  getStockStatus,
  getVehicleCalendarEvents,
  listMaintenanceTransactions,
  MaintenanceError,
  mapVehicleRow,
  recordStockIn,
  recordStockOut,
} from '../src/lib/maintenance/inventory';

test('stock status and KIR/STNK deadline indicators work accurately', () => {
  assert.equal(getStockStatus(0, 5), 'out_of_stock');
  assert.equal(getStockStatus(-1, 5), 'out_of_stock');
  assert.equal(getStockStatus(5, 5), 'low_stock');
  assert.equal(getStockStatus(12, 5), 'normal');

  const expired = computeDeadlineInfo('2026-12-20', 180, [30, 14, 7, 1], '2026-12-30');
  assert.equal(expired.status, 'expired');
  assert.equal(expired.daysRemaining, -10);
  assert.equal(expired.progressPercent, 100);

  const approaching = computeDeadlineInfo('2027-01-10', 180, [30, 14, 7, 1], '2026-12-30');
  assert.equal(approaching.status, 'approaching');
  assert.equal(approaching.daysRemaining, 11);

  const safe = computeDeadlineInfo('2027-06-01', 365, [30, 14, 7, 1], '2026-12-30');
  assert.equal(safe.status, 'safe');
  assert.ok(safe.daysRemaining > 30);
});

test('Stock In, multi-item Stock Out, and atomic over-stock rejection work properly', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const wsRow = (await db.get<{ id: number; owner_user_id: number }>(
    'SELECT id, owner_user_id FROM workspaces ORDER BY id ASC LIMIT 1'
  ))!;
  const wsId = Number(wsRow.id);
  const userId = Number(wsRow.owner_user_id);

  const oli = (await db.get<{ id: number; category_id: number; current_stock: number }>(
    "SELECT id, category_id, current_stock FROM spareparts WHERE workspace_id = ? AND name = 'Oli Mesin'",
    wsId
  ))!;
  const filter = (await db.get<{ id: number; category_id: number; current_stock: number }>(
    "SELECT id, category_id, current_stock FROM spareparts WHERE workspace_id = ? AND name = 'Filter Oli'",
    wsId
  ))!;
  const aki = (await db.get<{ id: number; category_id: number; current_stock: number }>(
    "SELECT id, category_id, current_stock FROM spareparts WHERE workspace_id = ? AND name = 'Aki 12V 100Ah'",
    wsId
  ))!;
  const vehicle = (await db.get<{ id: number; driver: string }>(
    'SELECT id, driver FROM vehicles WHERE workspace_id = ? ORDER BY id ASC LIMIT 1',
    wsId
  ))!;

  const inTx = await recordStockIn(db, {
    workspaceId: wsId,
    userId,
    categoryId: oli.category_id,
    sparepartId: oli.id,
    quantity: 25.5,
    date: '2026-12-30',
    time: '09:00',
    supplierName: 'PT Sumber Oli Jaya',
    supplierOrigin: 'Surabaya',
    invoiceNumber: 'INV/2026/12/001',
    description: 'Restock drum',
  });
  assert.equal(inTx.type, 'stock_in');
  assert.equal(inTx.supplierName, 'PT Sumber Oli Jaya');
  assert.equal(inTx.supplierOrigin, 'Surabaya');
  assert.equal(inTx.invoiceNumber, 'INV/2026/12/001');
  const oliAfterIn = (await db.get<{ current_stock: number }>(
    'SELECT current_stock FROM spareparts WHERE id = ?',
    oli.id
  ))!;
  assert.equal(oliAfterIn.current_stock, oli.current_stock + 25.5);

  await assert.rejects(
    async () =>
      recordStockOut(db, {
        workspaceId: wsId,
        userId,
        vehicleId: vehicle.id,
        driverName: vehicle.driver,
        date: '2026-12-30',
        time: '10:00',
        items: [
          { categoryId: oli.category_id, sparepartId: oli.id, quantity: 5 },
          { categoryId: aki.category_id, sparepartId: aki.id, quantity: 1 },
        ],
      }),
    MaintenanceError
  );

  const oliAfterFail = (await db.get<{ current_stock: number }>(
    'SELECT current_stock FROM spareparts WHERE id = ?',
    oli.id
  ))!;
  assert.equal(oliAfterFail.current_stock, oliAfterIn.current_stock);

  await assert.rejects(
    async () =>
      recordStockOut(db, {
        workspaceId: wsId,
        userId,
        vehicleId: vehicle.id,
        driverName: vehicle.driver,
        date: '2026-12-30',
        time: '10:10',
        items: [
          { categoryId: filter.category_id, sparepartId: filter.id, quantity: filter.current_stock - 2 },
          { categoryId: filter.category_id, sparepartId: filter.id, quantity: 5 },
        ],
      }),
    MaintenanceError
  );

  const outTx = await recordStockOut(db, {
    workspaceId: wsId,
    userId,
    vehicleId: vehicle.id,
    driverName: vehicle.driver,
    date: '2026-12-30',
    time: '11:00',
    description: 'Combined service',
    items: [
      { categoryId: oli.category_id, sparepartId: oli.id, quantity: 10 },
      { categoryId: filter.category_id, sparepartId: filter.id, quantity: 2 },
    ],
  });
  assert.equal(outTx.items.length, 2);

  const oliAfterOut = (await db.get<{ current_stock: number }>(
    'SELECT current_stock FROM spareparts WHERE id = ?',
    oli.id
  ))!;
  const filterAfterOut = (await db.get<{ current_stock: number }>(
    'SELECT current_stock FROM spareparts WHERE id = ?',
    filter.id
  ))!;
  assert.equal(oliAfterOut.current_stock, oliAfterIn.current_stock - 10);
  assert.equal(filterAfterOut.current_stock, filter.current_stock - 2);

  const dash = await getMaintenanceDashboard(db, wsId);
  assert.ok(dash.summary.totalSparepartTypes >= 8);
  assert.ok(dash.summary.totalVehicles >= 4);

  const calEvents = await getVehicleCalendarEvents(db, wsId, '2020-01-01', '2030-12-31');
  assert.ok(calEvents.some((e) => e.eventType === 'kir_due'));
  assert.ok(calEvents.some((e) => e.eventType === 'stnk_due'));
  assert.ok(calEvents.some((e) => e.eventType === 'kir_reminder'));
});

test('Maintenance Center Excel exports share unified In/Out format with supplier/invoice and ZERO price columns', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const wsRow = (await db.get<{ id: number; owner_user_id: number }>(
    'SELECT id, owner_user_id FROM workspaces ORDER BY id ASC LIMIT 1'
  ))!;
  const wsId = Number(wsRow.id);
  const userId = Number(wsRow.owner_user_id);

  const oli = (await db.get<{ id: number; category_id: number }>(
    "SELECT id, category_id FROM spareparts WHERE workspace_id = ? AND name = 'Oli Mesin'",
    wsId
  ))!;
  await recordStockIn(db, {
    workspaceId: wsId,
    userId,
    categoryId: oli.category_id,
    sparepartId: oli.id,
    quantity: 12,
    date: '2026-12-31',
    time: '08:30',
    supplierName: 'CV Nusantara Part',
    supplierOrigin: 'Jakarta',
    invoiceNumber: 'INV-MC-999',
    description: 'Bulk delivery',
  });

  const { transactions } = await listMaintenanceTransactions(db, wsId, { limit: 50 });
  const vRow = (await db.get<Record<string, unknown>>('SELECT * FROM vehicles WHERE workspace_id = ? LIMIT 1', wsId))!;
  const vehicle = mapVehicleRow(vRow);
  const report = await getMaintenanceReport(db, wsId, { granularity: 'custom', startDate: '2020-01-01', endDate: '2030-12-31' });

  const bannedWords = ['price', 'cost', 'harga', 'biaya', 'amount', 'rupiah', 'subtotal'];
  const expectedHeaders = [...UNIFIED_MAINTENANCE_EXPORT_HEADERS];

  const histBuf = await buildMaintenanceHistoryXlsx(transactions);
  const histWb = new ExcelJS.Workbook();
  await histWb.xlsx.load(histBuf.buffer.slice(histBuf.byteOffset, histBuf.byteOffset + histBuf.byteLength) as ArrayBuffer);
  const histSheet = histWb.getWorksheet('Maintenance History')!;
  const histHeaders = (histSheet.getRow(1).values as Array<string | undefined>).slice(1);
  assert.deepEqual(histHeaders, expectedHeaders);
  for (const h of histHeaders) {
    assert.ok(!bannedWords.some((b) => String(h).toLowerCase().includes(b)), `Unexpected money column: ${h}`);
  }

  // Verify Stock In row has 'In', blank Plat Nomor, Supplier (Origin), and exact Invoice Number
  let foundIn = false;
  let foundOut = false;
  histSheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const vals = row.values as Array<unknown>;
    if (vals[4] === 'In' && vals[5] === 'INV-MC-999') {
      foundIn = true;
      assert.equal(vals[6] ?? '', '');
      assert.equal(vals[7], 'CV Nusantara Part (Jakarta)');
    }
    if (vals[4] === 'Out') {
      foundOut = true;
      assert.ok(typeof vals[6] === 'string' && String(vals[6]).length > 0);
      assert.ok(typeof vals[7] === 'string' && String(vals[7]).length > 0);
    }
  });
  assert.equal(foundIn, true, 'Expected Stock In row with supplier and invoice number');
  assert.equal(foundOut, true, 'Expected Stock Out row with plate number and driver');

  const vehBuf = await buildVehicleHistoryXlsx(vehicle, transactions.filter((t) => t.vehicleId === vehicle.id));
  const vehWb = new ExcelJS.Workbook();
  await vehWb.xlsx.load(vehBuf.buffer.slice(vehBuf.byteOffset, vehBuf.byteOffset + vehBuf.byteLength) as ArrayBuffer);
  const vehHeaders = (vehWb.getWorksheet('Vehicle History')!.getRow(1).values as Array<string | undefined>).slice(1);
  assert.deepEqual(vehHeaders, expectedHeaders);

  const repBuf = await buildMaintenanceReportXlsx(report, 'ALL', transactions);
  const repWb = new ExcelJS.Workbook();
  await repWb.xlsx.load(repBuf.buffer.slice(repBuf.byteOffset, repBuf.byteOffset + repBuf.byteLength) as ArrayBuffer);
  const repTxSheet = repWb.getWorksheet('Transactions (In & Out)');
  assert.ok(repTxSheet, 'Expected synced Transactions (In & Out) worksheet in report export');
  const repTxHeaders = (repTxSheet.getRow(1).values as Array<string | undefined>).slice(1);
  assert.deepEqual(repTxHeaders, expectedHeaders);
  for (const ws of repWb.worksheets) {
    const hdrs = (ws.getRow(1).values as Array<string | undefined>).slice(1);
    for (const h of hdrs) {
      assert.ok(!bannedWords.some((b) => String(h).toLowerCase().includes(b)), `Unexpected money column in ${ws.name}: ${h}`);
    }
  }
});
