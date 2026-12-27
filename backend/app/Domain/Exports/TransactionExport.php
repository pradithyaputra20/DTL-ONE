<?php

declare(strict_types=1);

namespace App\Domain\Exports;

use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Maatwebsite\Excel\Concerns\FromCollection;
use Maatwebsite\Excel\Concerns\ShouldAutoSize;
use Maatwebsite\Excel\Concerns\WithColumnFormatting;
use Maatwebsite\Excel\Concerns\WithEvents;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMultipleSheets;
use Maatwebsite\Excel\Concerns\WithTitle;
use Maatwebsite\Excel\Events\AfterSheet;
use PhpOffice\PhpSpreadsheet\Shared\Date as ExcelDate;
use PhpOffice\PhpSpreadsheet\Style\NumberFormat;

/**
 * DTL ONE Multi-Sheet XLSX & CSV Export Engine (PRD Sections 1.19 & 5.7).
 *
 * Exact required column order on sheet "Transactions" (and single-file CSV):
 *  1. Nomor
 *  2. Tanggal (DD/MM/YYYY; XLSX stored as Excel date value)
 *  3. Jenis (Pemasukan | Pengeluaran | Transfer | Balancing | ...)
 *  4. Kategori Transaksi
 *  5. Nama Transaksi
 *  6. Bukti Transaksi atau Nomor Transaksi (permanent number, never internal path)
 *  7. Rekening
 *  8. Jumlah (numeric, DECIMAL precision preserved)
 *  9. Mata Uang (ISO 4217 code)
 * 10. Keterangan
 *
 * Suggested XLSX workbook sheets (5 sheets computed from the same source query):
 *  1. Transactions
 *  2. Summary
 *  3. Daily Summary
 *  4. Category Summary
 *  5. Wallet Summary
 *
 * Accuracy rule:
 * - Transfer rows are never double counted as income or expense in any summary sheet.
 * - Balance Adjustment rows display as "Balancing" and are excluded from regular income/expense.
 * - CSV cells starting with =, +, -, @, tab, or CR are neutralized against formula injection.
 */
class TransactionExport implements WithMultipleSheets
{
    public const REQUIRED_HEADERS = [
        'Nomor',
        'Tanggal',
        'Jenis',
        'Kategori Transaksi',
        'Nama Transaksi',
        'Bukti Transaksi atau Nomor Transaksi',
        'Rekening',
        'Jumlah',
        'Mata Uang',
        'Keterangan',
    ];

    public const SHEET_NAMES = [
        'Transactions',
        'Summary',
        'Daily Summary',
        'Category Summary',
        'Wallet Summary',
    ];

    /**
     * @param  array{wallet_id?: int|null, category_id?: int|null, transaction_type?: string|null}  $filters
     */
    public function __construct(
        private readonly int $workspaceId,
        private readonly string $startDate,
        private readonly string $endDate,
        private readonly string $timezone = 'Asia/Jakarta',
        private readonly array $filters = []
    ) {
    }

    /**
     * @return array<int, object>
     */
    public function sheets(): array
    {
        $rows = $this->fetchRows();

        return [
            new TransactionsDetailSheet($rows, $this->timezone),
            new FinancialSummarySheet($rows),
            new DailySummarySheet($rows, $this->timezone),
            new CategorySummarySheet($rows),
            new WalletSummarySheet($rows),
        ];
    }

    /**
     * Map internal transaction type to PRD display label without altering stored type.
     */
    public static function mapExportLabel(string $internalType): string
    {
        return match ($internalType) {
            'income' => 'Pemasukan',
            'expense' => 'Pengeluaran',
            'transfer' => 'Transfer',
            'balance_adjustment' => 'Balancing',
            'debt_payment' => 'Pembayaran Utang',
            'debt_receipt' => 'Penerimaan Piutang',
            'investment_purchase' => 'Pembelian Investasi',
            'investment_sale' => 'Penjualan Investasi',
            'asset_purchase' => 'Pembelian Aset',
            'asset_sale' => 'Penjualan Aset',
            default => $internalType,
        };
    }

    /**
     * Neutralize spreadsheet formula injection for untrusted CSV text fields.
     */
    public static function sanitizeCsvCell(string|int|float|null $value): string
    {
        if ($value === null) {
            return '';
        }

        if (is_int($value) || is_float($value)) {
            return (string) $value;
        }

        $text = $value;
        if ($text !== '' && in_array($text[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            $text = "'".$text;
        }

        return $text;
    }

    /**
     * Canonical deterministic filename per PRD Section 5.7.
     */
    public static function buildFilename(string $periodType, string $startDate, string $endDate, string $format): string
    {
        $ext = strtolower($format) === 'csv' ? 'csv' : 'xlsx';

        return match ($periodType) {
            'monthly' => 'DTL_ONE_Transactions_'.substr($startDate, 0, 7).".{$ext}",
            'yearly' => 'DTL_ONE_Transactions_'.substr($startDate, 0, 4).".{$ext}",
            default => "DTL_ONE_Transactions_{$startDate}_to_{$endDate}.{$ext}",
        };
    }

    /**
     * Single database query shared across all 5 workbook sheets to guarantee consistency.
     *
     * @return Collection<int, object>
     */
    private function fetchRows(): Collection
    {
        $query = DB::table('transactions as t')
            ->join('wallets as w', 'w.id', '=', 't.wallet_id')
            ->leftJoin('transaction_categories as c', 'c.id', '=', 't.category_id')
            ->leftJoin('transaction_categories as sc', 'sc.id', '=', 't.subcategory_id')
            ->where('t.workspace_id', $this->workspaceId)
            ->where('t.status', 'posted')
            ->whereNull('t.deleted_at')
            ->whereBetween('t.transaction_date', [
                Carbon::parse($this->startDate, $this->timezone)->startOfDay()->toDateTimeString(),
                Carbon::parse($this->endDate, $this->timezone)->endOfDay()->toDateTimeString(),
            ])
            ->orderBy('t.transaction_date')
            ->orderBy('t.id');

        if (! empty($this->filters['wallet_id'])) {
            $query->where('t.wallet_id', (int) $this->filters['wallet_id']);
        }
        if (! empty($this->filters['category_id'])) {
            $query->where('t.category_id', (int) $this->filters['category_id']);
        }
        if (! empty($this->filters['transaction_type'])) {
            $query->where('t.transaction_type', (string) $this->filters['transaction_type']);
        }

        return $query->get([
            't.id',
            't.transaction_number',
            't.transaction_type',
            't.transfer_direction',
            't.adjustment_direction',
            't.description',
            't.amount',
            't.currency_code',
            't.transaction_date',
            't.notes',
            'w.name as wallet_name',
            'c.name as category_name',
            'sc.name as subcategory_name',
        ]);
    }
}

/**
 * Sheet 1: Transactions (exact 10 PRD columns, frozen header, auto-filter).
 */
final class TransactionsDetailSheet implements FromCollection, ShouldAutoSize, WithColumnFormatting, WithEvents, WithHeadings, WithTitle
{
    /**
     * @param  Collection<int, object>  $rows
     */
    public function __construct(
        private readonly Collection $rows,
        private readonly string $timezone
    ) {
    }

    public function title(): string
    {
        return 'Transactions';
    }

    /**
     * @return array<int, string>
     */
    public function headings(): array
    {
        return TransactionExport::REQUIRED_HEADERS;
    }

    public function collection(): Collection
    {
        return $this->rows->values()->map(function (object $row, int $idx): array {
            $date = Carbon::parse((string) $row->transaction_date, $this->timezone);
            $category = (string) ($row->category_name ?? '-');
            if (! empty($row->subcategory_name)) {
                $category .= ' / '.$row->subcategory_name;
            }

            $notes = trim((string) ($row->notes ?? ''));
            if ($row->transaction_type === 'transfer' && $row->transfer_direction !== null) {
                $prefix = $row->transfer_direction === 'out' ? 'Transfer Out' : 'Transfer In';
                $notes = $notes !== '' ? "{$prefix} | {$notes}" : $prefix;
            }
            if ($row->transaction_type === 'balance_adjustment' && $row->adjustment_direction !== null) {
                $prefix = 'Balancing: '.$row->adjustment_direction;
                $notes = $notes !== '' ? "{$prefix} | {$notes}" : $prefix;
            }

            return [
                $idx + 1,
                ExcelDate::dateTimeToExcel($date),
                TransactionExport::mapExportLabel((string) $row->transaction_type),
                $category,
                (string) $row->description,
                (string) $row->transaction_number,
                (string) $row->wallet_name,
                bcadd((string) $row->amount, '0', 4),
                (string) $row->currency_code,
                $notes,
            ];
        });
    }

    /**
     * @return array<string, string>
     */
    public function columnFormats(): array
    {
        return [
            'B' => 'dd/mm/yyyy',
            'H' => NumberFormat::FORMAT_NUMBER_COMMA_SEPARATED2,
        ];
    }

    /**
     * @return array<class-string, callable>
     */
    public function registerEvents(): array
    {
        return [
            AfterSheet::class => static function (AfterSheet $event): void {
                $sheet = $event->sheet->getDelegate();
                $sheet->freezePane('A2');
                $sheet->setAutoFilter('A1:J1');
                $sheet->getStyle('A1:J1')->getFont()->setBold(true);
            },
        ];
    }
}

/**
 * Sheet 2: Summary (excludes transfers and balance adjustments from income/expense).
 */
final class FinancialSummarySheet implements FromCollection, ShouldAutoSize, WithHeadings, WithTitle
{
    /**
     * @param  Collection<int, object>  $rows
     */
    public function __construct(private readonly Collection $rows)
    {
    }

    public function title(): string
    {
        return 'Summary';
    }

    /**
     * @return array<int, string>
     */
    public function headings(): array
    {
        return ['Metric', 'Amount', 'Notes'];
    }

    public function collection(): Collection
    {
        $income = '0.0000';
        $expense = '0.0000';
        $transferVolume = '0.0000';
        $adjustments = '0.0000';

        foreach ($this->rows as $row) {
            $amt = bcadd((string) $row->amount, '0', 4);
            if ($row->transaction_type === 'income') {
                $income = bcadd($income, $amt, 4);
            } elseif ($row->transaction_type === 'expense') {
                $expense = bcadd($expense, $amt, 4);
            } elseif ($row->transaction_type === 'transfer' && $row->transfer_direction === 'out') {
                // Count outbound leg once to prevent doubling transfer volume.
                $transferVolume = bcadd($transferVolume, $amt, 4);
            } elseif ($row->transaction_type === 'balance_adjustment') {
                $signed = $row->adjustment_direction === 'increase' ? $amt : bcmul($amt, '-1', 4);
                $adjustments = bcadd($adjustments, $signed, 4);
            }
        }

        $netFlow = bcsub($income, $expense, 4);

        return collect([
            ['Total Income', $income, 'Posted income transactions only'],
            ['Total Expense', $expense, 'Posted expense transactions only (includes transfer fees)'],
            ['Net Flow', $netFlow, 'Total Income minus Total Expense'],
            ['Transfer Volume (Outbound Legs)', $transferVolume, 'Excluded from income and expense'],
            ['Net Balance Adjustments (Balancing)', $adjustments, 'Excluded from income and expense'],
            ['Total Exported Rows', (string) $this->rows->count(), 'Matches Transactions sheet'],
        ]);
    }
}

/**
 * Sheet 3: Daily Summary (income, expense, net flow per DD/MM/YYYY).
 */
final class DailySummarySheet implements FromCollection, ShouldAutoSize, WithHeadings, WithTitle
{
    /**
     * @param  Collection<int, object>  $rows
     */
    public function __construct(
        private readonly Collection $rows,
        private readonly string $timezone
    ) {
    }

    public function title(): string
    {
        return 'Daily Summary';
    }

    /**
     * @return array<int, string>
     */
    public function headings(): array
    {
        return ['Date', 'Income', 'Expense', 'Net Flow', 'Transfer Out'];
    }

    public function collection(): Collection
    {
        $grouped = [];

        foreach ($this->rows as $row) {
            $day = Carbon::parse((string) $row->transaction_date, $this->timezone)->format('d/m/Y');
            $grouped[$day] ??= ['income' => '0.0000', 'expense' => '0.0000', 'transfer' => '0.0000'];
            $amt = bcadd((string) $row->amount, '0', 4);

            if ($row->transaction_type === 'income') {
                $grouped[$day]['income'] = bcadd($grouped[$day]['income'], $amt, 4);
            } elseif ($row->transaction_type === 'expense') {
                $grouped[$day]['expense'] = bcadd($grouped[$day]['expense'], $amt, 4);
            } elseif ($row->transaction_type === 'transfer' && $row->transfer_direction === 'out') {
                $grouped[$day]['transfer'] = bcadd($grouped[$day]['transfer'], $amt, 4);
            }
        }

        return collect($grouped)->map(static fn (array $totals, string $date): array => [
            $date,
            $totals['income'],
            $totals['expense'],
            bcsub($totals['income'], $totals['expense'], 4),
            $totals['transfer'],
        ])->values();
    }
}

/**
 * Sheet 4: Category Summary (income and expense only).
 */
final class CategorySummarySheet implements FromCollection, ShouldAutoSize, WithHeadings, WithTitle
{
    /**
     * @param  Collection<int, object>  $rows
     */
    public function __construct(private readonly Collection $rows)
    {
    }

    public function title(): string
    {
        return 'Category Summary';
    }

    /**
     * @return array<int, string>
     */
    public function headings(): array
    {
        return ['Type', 'Category', 'Count', 'Total Amount'];
    }

    public function collection(): Collection
    {
        $grouped = [];

        foreach ($this->rows as $row) {
            if (! in_array($row->transaction_type, ['income', 'expense'], true)) {
                continue;
            }
            $label = TransactionExport::mapExportLabel((string) $row->transaction_type);
            $category = (string) ($row->category_name ?? 'Uncategorized');
            $key = "{$label}|{$category}";
            $grouped[$key] ??= ['type' => $label, 'category' => $category, 'count' => 0, 'total' => '0.0000'];
            $grouped[$key]['count']++;
            $grouped[$key]['total'] = bcadd($grouped[$key]['total'], bcadd((string) $row->amount, '0', 4), 4);
        }

        return collect($grouped)->map(static fn (array $item): array => [
            $item['type'],
            $item['category'],
            $item['count'],
            $item['total'],
        ])->values();
    }
}

/**
 * Sheet 5: Wallet Summary (separates transfers and adjustments clearly).
 */
final class WalletSummarySheet implements FromCollection, ShouldAutoSize, WithHeadings, WithTitle
{
    /**
     * @param  Collection<int, object>  $rows
     */
    public function __construct(private readonly Collection $rows)
    {
    }

    public function title(): string
    {
        return 'Wallet Summary';
    }

    /**
     * @return array<int, string>
     */
    public function headings(): array
    {
        return ['Wallet', 'Currency', 'Income', 'Expense', 'Transfer In', 'Transfer Out', 'Balancing Net'];
    }

    public function collection(): Collection
    {
        $grouped = [];

        foreach ($this->rows as $row) {
            $wallet = (string) $row->wallet_name;
            $currency = (string) $row->currency_code;
            $key = "{$wallet}|{$currency}";
            $grouped[$key] ??= [
                'wallet' => $wallet,
                'currency' => $currency,
                'income' => '0.0000',
                'expense' => '0.0000',
                'transfer_in' => '0.0000',
                'transfer_out' => '0.0000',
                'balancing' => '0.0000',
            ];

            $amt = bcadd((string) $row->amount, '0', 4);
            if ($row->transaction_type === 'income') {
                $grouped[$key]['income'] = bcadd($grouped[$key]['income'], $amt, 4);
            } elseif ($row->transaction_type === 'expense') {
                $grouped[$key]['expense'] = bcadd($grouped[$key]['expense'], $amt, 4);
            } elseif ($row->transaction_type === 'transfer') {
                $bucket = $row->transfer_direction === 'in' ? 'transfer_in' : 'transfer_out';
                $grouped[$key][$bucket] = bcadd($grouped[$key][$bucket], $amt, 4);
            } elseif ($row->transaction_type === 'balance_adjustment') {
                $signed = $row->adjustment_direction === 'increase' ? $amt : bcmul($amt, '-1', 4);
                $grouped[$key]['balancing'] = bcadd($grouped[$key]['balancing'], $signed, 4);
            }
        }

        return collect($grouped)->map(static fn (array $w): array => [
            $w['wallet'],
            $w['currency'],
            $w['income'],
            $w['expense'],
            $w['transfer_in'],
            $w['transfer_out'],
            $w['balancing'],
        ])->values();
    }
}
