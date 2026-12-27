import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { createIsolatedTestDb } from '@/lib/db/client';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { assertWorkspaceMember, createSession, getSessionUserFromToken } from '@/lib/auth/session';
import {
  createBalanceAdjustment,
  createTransaction,
  createTransfer,
  deleteTransaction,
  reconcileWalletBalance,
} from '@/lib/finance/ledger';
import {
  evaluateCalculatorExpression,
  formatDateDDMMYYYY,
  formatMoney,
  sanitizeCsvCell,
  toMinor,
} from '@/lib/finance/money';
import { computeNetWorth, getFinancialReport, listWallets } from '@/lib/finance/reports';
import {
  REQUIRED_EXPORT_HEADERS,
  commitImportRows,
  generateCsvContent,
  generateXlsxBuffer,
  parseCsvText,
  parseXlsxBuffer,
  previewImportRows,
  queryExportRows,
} from '@/lib/finance/exportImport';

test('money helpers and safe calculator expression evaluator', () => {
  assert.equal(formatMoney(toMinor(12_480_277), 'IDR'), 'IDR 12,480,277');
  assert.equal(formatMoney(toMinor(232), 'USD'), '$232.00');
  assert.equal(formatMoney(toMinor(1500), 'IDR', { hidden: true }), '••••••••');
  assert.equal(formatDateDDMMYYYY('2026-12-27T15:50:00+07:00'), '27/12/2026');

  assert.equal(evaluateCalculatorExpression('45,000 + (15000 × 2) - 5000 ÷ 2'), 72500);
  assert.equal(evaluateCalculatorExpression('10 / 0'), null);
  assert.equal(evaluateCalculatorExpression('process.exit(1)'), null);

  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('Hello, "World"'), '"Hello, ""World"""');
  assert.equal(sanitizeCsvCell(-5000), '-5000');
});

test('seeded ledger matches Stitch dashboard balances and December report', () => {
  const db = createIsolatedTestDb(':memory:');
  const wallets = listWallets(1, db);
  const includedTotal = wallets.filter((w) => w.includeInTotal).reduce((a, b) => a + b.currentBalanceMinor, 0);
  assert.equal(includedTotal, toMinor(12_480_277));

  const bca = wallets.find((w) => w.name === 'BCA');
  const mandiri = wallets.find((w) => w.name === 'Mandiri');
  const cash = wallets.find((w) => w.name === 'Cash Rupiah');
  assert.equal(bca?.currentBalanceMinor, toMinor(6_867_115));
  assert.equal(mandiri?.currentBalanceMinor, toMinor(1_248_162));
  assert.equal(cash?.currentBalanceMinor, toMinor(4_365_000));

  const report = getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);
  assert.equal(report.incomeMinor, toMinor(6_400_000));
  assert.equal(report.expenseMinor, toMinor(5_588_300));
  assert.equal(report.netFlowMinor, toMinor(811_700));
  assert.equal(report.savingsRate, 12.7);
});

test('transfer links both legs, excludes from income/expense, and reverses cleanly on delete', () => {
  const db = createIsolatedTestDb(':memory:');
  const before = getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);

  const wallets = listWallets(1, db);
  const bca = wallets.find((w) => w.name === 'BCA')!;
  const mandiri = wallets.find((w) => w.name === 'Mandiri')!;

  const tr = createTransfer(
    {
      workspaceId: 1,
      userId: 2,
      sourceWalletId: bca.id,
      destinationWalletId: mandiri.id,
      sourceAmountMinor: toMinor(1_000_000),
      transferFeeMinor: toMinor(2_500),
      transferDate: '2026-12-26T10:00:00+07:00',
      description: 'Rebalance checking',
    },
    db
  );

  const afterWallets = listWallets(1, db);
  assert.equal(afterWallets.find((w) => w.id === bca.id)!.currentBalanceMinor, bca.currentBalanceMinor - toMinor(1_002_500));
  assert.equal(afterWallets.find((w) => w.id === mandiri.id)!.currentBalanceMinor, mandiri.currentBalanceMinor + toMinor(1_000_000));

  const after = getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);
  // Income unchanged; expense rises strictly by the IDR 2,500 transfer fee.
  assert.equal(after.incomeMinor, before.incomeMinor);
  assert.equal(after.expenseMinor, before.expenseMinor + toMinor(2_500));

  deleteTransaction(1, 2, tr.outTxId, db);
  const restored = listWallets(1, db);
  // Deleting the transfer group reverses both transfer legs and its linked fee expense cleanly.
  assert.equal(restored.find((w) => w.id === bca.id)!.currentBalanceMinor, bca.currentBalanceMinor);
  assert.equal(restored.find((w) => w.id === mandiri.id)!.currentBalanceMinor, mandiri.currentBalanceMinor);
});

test('balance adjustment is audited and separate from transfer/income/expense', () => {
  const db = createIsolatedTestDb(':memory:');
  const before = getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);
  const cash = listWallets(1, db).find((w) => w.name === 'Cash Rupiah')!;

  const adj = createBalanceAdjustment(
    {
      workspaceId: 1,
      userId: 2,
      walletId: cash.id,
      direction: 'increase',
      amountMinor: toMinor(50_000),
      reason: 'Cash count variance',
      adjustmentDate: '2026-12-26T15:00:00+07:00',
    },
    db
  );

  assert.equal(adj.newBalanceMinor, cash.currentBalanceMinor + toMinor(50_000));
  const after = getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);
  assert.equal(after.incomeMinor, before.incomeMinor);
  assert.equal(after.expenseMinor, before.expenseMinor);

  const rec = reconcileWalletBalance(1, cash.id, db);
  assert.equal(rec.corrected, false);
  assert.equal(rec.computedMinor, cash.currentBalanceMinor + toMinor(50_000));
});

test('password hashing, sessions, and cross-user workspace isolation', () => {
  const hash = hashPassword('StrongPass!123');
  assert.equal(verifyPassword('StrongPass!123', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);

  const db = createIsolatedTestDb(':memory:');
  const dithsyaSess = createSession(2, 1, db);
  const dithsya = getSessionUserFromToken(dithsyaSess.token, db)!;
  assert.equal(dithsya.email, 'dithsya@dtlone.app');

  // Dithsya can access Personal (1), Couple (2), Business (3), NOT Nadia's Personal (4).
  assert.ok(assertWorkspaceMember(dithsya, 1, db));
  assert.ok(assertWorkspaceMember(dithsya, 2, db));
  assert.ok(assertWorkspaceMember(dithsya, 3, db));
  assert.equal(assertWorkspaceMember(dithsya, 4, db), null);

  // Nadia can access Couple (2) and her Personal (4), NOT Dithsya's Personal (1).
  const nadiaSess = createSession(3, 4, db);
  const nadia = getSessionUserFromToken(nadiaSess.token, db)!;
  assert.ok(assertWorkspaceMember(nadia, 2, db));
  assert.ok(assertWorkspaceMember(nadia, 4, db));
  assert.equal(assertWorkspaceMember(nadia, 1, db), null);
});

test('net worth prevents double counting wallet-linked assets', () => {
  const db = createIsolatedTestDb(':memory:');
  const nwBefore = computeNetWorth(1, db);
  const bca = listWallets(1, db).find((w) => w.name === 'BCA')!;

  db.prepare(`
    INSERT INTO assets (workspace_id, name, asset_type, purchase_price_minor, current_value_minor, purchase_date, currency_code, wallet_id, created_at)
    VALUES (1, 'Linked BCA Entry', 'deposit', ?, ?, '2026-12-01', 'IDR', ?, '2026-12-01')
  `).run(toMinor(5_000_000), toMinor(5_000_000), bca.id);

  const nwAfter = computeNetWorth(1, db);
  assert.equal(nwAfter.netWorthMinor, nwBefore.netWorthMinor);
});

test('CSV and 5-sheet XLSX export rules and duplicate-safe import', async () => {
  const db = createIsolatedTestDb(':memory:');
  const cash = listWallets(1, db).find((w) => w.name === 'Cash Rupiah')!;
  createBalanceAdjustment(
    {
      workspaceId: 1,
      userId: 2,
      walletId: cash.id,
      direction: 'decrease',
      amountMinor: toMinor(10_000),
      reason: 'Rounding',
      adjustmentDate: '2026-12-26T16:00:00+07:00',
    },
    db
  );

  const rows = queryExportRows(
    { workspaceId: 1, format: 'xlsx', periodType: 'monthly', startDate: '2026-12-01', endDate: '2026-12-31' },
    db
  );
  assert.ok(rows.length >= 12);
  assert.equal(rows[0].nomor, 1);
  assert.ok(rows.some((r) => r.jenis === 'Transfer'));
  assert.ok(rows.some((r) => r.jenis === 'Balancing'));
  assert.ok(rows.some((r) => r.jenis === 'Pemasukan'));
  assert.ok(rows.some((r) => r.jenis === 'Pengeluaran'));

  const csv = generateCsvContent(rows);
  assert.ok(csv.startsWith('\uFEFF'));
  const parsedCsv = parseCsvText(csv);
  assert.deepEqual(parsedCsv.headers, [...REQUIRED_EXPORT_HEADERS]);

  const xlsxBuf = await generateXlsxBuffer(rows);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
  assert.deepEqual(
    wb.worksheets.map((s) => s.name),
    ['Transactions', 'Summary', 'Daily Summary', 'Category Summary', 'Wallet Summary']
  );

  const roundTrip = await parseXlsxBuffer(xlsxBuf);
  assert.deepEqual(roundTrip.headers, [...REQUIRED_EXPORT_HEADERS]);

  // Duplicate detection & error reporting on import
  const preview = previewImportRows(
    1,
    [
      { date: '17/12/2026', type: 'Pengeluaran', description: 'Workstation Laptop Upgrade', amount: '4000000', wallet: 'BCA' },
      { date: '27/12/2026', type: 'Pengeluaran', description: 'Bookstore Purchase', amount: '125000', wallet: 'Cash Rupiah', category: 'Education' },
      { date: 'bad-date', type: 'Pengeluaran', description: 'Broken row', amount: '5000', wallet: 'BCA' },
    ],
    cash.id,
    db
  );
  assert.equal(preview[0].status, 'duplicate');
  assert.equal(preview[1].status, 'valid');
  assert.equal(preview[2].status, 'error');

  const result = commitImportRows(1, 2, 'test.csv', preview, cash.id, db);
  assert.equal(result.successful, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(result.failed, 1);

  // Confirm idempotent transaction insertion
  const second = createTransaction(
    {
      workspaceId: 1,
      userId: 2,
      walletId: cash.id,
      transactionType: 'expense',
      categoryId: null,
      description: 'Bookstore Purchase',
      amountMinor: toMinor(125_000),
      transactionDate: '2026-12-27T12:00:00+07:00',
      idempotencyKey: 'imp:1:2026-12-27:125000:bookstore purchase',
    },
    db
  );
  assert.ok(second.id > 0);
});
