import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  DeadlineInfo,
  DeadlineStatus,
  MaintenanceCategoryRecord,
  MaintenanceDashboardData,
  MaintenanceReportData,
  MaintenanceTransactionItemRecord,
  MaintenanceTransactionRecord,
  SparepartItemType,
  SparepartRecord,
  StockStatus,
  VehicleCalendarEvent,
  VehicleRecord,
} from '@/types/maintenance';

export class MaintenanceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function roundQty(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export function getStockStatus(currentStock: number, minStock: number): StockStatus {
  if (currentStock <= 0) return 'out_of_stock';
  if (currentStock <= minStock) return 'low_stock';
  return 'normal';
}

export function todayJakartaDate(): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Jakarta',
  });
  return fmt.format(new Date());
}

export function parseReminderDays(raw: unknown): number[] {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return [30, 14, 7, 1];
    const valid = arr
      .map((v) => Number(v))
      .filter((v) => Number.isInteger(v) && v >= 0 && v <= 365);
    return Array.from(new Set(valid)).sort((a, b) => b - a);
  } catch {
    return [30, 14, 7, 1];
  }
}

export function diffDaysISO(fromDate: string, toDate: string): number {
  const from = new Date(`${fromDate.slice(0, 10)}T00:00:00Z`).getTime();
  const to = new Date(`${toDate.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((to - from) / 86_400_000);
}

export function shiftDateISO(dateIso: string, deltaDays: number): string {
  const dt = new Date(`${dateIso.slice(0, 10)}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function computeDeadlineInfo(
  dueDate: string,
  cycleDays: number,
  reminderDays: number[],
  today = todayJakartaDate()
): DeadlineInfo {
  const cleanDue = dueDate.slice(0, 10);
  const daysRemaining = diffDaysISO(today, cleanDue);
  const maxReminder = reminderDays.length > 0 ? Math.max(...reminderDays) : 30;
  let status: DeadlineStatus = 'safe';
  if (daysRemaining < 0) status = 'expired';
  else if (daysRemaining <= maxReminder) status = 'approaching';

  // Progress represents elapsed portion of the renewal cycle (100% = due or expired).
  const clampedRemaining = Math.max(0, Math.min(cycleDays, daysRemaining));
  const progressPercent =
    daysRemaining < 0
      ? 100
      : Math.max(0, Math.min(100, Math.round(((cycleDays - clampedRemaining) / cycleDays) * 100)));

  let nextReminderDate: string | null = null;
  if (daysRemaining >= 0) {
    const upcoming = [...reminderDays]
      .sort((a, b) => b - a)
      .map((d) => shiftDateISO(cleanDue, -d))
      .find((d) => d >= today);
    nextReminderDate = upcoming ?? cleanDue;
  }

  return {
    dueDate: cleanDue,
    daysRemaining,
    status,
    progressPercent,
    nextReminderDate,
    reminderDays,
  };
}

export function mapCategoryRow(row: Record<string, unknown>): MaintenanceCategoryRecord {
  return {
    id: Number(row.id),
    workspaceId: Number(row.workspace_id),
    name: String(row.name),
    icon: String(row.icon ?? 'package'),
    color: String(row.color ?? '#1B1E17'),
    description: row.description ? String(row.description) : null,
    sparepartCount: Number(row.sparepart_count ?? 0),
    totalQuantity: roundQty(Number(row.total_quantity ?? 0)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapSparepartRow(row: Record<string, unknown>): SparepartRecord {
  const currentStock = roundQty(Number(row.current_stock ?? 0));
  const minStock = roundQty(Number(row.min_stock ?? 0));
  return {
    id: Number(row.id),
    publicId: String(row.public_id),
    workspaceId: Number(row.workspace_id),
    categoryId: Number(row.category_id),
    categoryName: String(row.category_name ?? ''),
    categoryIcon: String(row.category_icon ?? 'package'),
    categoryColor: String(row.category_color ?? '#1B1E17'),
    name: String(row.name),
    icon: row.icon ? String(row.icon) : null,
    itemType: String(row.item_type ?? 'solid') as SparepartItemType,
    unit: String(row.unit),
    currentStock,
    minStock,
    status: getStockStatus(currentStock, minStock),
    description: row.description ? String(row.description) : null,
    imagePath: row.image_path ? String(row.image_path) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapVehicleRow(row: Record<string, unknown>, today = todayJakartaDate()): VehicleRecord {
  const reminderDays = parseReminderDays(row.reminder_days_json);
  const kirDueDate = String(row.kir_due_date).slice(0, 10);
  const stnkDueDate = String(row.stnk_due_date).slice(0, 10);
  return {
    id: Number(row.id),
    publicId: String(row.public_id),
    workspaceId: Number(row.workspace_id),
    plateNumber: String(row.plate_number),
    name: String(row.name),
    vehicleType: String(row.vehicle_type),
    specification: row.specification ? String(row.specification) : null,
    driver: String(row.driver),
    iconType: row.icon_type === 'upload' ? 'upload' : row.icon_type === 'emoji' ? 'emoji' : 'preset',
    iconValue: String(row.icon_value ?? 'truck'),
    kirDueDate,
    stnkDueDate,
    kir: computeDeadlineInfo(kirDueDate, 180, reminderDays, today),
    stnk: computeDeadlineInfo(stnkDueDate, 365, reminderDays, today),
    reminderDays,
    description: row.description ? String(row.description) : null,
    totalMaintenanceCount: Number(row.total_maintenance_count ?? 0),
    totalQuantityUsed: roundQty(Number(row.total_quantity_used ?? 0)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function generateTransactionCode(
  db: DatabaseSync,
  workspaceId: number,
  type: 'stock_in' | 'stock_out',
  dateIso: string
): string {
  const prefix = type === 'stock_in' ? 'MTX-IN' : 'MTX-OUT';
  const ym = dateIso.slice(0, 7).replace('-', '');
  const likePattern = `${prefix}-${ym}-%`;
  const row = db
    .prepare(
      'SELECT COUNT(*) AS cnt FROM maintenance_transactions WHERE workspace_id = ? AND transaction_code LIKE ?'
    )
    .get(workspaceId, likePattern) as { cnt: number };
  const seq = Number(row?.cnt ?? 0) + 1;
  return `${prefix}-${ym}-${String(seq).padStart(3, '0')}`;
}

export function listMaintenanceTransactions(
  db: DatabaseSync,
  workspaceId: number,
  filters: {
    search?: string;
    type?: string;
    categoryId?: number;
    vehicleId?: number;
    startDate?: string;
    endDate?: string;
    limit?: number;
    offset?: number;
  } = {}
): { transactions: MaintenanceTransactionRecord[]; total: number } {
  const where: string[] = ['t.workspace_id = ?'];
  const params: Array<string | number> = [workspaceId];

  if (filters.type === 'stock_in' || filters.type === 'stock_out') {
    where.push('t.type = ?');
    params.push(filters.type);
  }
  if (filters.vehicleId && Number.isInteger(filters.vehicleId)) {
    where.push('t.vehicle_id = ?');
    params.push(filters.vehicleId);
  }
  if (filters.startDate) {
    where.push('t.transaction_date >= ?');
    params.push(filters.startDate.slice(0, 10));
  }
  if (filters.endDate) {
    where.push('t.transaction_date <= ?');
    params.push(filters.endDate.slice(0, 10));
  }
  if (filters.categoryId && Number.isInteger(filters.categoryId)) {
    where.push(
      'EXISTS (SELECT 1 FROM maintenance_transaction_items mi WHERE mi.transaction_id = t.id AND mi.category_id = ?)'
    );
    params.push(filters.categoryId);
  }
  if (filters.search?.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    where.push(`(
      LOWER(t.transaction_code) LIKE ? OR
      LOWER(COALESCE(t.description, '')) LIKE ? OR
      LOWER(COALESCE(t.driver_name, '')) LIKE ? OR
      LOWER(COALESCE(v.plate_number, '')) LIKE ? OR
      EXISTS (
        SELECT 1 FROM maintenance_transaction_items mi
        WHERE mi.transaction_id = t.id AND (
          LOWER(mi.sparepart_name_snapshot) LIKE ? OR
          LOWER(mi.category_name_snapshot) LIKE ?
        )
      )
    )`);
    params.push(q, q, q, q, q, q);
  }

  const whereSql = where.join(' AND ');
  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM maintenance_transactions t LEFT JOIN vehicles v ON v.id = t.vehicle_id WHERE ${whereSql}`
    )
    .get(...params) as { cnt: number };

  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
  const offset = Math.max(filters.offset ?? 0, 0);

  const txRows = db
    .prepare(`
      SELECT t.*, v.plate_number, v.name AS vehicle_name
      FROM maintenance_transactions t
      LEFT JOIN vehicles v ON v.id = t.vehicle_id
      WHERE ${whereSql}
      ORDER BY t.transaction_date DESC, t.transaction_time DESC, t.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, limit, offset) as Array<Record<string, unknown>>;

  if (txRows.length === 0) {
    return { transactions: [], total: Number(countRow?.cnt ?? 0) };
  }

  const txIds = txRows.map((r) => Number(r.id));
  const placeholders = txIds.map(() => '?').join(',');

  const itemRows = db
    .prepare(`
      SELECT * FROM maintenance_transaction_items
      WHERE transaction_id IN (${placeholders})
      ORDER BY id ASC
    `)
    .all(...txIds) as Array<Record<string, unknown>>;

  const attRows = db
    .prepare(`
      SELECT * FROM maintenance_attachments
      WHERE transaction_id IN (${placeholders})
      ORDER BY id ASC
    `)
    .all(...txIds) as Array<Record<string, unknown>>;

  const itemsByTx = new Map<number, MaintenanceTransactionItemRecord[]>();
  for (const r of itemRows) {
    const txId = Number(r.transaction_id);
    const list = itemsByTx.get(txId) ?? [];
    list.push({
      id: Number(r.id),
      transactionId: txId,
      sparepartId: r.sparepart_id ? Number(r.sparepart_id) : null,
      categoryId: r.category_id ? Number(r.category_id) : null,
      quantity: roundQty(Number(r.quantity)),
      unit: String(r.unit),
      sparepartName: String(r.sparepart_name_snapshot),
      categoryName: String(r.category_name_snapshot),
    });
    itemsByTx.set(txId, list);
  }

  const attsByTx = new Map<number, MaintenanceTransactionRecord['attachments']>();
  for (const r of attRows) {
    const txId = Number(r.transaction_id);
    const list = attsByTx.get(txId) ?? [];
    list.push({
      id: Number(r.id),
      transactionId: txId,
      fileName: String(r.file_name),
      mimeType: String(r.mime_type),
      fileSize: Number(r.file_size),
      url: `/api/v1/maintenance/attachments/${Number(r.id)}`,
      createdAt: String(r.created_at),
    });
    attsByTx.set(txId, list);
  }

  const transactions: MaintenanceTransactionRecord[] = txRows.map((r) => {
    const id = Number(r.id);
    return {
      id,
      publicId: String(r.public_id),
      transactionCode: String(r.transaction_code),
      workspaceId: Number(r.workspace_id),
      type: r.type === 'stock_out' ? 'stock_out' : 'stock_in',
      vehicleId: r.vehicle_id ? Number(r.vehicle_id) : null,
      plateNumber: r.plate_number ? String(r.plate_number) : null,
      vehicleName: r.vehicle_name ? String(r.vehicle_name) : null,
      driverName: r.driver_name ? String(r.driver_name) : null,
      transactionDate: String(r.transaction_date),
      transactionTime: String(r.transaction_time),
      description: r.description ? String(r.description) : null,
      items: itemsByTx.get(id) ?? [],
      attachments: attsByTx.get(id) ?? [],
      createdAt: String(r.created_at),
    };
  });

  return { transactions, total: Number(countRow?.cnt ?? 0) };
}

export function getMaintenanceTransactionById(
  db: DatabaseSync,
  workspaceId: number,
  txId: number
): MaintenanceTransactionRecord | null {
  const row = db
    .prepare(`
      SELECT t.*, v.plate_number, v.name AS vehicle_name
      FROM maintenance_transactions t
      LEFT JOIN vehicles v ON v.id = t.vehicle_id
      WHERE t.workspace_id = ? AND t.id = ?
    `)
    .get(workspaceId, txId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const itemRows = db
    .prepare('SELECT * FROM maintenance_transaction_items WHERE transaction_id = ? ORDER BY id ASC')
    .all(txId) as Array<Record<string, unknown>>;
  const attRows = db
    .prepare('SELECT * FROM maintenance_attachments WHERE transaction_id = ? ORDER BY id ASC')
    .all(txId) as Array<Record<string, unknown>>;

  return {
    id: txId,
    publicId: String(row.public_id),
    transactionCode: String(row.transaction_code),
    workspaceId: Number(row.workspace_id),
    type: row.type === 'stock_out' ? 'stock_out' : 'stock_in',
    vehicleId: row.vehicle_id ? Number(row.vehicle_id) : null,
    plateNumber: row.plate_number ? String(row.plate_number) : null,
    vehicleName: row.vehicle_name ? String(row.vehicle_name) : null,
    driverName: row.driver_name ? String(row.driver_name) : null,
    transactionDate: String(row.transaction_date),
    transactionTime: String(row.transaction_time),
    description: row.description ? String(row.description) : null,
    items: itemRows.map((r) => ({
      id: Number(r.id),
      transactionId: txId,
      sparepartId: r.sparepart_id ? Number(r.sparepart_id) : null,
      categoryId: r.category_id ? Number(r.category_id) : null,
      quantity: roundQty(Number(r.quantity)),
      unit: String(r.unit),
      sparepartName: String(r.sparepart_name_snapshot),
      categoryName: String(r.category_name_snapshot),
    })),
    attachments: attRows.map((r) => ({
      id: Number(r.id),
      transactionId: txId,
      fileName: String(r.file_name),
      mimeType: String(r.mime_type),
      fileSize: Number(r.file_size),
      url: `/api/v1/maintenance/attachments/${Number(r.id)}`,
      createdAt: String(r.created_at),
    })),
    createdAt: String(row.created_at),
  };
}

export interface StockInParams {
  workspaceId: number;
  userId: number | null;
  categoryId?: number | null;
  sparepartId: number;
  quantity: number;
  date: string;
  time: string;
  description?: string | null;
  attachment?: {
    fileName: string;
    storedPath: string;
    mimeType: string;
    fileSize: number;
  } | null;
}

export function recordStockIn(db: DatabaseSync, params: StockInParams): MaintenanceTransactionRecord {
  const qty = roundQty(params.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new MaintenanceError('Quantity must be greater than zero.', 422);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    throw new MaintenanceError('Valid transaction date (YYYY-MM-DD) is required.', 422);
  }
  const time = /^\d{2}:\d{2}/.test(params.time) ? params.time.slice(0, 5) : '09:00';

  const now = new Date().toISOString();
  let createdTxId = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    const sp = db
      .prepare(`
        SELECT s.id, s.category_id, s.name, s.unit, s.current_stock, c.name AS category_name
        FROM spareparts s
        JOIN maintenance_categories c ON c.id = s.category_id
        WHERE s.id = ? AND s.workspace_id = ?
      `)
      .get(params.sparepartId, params.workspaceId) as
      | { id: number; category_id: number; name: string; unit: string; current_stock: number; category_name: string }
      | undefined;

    if (!sp) {
      throw new MaintenanceError('Sparepart not found in this workspace.', 404);
    }
    if (params.categoryId && Number(sp.category_id) !== Number(params.categoryId)) {
      throw new MaintenanceError('Selected sparepart does not belong to the chosen category.', 422);
    }

    const code = generateTransactionCode(db, params.workspaceId, 'stock_in', params.date);
    const txRes = db
      .prepare(`
        INSERT INTO maintenance_transactions (
          public_id, transaction_code, workspace_id, user_id, type,
          vehicle_id, driver_name, transaction_date, transaction_time, description,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'stock_in', NULL, NULL, ?, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        code,
        params.workspaceId,
        params.userId,
        params.date,
        time,
        params.description?.trim() || null,
        now,
        now
      );
    createdTxId = Number(txRes.lastInsertRowid);

    db.prepare(`
      INSERT INTO maintenance_transaction_items (
        transaction_id, sparepart_id, category_id, quantity, unit,
        sparepart_name_snapshot, category_name_snapshot
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(createdTxId, sp.id, sp.category_id, qty, sp.unit, sp.name, sp.category_name);

    const nextStock = roundQty(Number(sp.current_stock) + qty);
    db.prepare('UPDATE spareparts SET current_stock = ?, updated_at = ? WHERE id = ?').run(
      nextStock,
      now,
      sp.id
    );

    if (params.attachment) {
      db.prepare(`
        INSERT INTO maintenance_attachments (
          transaction_id, file_name, stored_path, mime_type, file_size, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        createdTxId,
        params.attachment.fileName,
        params.attachment.storedPath,
        params.attachment.mimeType,
        params.attachment.fileSize,
        now
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = getMaintenanceTransactionById(db, params.workspaceId, createdTxId);
  if (!created) {
    throw new MaintenanceError('Failed to load created Stock In transaction.', 500);
  }
  return created;
}

export interface StockOutItemInput {
  categoryId?: number | null;
  sparepartId: number;
  quantity: number;
}

export interface StockOutParams {
  workspaceId: number;
  userId: number | null;
  vehicleId: number;
  driverName: string;
  date: string;
  time: string;
  description?: string | null;
  items: StockOutItemInput[];
  attachment?: {
    fileName: string;
    storedPath: string;
    mimeType: string;
    fileSize: number;
  } | null;
}

export function recordStockOut(db: DatabaseSync, params: StockOutParams): MaintenanceTransactionRecord {
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new MaintenanceError('Add at least one sparepart item for Stock Out.', 422);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    throw new MaintenanceError('Valid transaction date (YYYY-MM-DD) is required.', 422);
  }
  const driverName = params.driverName.trim();
  if (!driverName) {
    throw new MaintenanceError('Driver name is required for Stock Out.', 422);
  }
  const time = /^\d{2}:\d{2}/.test(params.time) ? params.time.slice(0, 5) : '09:00';

  const now = new Date().toISOString();
  let createdTxId = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    const vehicle = db
      .prepare('SELECT id, plate_number, driver FROM vehicles WHERE id = ? AND workspace_id = ?')
      .get(params.vehicleId, params.workspaceId) as { id: number; plate_number: string; driver: string } | undefined;

    if (!vehicle) {
      throw new MaintenanceError('Selected vehicle was not found in this workspace.', 404);
    }

    // Aggregate quantities per sparepartId so duplicate rows cannot bypass stock limits.
    const requiredTotals = new Map<number, number>();
    const resolvedItems: Array<{
      sparepartId: number;
      categoryId: number;
      quantity: number;
      unit: string;
      name: string;
      categoryName: string;
      availableStock: number;
    }> = [];

    for (let i = 0; i < params.items.length; i++) {
      const item = params.items[i];
      const qty = roundQty(Number(item.quantity));
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new MaintenanceError(`Row ${i + 1}: quantity must be greater than zero.`, 422);
      }

      const sp = db
        .prepare(`
          SELECT s.id, s.category_id, s.name, s.unit, s.current_stock, c.name AS category_name
          FROM spareparts s
          JOIN maintenance_categories c ON c.id = s.category_id
          WHERE s.id = ? AND s.workspace_id = ?
        `)
        .get(item.sparepartId, params.workspaceId) as
        | { id: number; category_id: number; name: string; unit: string; current_stock: number; category_name: string }
        | undefined;

      if (!sp) {
        throw new MaintenanceError(`Row ${i + 1}: sparepart not found.`, 404);
      }
      if (item.categoryId && Number(sp.category_id) !== Number(item.categoryId)) {
        throw new MaintenanceError(`Row ${i + 1}: sparepart does not match selected category.`, 422);
      }

      const prevTotal = requiredTotals.get(sp.id) ?? 0;
      const newTotal = roundQty(prevTotal + qty);
      requiredTotals.set(sp.id, newTotal);

      resolvedItems.push({
        sparepartId: sp.id,
        categoryId: sp.category_id,
        quantity: qty,
        unit: sp.unit,
        name: sp.name,
        categoryName: sp.category_name,
        availableStock: roundQty(Number(sp.current_stock)),
      });
    }

    // Atomic pre-validation across all items before making any mutation.
    for (const [spId, neededQty] of requiredTotals.entries()) {
      const itemMeta = resolvedItems.find((x) => x.sparepartId === spId)!;
      if (neededQty > itemMeta.availableStock) {
        throw new MaintenanceError(
          `Insufficient stock for ${itemMeta.name}: requested ${neededQty} ${itemMeta.unit}, available ${itemMeta.availableStock} ${itemMeta.unit}.`,
          422
        );
      }
    }

    const code = generateTransactionCode(db, params.workspaceId, 'stock_out', params.date);
    const txRes = db
      .prepare(`
        INSERT INTO maintenance_transactions (
          public_id, transaction_code, workspace_id, user_id, type,
          vehicle_id, driver_name, transaction_date, transaction_time, description,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'stock_out', ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        code,
        params.workspaceId,
        params.userId,
        vehicle.id,
        driverName,
        params.date,
        time,
        params.description?.trim() || null,
        now,
        now
      );
    createdTxId = Number(txRes.lastInsertRowid);

    const insertItem = db.prepare(`
      INSERT INTO maintenance_transaction_items (
        transaction_id, sparepart_id, category_id, quantity, unit,
        sparepart_name_snapshot, category_name_snapshot
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const it of resolvedItems) {
      insertItem.run(createdTxId, it.sparepartId, it.categoryId, it.quantity, it.unit, it.name, it.categoryName);
    }

    const updateStock = db.prepare('UPDATE spareparts SET current_stock = ?, updated_at = ? WHERE id = ?');
    for (const [spId, neededQty] of requiredTotals.entries()) {
      const itemMeta = resolvedItems.find((x) => x.sparepartId === spId)!;
      const nextStock = roundQty(itemMeta.availableStock - neededQty);
      updateStock.run(nextStock, now, spId);
    }

    if (params.attachment) {
      db.prepare(`
        INSERT INTO maintenance_attachments (
          transaction_id, file_name, stored_path, mime_type, file_size, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        createdTxId,
        params.attachment.fileName,
        params.attachment.storedPath,
        params.attachment.mimeType,
        params.attachment.fileSize,
        now
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = getMaintenanceTransactionById(db, params.workspaceId, createdTxId);
  if (!created) {
    throw new MaintenanceError('Failed to load created Stock Out transaction.', 500);
  }
  return created;
}

export function getVehicleCalendarEvents(
  db: DatabaseSync,
  workspaceId: number,
  startDate: string,
  endDate: string,
  today = todayJakartaDate()
): VehicleCalendarEvent[] {
  const rows = db
    .prepare('SELECT * FROM vehicles WHERE workspace_id = ? ORDER BY plate_number ASC')
    .all(workspaceId) as Array<Record<string, unknown>>;

  const events: VehicleCalendarEvent[] = [];
  for (const row of rows) {
    const vehicle = mapVehicleRow(row, today);
    const schedules: Array<{
      kind: 'kir' | 'stnk';
      title: string;
      dueDate: string;
      status: DeadlineStatus;
    }> = [
      { kind: 'kir', title: 'KIR', dueDate: vehicle.kirDueDate, status: vehicle.kir.status },
      { kind: 'stnk', title: 'STNK', dueDate: vehicle.stnkDueDate, status: vehicle.stnk.status },
    ];

    for (const sch of schedules) {
      if (sch.dueDate >= startDate && sch.dueDate <= endDate) {
        events.push({
          id: `v-${vehicle.id}-${sch.kind}-due`,
          vehicleId: vehicle.id,
          plateNumber: vehicle.plateNumber,
          vehicleName: vehicle.name,
          driver: vehicle.driver,
          eventType: sch.kind === 'kir' ? 'kir_due' : 'stnk_due',
          label: `${sch.title} Due: ${vehicle.plateNumber}`,
          date: sch.dueDate,
          dueDate: sch.dueDate,
          daysBefore: 0,
          status: sch.status,
        });
      }
      for (const daysBefore of vehicle.reminderDays) {
        if (daysBefore <= 0) continue;
        const remDate = shiftDateISO(sch.dueDate, -daysBefore);
        if (remDate >= startDate && remDate <= endDate) {
          events.push({
            id: `v-${vehicle.id}-${sch.kind}-rem-${daysBefore}`,
            vehicleId: vehicle.id,
            plateNumber: vehicle.plateNumber,
            vehicleName: vehicle.name,
            driver: vehicle.driver,
            eventType: sch.kind === 'kir' ? 'kir_reminder' : 'stnk_reminder',
            label: `${sch.title} Reminder (${daysBefore}d): ${vehicle.plateNumber}`,
            date: remDate,
            dueDate: sch.dueDate,
            daysBefore,
            status: sch.status,
          });
        }
      }
    }
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.plateNumber.localeCompare(b.plateNumber));
}

export function getMaintenanceDashboard(db: DatabaseSync, workspaceId: number): MaintenanceDashboardData {
  const catRows = db
    .prepare('SELECT * FROM maintenance_categories WHERE workspace_id = ? ORDER BY name ASC')
    .all(workspaceId) as Array<Record<string, unknown>>;

  const spRows = db
    .prepare(`
      SELECT s.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color
      FROM spareparts s
      JOIN maintenance_categories c ON c.id = s.category_id
      WHERE s.workspace_id = ?
      ORDER BY s.name ASC
    `)
    .all(workspaceId) as Array<Record<string, unknown>>;

  const spareparts = spRows.map(mapSparepartRow);
  const lowStockItems = spareparts.filter((s) => s.status !== 'normal');

  const txCounts = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN type = 'stock_in' THEN 1 ELSE 0 END), 0) AS in_cnt,
        COALESCE(SUM(CASE WHEN type = 'stock_out' THEN 1 ELSE 0 END), 0) AS out_cnt
      FROM maintenance_transactions
      WHERE workspace_id = ?
    `)
    .get(workspaceId) as { in_cnt: number; out_cnt: number };

  const vehicleCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM vehicles WHERE workspace_id = ?')
    .get(workspaceId) as { cnt: number };

  const categoriesOverview = catRows.map((c) => {
    const cid = Number(c.id);
    const items = spareparts
      .filter((s) => s.categoryId === cid)
      .map((s) => ({
        id: s.id,
        name: s.name,
        currentStock: s.currentStock,
        minStock: s.minStock,
        unit: s.unit,
        status: s.status,
      }));
    return {
      id: cid,
      name: String(c.name),
      icon: String(c.icon ?? 'package'),
      color: String(c.color ?? '#1B1E17'),
      items,
    };
  });

  const { transactions: recentTransactions } = listMaintenanceTransactions(db, workspaceId, { limit: 8 });
  const today = todayJakartaDate();
  const upcomingDeadlines = getVehicleCalendarEvents(
    db,
    workspaceId,
    shiftDateISO(today, -30),
    shiftDateISO(today, 60),
    today
  ).filter((e) => e.eventType === 'kir_due' || e.eventType === 'stnk_due');

  return {
    summary: {
      totalSparepartTypes: spareparts.length,
      totalStockQuantity: roundQty(spareparts.reduce((acc, s) => acc + s.currentStock, 0)),
      totalCategories: catRows.length,
      totalVehicles: Number(vehicleCount?.cnt ?? 0),
      lowStockCount: spareparts.filter((s) => s.status === 'low_stock').length,
      outOfStockCount: spareparts.filter((s) => s.status === 'out_of_stock').length,
      totalStockInTx: Number(txCounts?.in_cnt ?? 0),
      totalStockOutTx: Number(txCounts?.out_cnt ?? 0),
    },
    categoriesOverview,
    lowStockItems,
    recentTransactions,
    upcomingDeadlines,
  };
}

export function getMaintenanceReport(
  db: DatabaseSync,
  workspaceId: number,
  options: {
    granularity?: 'daily' | 'weekly' | 'monthly' | 'custom';
    startDate?: string;
    endDate?: string;
    type?: string;
    vehicleId?: number;
  }
): MaintenanceReportData {
  const today = todayJakartaDate();
  const granularity = options.granularity ?? 'monthly';
  let startDate = options.startDate?.slice(0, 10) ?? '';
  let endDate = options.endDate?.slice(0, 10) ?? '';

  if (!startDate || !endDate) {
    if (granularity === 'daily') {
      startDate = today;
      endDate = today;
    } else if (granularity === 'weekly') {
      startDate = shiftDateISO(today, -6);
      endDate = today;
    } else {
      startDate = `${today.slice(0, 7)}-01`;
      endDate = today;
    }
  }

  const where: string[] = ['t.workspace_id = ?', 't.transaction_date BETWEEN ? AND ?'];
  const params: Array<string | number> = [workspaceId, startDate, endDate];

  if (options.type === 'stock_in' || options.type === 'stock_out') {
    where.push('t.type = ?');
    params.push(options.type);
  }
  if (options.vehicleId && Number.isInteger(options.vehicleId)) {
    where.push('t.vehicle_id = ?');
    params.push(options.vehicleId);
  }

  const whereSql = where.join(' AND ');

  const summaryRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN t.type = 'stock_in' THEN i.quantity ELSE 0 END), 0) AS in_qty,
        COALESCE(SUM(CASE WHEN t.type = 'stock_out' THEN i.quantity ELSE 0 END), 0) AS out_qty,
        COUNT(DISTINCT CASE WHEN t.type = 'stock_in' THEN t.id END) AS in_tx,
        COUNT(DISTINCT CASE WHEN t.type = 'stock_out' THEN t.id END) AS out_tx
      FROM maintenance_transactions t
      JOIN maintenance_transaction_items i ON i.transaction_id = t.id
      WHERE ${whereSql}
    `)
    .get(...params) as { in_qty: number; out_qty: number; in_tx: number; out_tx: number };

  const spRows = db
    .prepare(`
      SELECT s.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color
      FROM spareparts s
      JOIN maintenance_categories c ON c.id = s.category_id
      WHERE s.workspace_id = ?
      ORDER BY s.current_stock ASC
    `)
    .all(workspaceId) as Array<Record<string, unknown>>;
  const spareparts = spRows.map(mapSparepartRow);
  const lowStockSpareparts = spareparts.filter((s) => s.status !== 'normal');

  const topUsedRows = db
    .prepare(`
      SELECT
        i.sparepart_id,
        i.sparepart_name_snapshot AS sparepart_name,
        i.category_name_snapshot AS category_name,
        i.unit,
        SUM(i.quantity) AS total_out_qty,
        COUNT(DISTINCT t.id) AS usage_count
      FROM maintenance_transactions t
      JOIN maintenance_transaction_items i ON i.transaction_id = t.id
      WHERE ${whereSql} AND t.type = 'stock_out'
      GROUP BY i.sparepart_id, i.sparepart_name_snapshot, i.category_name_snapshot, i.unit
      ORDER BY total_out_qty DESC
      LIMIT 10
    `)
    .all(...params) as Array<Record<string, unknown>>;

  const vehicleUsageRows = db
    .prepare(`
      SELECT
        v.id AS vehicle_id,
        v.plate_number,
        v.name AS vehicle_name,
        v.driver,
        COUNT(DISTINCT t.id) AS tx_count,
        COALESCE(SUM(i.quantity), 0) AS total_out_qty
      FROM maintenance_transactions t
      JOIN vehicles v ON v.id = t.vehicle_id
      JOIN maintenance_transaction_items i ON i.transaction_id = t.id
      WHERE ${whereSql} AND t.type = 'stock_out'
      GROUP BY v.id, v.plate_number, v.name, v.driver
      ORDER BY total_out_qty DESC
    `)
    .all(...params) as Array<Record<string, unknown>>;

  const activityRows = db
    .prepare(`
      SELECT
        t.transaction_date AS date,
        COALESCE(SUM(CASE WHEN t.type = 'stock_in' THEN i.quantity ELSE 0 END), 0) AS in_qty,
        COALESCE(SUM(CASE WHEN t.type = 'stock_out' THEN i.quantity ELSE 0 END), 0) AS out_qty,
        COUNT(DISTINCT t.id) AS tx_count
      FROM maintenance_transactions t
      JOIN maintenance_transaction_items i ON i.transaction_id = t.id
      WHERE ${whereSql}
      GROUP BY t.transaction_date
      ORDER BY t.transaction_date ASC
    `)
    .all(...params) as Array<Record<string, unknown>>;

  return {
    granularity,
    startDate,
    endDate,
    summary: {
      totalStockInQty: roundQty(Number(summaryRow?.in_qty ?? 0)),
      totalStockOutQty: roundQty(Number(summaryRow?.out_qty ?? 0)),
      totalStockInTx: Number(summaryRow?.in_tx ?? 0),
      totalStockOutTx: Number(summaryRow?.out_tx ?? 0),
      currentStockQty: roundQty(spareparts.reduce((acc, s) => acc + s.currentStock, 0)),
      lowStockCount: lowStockSpareparts.length,
    },
    topUsedSpareparts: topUsedRows.map((r) => ({
      sparepartId: r.sparepart_id ? Number(r.sparepart_id) : null,
      sparepartName: String(r.sparepart_name),
      categoryName: String(r.category_name),
      unit: String(r.unit),
      totalOutQty: roundQty(Number(r.total_out_qty)),
      usageCount: Number(r.usage_count),
    })),
    lowStockSpareparts,
    vehicleUsage: vehicleUsageRows.map((r) => ({
      vehicleId: Number(r.vehicle_id),
      plateNumber: String(r.plate_number),
      vehicleName: String(r.vehicle_name),
      driver: String(r.driver),
      txCount: Number(r.tx_count),
      totalOutQty: roundQty(Number(r.total_out_qty)),
    })),
    activitySeries: activityRows.map((r) => ({
      date: String(r.date),
      stockInQty: roundQty(Number(r.in_qty)),
      stockOutQty: roundQty(Number(r.out_qty)),
      txCount: Number(r.tx_count),
    })),
  };
}
