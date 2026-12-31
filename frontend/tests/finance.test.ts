import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { createIsolatedTestDb } from '@/lib/db/client';
import { resolveMinorAmount } from '@/lib/api/http';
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

test('money helpers, resolveMinorAmount parity, and safe calculator evaluator', () => {
  assert.equal(formatMoney(toMinor(12_480_277), 'IDR'), 'IDR 12,480,277');
  assert.equal(formatMoney(toMinor(232), 'USD'), '$232.00');
  assert.equal(formatMoney(toMinor(1500), 'IDR', { hidden: true }), '••••••••');
  assert.equal(formatDateDDMMYYYY('2026-12-27T15:50:00+07:00'), '27/12/2026');

  assert.equal(resolveMinorAmount(500_000_00, undefined), 500_000_00);
  assert.equal(resolveMinorAmount(undefined, 5_000_000.59), 500_000_059);
  assert.equal(resolveMinorAmount(12345, 999), 12345);
  assert.equal(resolveMinorAmount(undefined, undefined), undefined);

  assert.equal(evaluateCalculatorExpression('45,000 + (15000 × 2) - 5000 ÷ 2'), 72500);
  assert.equal(evaluateCalculatorExpression('10 / 0'), null);
  assert.equal(evaluateCalculatorExpression('process.exit(1)'), null);

  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('Hello, "World"'), '"Hello, ""World"""');
  assert.equal(sanitizeCsvCell(-5000), '-5000');
});

test('seeded ledger matches Stitch dashboard balances and December report', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const wallets = await listWallets(1, db);
  const includedTotal = wallets.filter((w) => w.includeInTotal).reduce((a, b) => a + b.currentBalanceMinor, 0);
  assert.equal(includedTotal, toMinor(12_480_277));

  const bca = wallets.find((w) => w.name === 'BCA');
  const mandiri = wallets.find((w) => w.name === 'Mandiri');
  const cash = wallets.find((w) => w.name === 'Cash Rupiah');
  assert.equal(bca?.currentBalanceMinor, toMinor(6_867_115));
  assert.equal(mandiri?.currentBalanceMinor, toMinor(1_248_162));
  assert.equal(cash?.currentBalanceMinor, toMinor(4_365_000));

  const report = await getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);
  assert.equal(report.incomeMinor, toMinor(6_400_000));
  assert.equal(report.expenseMinor, toMinor(5_588_300));
  assert.equal(report.netFlowMinor, toMinor(811_700));
  assert.equal(report.savingsRate, 12.7);
});

test('transfer links both legs, excludes from income/expense, and reverses cleanly on delete', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const before = await getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);

  const wallets = await listWallets(1, db);
  const bca = wallets.find((w) => w.name === 'BCA')!;
  const mandiri = wallets.find((w) => w.name === 'Mandiri')!;

  const tr = await createTransfer(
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

  const afterWallets = await listWallets(1, db);
  assert.equal(afterWallets.find((w) => w.id === bca.id)!.currentBalanceMinor, bca.currentBalanceMinor - toMinor(1_002_500));
  assert.equal(afterWallets.find((w) => w.id === mandiri.id)!.currentBalanceMinor, mandiri.currentBalanceMinor + toMinor(1_000_000));

  const after = await getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);
  assert.equal(after.incomeMinor, before.incomeMinor);
  assert.equal(after.expenseMinor, before.expenseMinor + toMinor(2_500));

  await deleteTransaction(1, 2, tr.outTxId, db);
  const restored = await listWallets(1, db);
  assert.equal(restored.find((w) => w.id === bca.id)!.currentBalanceMinor, bca.currentBalanceMinor);
  assert.equal(restored.find((w) => w.id === mandiri.id)!.currentBalanceMinor, mandiri.currentBalanceMinor);
});

test('balance adjustment is audited and separate from transfer/income/expense', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const before = await getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);
  const cash = (await listWallets(1, db)).find((w) => w.name === 'Cash Rupiah')!;

  const adj = await createBalanceAdjustment(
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
  const after = await getFinancialReport(1, 'month', '2026-12', undefined, undefined, db);
  assert.equal(after.incomeMinor, before.incomeMinor);
  assert.equal(after.expenseMinor, before.expenseMinor);

  const rec = await reconcileWalletBalance(1, cash.id, db);
  assert.equal(rec.corrected, false);
  assert.equal(rec.computedMinor, cash.currentBalanceMinor + toMinor(50_000));
});

test('password hashing, sessions, and cross-user workspace isolation', async () => {
  const hash = hashPassword('StrongPass!123');
  assert.equal(verifyPassword('StrongPass!123', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);

  const db = await createIsolatedTestDb(':memory:');
  const dithsyaSess = await createSession(2, 1, db);
  const dithsya = (await getSessionUserFromToken(dithsyaSess.token, db))!;
  assert.equal(dithsya.email, 'dithsya@dtlone.app');

  assert.ok(await assertWorkspaceMember(dithsya, 1, db));
  assert.ok(await assertWorkspaceMember(dithsya, 2, db));
  assert.ok(await assertWorkspaceMember(dithsya, 3, db));
  assert.equal(await assertWorkspaceMember(dithsya, 4, db), null);

  const nadiaSess = await createSession(3, 4, db);
  const nadia = (await getSessionUserFromToken(nadiaSess.token, db))!;
  assert.ok(await assertWorkspaceMember(nadia, 2, db));
  assert.ok(await assertWorkspaceMember(nadia, 4, db));
  assert.equal(await assertWorkspaceMember(nadia, 1, db), null);
});

test('net worth prevents double counting wallet-linked assets', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const nwBefore = await computeNetWorth(1, db);
  const bca = (await listWallets(1, db)).find((w) => w.name === 'BCA')!;

  await db.run(
    `
      INSERT INTO assets (workspace_id, name, asset_type, purchase_price_minor, current_value_minor, purchase_date, currency_code, wallet_id, created_at)
      VALUES (1, 'Linked BCA Entry', 'deposit', ?, ?, '2026-12-01', 'IDR', ?, '2026-12-01')
    `,
    toMinor(5_000_000),
    toMinor(5_000_000),
    bca.id
  );

  const nwAfter = await computeNetWorth(1, db);
  assert.equal(nwAfter.netWorthMinor, nwBefore.netWorthMinor);
});

test('CSV and 5-sheet XLSX export rules and duplicate-safe import', async () => {
  const db = await createIsolatedTestDb(':memory:');
  const cash = (await listWallets(1, db)).find((w) => w.name === 'Cash Rupiah')!;
  await createBalanceAdjustment(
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

  const rows = await queryExportRows(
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

  const preview = await previewImportRows(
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

  const result = await commitImportRows(1, 2, 'test.csv', preview, cash.id, db);
  assert.equal(result.successful, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(result.failed, 1);

  const second = await createTransaction(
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
