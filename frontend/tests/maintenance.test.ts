import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { createIsolatedTestDb } from '../src/lib/db/client';
import {
  buildMaintenanceHistoryXlsx,
  buildMaintenanceReportXlsx,
  buildVehicleHistoryXlsx,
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

test('Stock In, multi-item Stock Out, and atomic over-stock rejection work properly', () => {
  const db = createIsolatedTestDb(':memory:');
  const wsRow = db.prepare('SELECT id, owner_user_id FROM workspaces ORDER BY id ASC LIMIT 1').get() as {
    id: number;
    owner_user_id: number;
  };
  const wsId = Number(wsRow.id);
  const userId = Number(wsRow.owner_user_id);

  const oli = db
    .prepare("SELECT id, category_id, current_stock FROM spareparts WHERE workspace_id = ? AND name = 'Oli Mesin'")
    .get(wsId) as { id: number; category_id: number; current_stock: number };
  const filter = db
    .prepare("SELECT id, category_id, current_stock FROM spareparts WHERE workspace_id = ? AND name = 'Filter Oli'")
    .get(wsId) as { id: number; category_id: number; current_stock: number };
  const aki = db
    .prepare("SELECT id, category_id, current_stock FROM spareparts WHERE workspace_id = ? AND name = 'Aki 12V 100Ah'")
    .get(wsId) as { id: number; category_id: number; current_stock: number };
  const vehicle = db
    .prepare('SELECT id, driver FROM vehicles WHERE workspace_id = ? ORDER BY id ASC LIMIT 1')
    .get(wsId) as { id: number; driver: string };

  // Stock In increases quantity
  const inTx = recordStockIn(db, {
    workspaceId: wsId,
    userId,
    categoryId: oli.category_id,
    sparepartId: oli.id,
    quantity: 25.5,
    date: '2026-12-30',
    time: '09:00',
    description: 'Restock drum',
  });
  assert.equal(inTx.type, 'stock_in');
  const oliAfterIn = db.prepare('SELECT current_stock FROM spareparts WHERE id = ?').get(oli.id) as {
    current_stock: number;
  };
  assert.equal(oliAfterIn.current_stock, oli.current_stock + 25.5);

  // Over-stock on second row or duplicate rows MUST reject the entire transaction with ZERO partial saves
  assert.throws(
    () =>
      recordStockOut(db, {
        workspaceId: wsId,
        userId,
        vehicleId: vehicle.id,
        driverName: vehicle.driver,
        date: '2026-12-30',
        time: '10:00',
        items: [
          { categoryId: oli.category_id, sparepartId: oli.id, quantity: 5 },
          { categoryId: aki.category_id, sparepartId: aki.id, quantity: 1 }, // out of stock!
        ],
      }),
    MaintenanceError
  );

  // Oli stock must remain untouched after rolled-back Stock Out
  const oliAfterFail = db.prepare('SELECT current_stock FROM spareparts WHERE id = ?').get(oli.id) as {
    current_stock: number;
  };
  assert.equal(oliAfterFail.current_stock, oliAfterIn.current_stock);

  // Duplicate sparepart rows whose sum exceeds available stock must also be rejected atomically
  assert.throws(
    () =>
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

  // Valid multi-item Stock Out commits atomically
  const outTx = recordStockOut(db, {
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

  const oliAfterOut = db.prepare('SELECT current_stock FROM spareparts WHERE id = ?').get(oli.id) as {
    current_stock: number;
  };
  const filterAfterOut = db.prepare('SELECT current_stock FROM spareparts WHERE id = ?').get(filter.id) as {
    current_stock: number;
  };
  assert.equal(oliAfterOut.current_stock, oliAfterIn.current_stock - 10);
  assert.equal(filterAfterOut.current_stock, filter.current_stock - 2);

  // Dashboard, report, and calendar integration return real data
  const dash = getMaintenanceDashboard(db, wsId);
  assert.ok(dash.summary.totalSparepartTypes >= 8);
  assert.ok(dash.summary.totalVehicles >= 4);

  const calEvents = getVehicleCalendarEvents(db, wsId, '2020-01-01', '2030-12-31');
  assert.ok(calEvents.some((e) => e.eventType === 'kir_due'));
  assert.ok(calEvents.some((e) => e.eventType === 'stnk_due'));
  assert.ok(calEvents.some((e) => e.eventType === 'kir_reminder'));
});

test('Maintenance Center Excel exports have exact PRD headers and ZERO price/cost columns', async () => {
  const db = createIsolatedTestDb(':memory:');
  const wsRow = db.prepare('SELECT id FROM workspaces ORDER BY id ASC LIMIT 1').get() as { id: number };
  const wsId = Number(wsRow.id);
  const { transactions } = listMaintenanceTransactions(db, wsId, { limit: 50 });
  const vRow = db.prepare('SELECT * FROM vehicles WHERE workspace_id = ? LIMIT 1').get(wsId) as Record<string, unknown>;
  const vehicle = mapVehicleRow(vRow);
  const report = getMaintenanceReport(db, wsId, { granularity: 'custom', startDate: '2020-01-01', endDate: '2030-12-31' });

  const bannedWords = ['price', 'cost', 'harga', 'biaya', 'amount', 'rupiah', 'subtotal'];

  // History XLSX
  const histBuf = await buildMaintenanceHistoryXlsx(transactions);
  const histWb = new ExcelJS.Workbook();
  await histWb.xlsx.load(histBuf.buffer.slice(histBuf.byteOffset, histBuf.byteOffset + histBuf.byteLength) as ArrayBuffer);
  const histHeaders = (histWb.getWorksheet('Maintenance History')!.getRow(1).values as Array<string | undefined>).slice(1);
  assert.deepEqual(histHeaders, [
    'No',
    'Transaction ID',
    'Type',
    'Date & Time',
    'Vehicle',
    'Sparepart',
    'Category',
    'Quantity',
    'Unit',
    'Description',
    'Evidence',
  ]);
  for (const h of histHeaders) {
    assert.ok(!bannedWords.some((b) => String(h).toLowerCase().includes(b)), `Unexpected money column: ${h}`);
  }

  // Vehicle History XLSX
  const vehBuf = await buildVehicleHistoryXlsx(vehicle, transactions.filter((t) => t.vehicleId === vehicle.id));
  const vehWb = new ExcelJS.Workbook();
  await vehWb.xlsx.load(vehBuf.buffer.slice(vehBuf.byteOffset, vehBuf.byteOffset + vehBuf.byteLength) as ArrayBuffer);
  const vehHeaders = (vehWb.getWorksheet('Vehicle History')!.getRow(1).values as Array<string | undefined>).slice(1);
  assert.deepEqual(vehHeaders, [
    'No',
    'Plat Nomor',
    'Sopir',
    'Tanggal & Jam',
    'Kebutuhan',
    'Jumlah',
    'Keterangan',
    'Bukti',
  ]);

  // Report XLSX
  const repBuf = await buildMaintenanceReportXlsx(report, 'ALL');
  const repWb = new ExcelJS.Workbook();
  await repWb.xlsx.load(repBuf.buffer.slice(repBuf.byteOffset, repBuf.byteOffset + repBuf.byteLength) as ArrayBuffer);
  for (const ws of repWb.worksheets) {
    const hdrs = (ws.getRow(1).values as Array<string | undefined>).slice(1);
    for (const h of hdrs) {
      assert.ok(!bannedWords.some((b) => String(h).toLowerCase().includes(b)), `Unexpected money column in ${ws.name}: ${h}`);
    }
  }
});
