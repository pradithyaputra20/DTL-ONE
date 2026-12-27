<?php

declare(strict_types=1);

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/**
 * DTL ONE Database Seeder (PRD Section 3.18 & 6.10).
 *
 * Development setup note:
 * - Never commit or deploy weak hardcoded production passwords.
 * - Set DTL_SEED_ADMIN_EMAIL and DTL_SEED_ADMIN_PASSWORD in your local .env
 *   only when bootstrapping the initial administrator account.
 * - Production onboarding should use an explicit Artisan command or one-time
 *   invitation token via allowed_emails.
 */
class DatabaseSeeder extends Seeder
{
    /**
     * Supported currencies (ISO 4217 and major tracked assets).
     * Stored as reference defaults so wallets and transactions always carry
     * explicit currency_code values.
     *
     * @var array<int, array{code: string, name: string, symbol: string, decimals: int}>
     */
    public const SUPPORTED_CURRENCIES = [
        ['code' => 'IDR', 'name' => 'Indonesian Rupiah', 'symbol' => 'Rp', 'decimals' => 0],
        ['code' => 'USD', 'name' => 'US Dollar', 'symbol' => '$', 'decimals' => 2],
        ['code' => 'EUR', 'name' => 'Euro', 'symbol' => 'EUR', 'decimals' => 2],
        ['code' => 'SGD', 'name' => 'Singapore Dollar', 'symbol' => 'S$', 'decimals' => 2],
        ['code' => 'JPY', 'name' => 'Japanese Yen', 'symbol' => 'JPY', 'decimals' => 0],
        ['code' => 'KRW', 'name' => 'South Korean Won', 'symbol' => 'KRW', 'decimals' => 0],
        ['code' => 'MYR', 'name' => 'Malaysian Ringgit', 'symbol' => 'RM', 'decimals' => 2],
        ['code' => 'AUD', 'name' => 'Australian Dollar', 'symbol' => 'A$', 'decimals' => 2],
        ['code' => 'GBP', 'name' => 'British Pound', 'symbol' => 'GBP', 'decimals' => 2],
    ];

    /**
     * Default categories seeded per workspace (PRD Section 1.9).
     *
     * @var array<int, array{name: string, type: string, icon: string, color: string, sort_order: int}>
     */
    public const DEFAULT_CATEGORIES = [
        ['name' => 'Food', 'type' => 'expense', 'icon' => 'restaurant', 'color' => '#B93232', 'sort_order' => 1],
        ['name' => 'Transportation', 'type' => 'expense', 'icon' => 'directions_car', 'color' => '#855C18', 'sort_order' => 2],
        ['name' => 'Housing', 'type' => 'expense', 'icon' => 'home', 'color' => '#1B1E17', 'sort_order' => 3],
        ['name' => 'Shopping', 'type' => 'expense', 'icon' => 'shopping_bag', 'color' => '#B93232', 'sort_order' => 4],
        ['name' => 'Health', 'type' => 'expense', 'icon' => 'medical_services', 'color' => '#246A37', 'sort_order' => 5],
        ['name' => 'Education', 'type' => 'expense', 'icon' => 'school', 'color' => '#1B1E17', 'sort_order' => 6],
        ['name' => 'Entertainment', 'type' => 'expense', 'icon' => 'movie', 'color' => '#855C18', 'sort_order' => 7],
        ['name' => 'Bills & Utilities', 'type' => 'expense', 'icon' => 'receipt_long', 'color' => '#855C18', 'sort_order' => 8],
        ['name' => 'Salary', 'type' => 'income', 'icon' => 'payments', 'color' => '#246A37', 'sort_order' => 9],
        ['name' => 'Business Income', 'type' => 'income', 'icon' => 'storefront', 'color' => '#246A37', 'sort_order' => 10],
        ['name' => 'Investment Income', 'type' => 'income', 'icon' => 'trending_up', 'color' => '#246A37', 'sort_order' => 11],
        ['name' => 'Other Income', 'type' => 'income', 'icon' => 'account_balance_wallet', 'color' => '#246A37', 'sort_order' => 12],
    ];

    public function run(): void
    {
        if (app()->environment('production')) {
            $this->command?->warn('Production environment detected: skipping demo seed accounts. Use env-driven admin bootstrap instead.');
            $this->bootstrapInitialAdminFromEnv();
            return;
        }

        $adminId = $this->bootstrapInitialAdminFromEnv();
        if ($adminId === null) {
            $this->command?->info(
                'Skipping initial admin creation. Set DTL_SEED_ADMIN_EMAIL and DTL_SEED_ADMIN_PASSWORD in backend/.env to bootstrap a local admin account.'
            );
            return;
        }

        $workspaceId = DB::table('workspaces')
            ->where('owner_user_id', $adminId)
            ->where('type', 'personal')
            ->value('id');

        if ($workspaceId === null) {
            $now = now();
            $workspaceId = DB::table('workspaces')->insertGetId([
                'public_id' => (string) Str::ulid(),
                'name' => 'Personal',
                'type' => 'personal',
                'owner_user_id' => $adminId,
                'default_currency' => env('DTL_DEFAULT_CURRENCY', 'IDR'),
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            DB::table('workspace_members')->updateOrInsert(
                ['workspace_id' => $workspaceId, 'user_id' => $adminId],
                [
                    'role' => 'workspace_owner',
                    'status' => 'active',
                    'joined_at' => $now,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]
            );
        }

        $this->seedDefaultCategories((int) $workspaceId);

        $this->command?->info(sprintf(
            'Seeded %d default categories and registered %d supported currencies.',
            count(self::DEFAULT_CATEGORIES),
            count(self::SUPPORTED_CURRENCIES)
        ));
    }

    /**
     * Create the initial administrator strictly from environment variables.
     * Refuses to seed with blank or weak passwords.
     */
    private function bootstrapInitialAdminFromEnv(): ?int
    {
        $email = trim((string) env('DTL_SEED_ADMIN_EMAIL', ''));
        $password = (string) env('DTL_SEED_ADMIN_PASSWORD', '');

        if ($email === '' || strlen($password) < 12) {
            return null;
        }

        $existing = DB::table('users')->where('email', $email)->value('id');
        if ($existing !== null) {
            return (int) $existing;
        }

        $now = now();
        $userId = DB::table('users')->insertGetId([
            'public_id' => (string) Str::ulid(),
            'name' => 'DTL Administrator',
            'email' => $email,
            'password' => Hash::make($password),
            'role' => 'super_admin',
            'status' => 'active',
            'email_verified_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('allowed_emails')->updateOrInsert(
            ['email' => $email],
            [
                'invitation_status' => 'registered',
                'invited_by' => $userId,
                'expires_at' => now()->addYear(),
                'created_at' => $now,
                'updated_at' => $now,
            ]
        );

        DB::table('user_settings')->updateOrInsert(
            ['user_id' => $userId],
            [
                'default_currency' => env('DTL_DEFAULT_CURRENCY', 'IDR'),
                'timezone' => env('APP_TIMEZONE', 'Asia/Jakarta'),
                'date_format' => env('DTL_DATE_FORMAT', 'DD/MM/YYYY'),
                'theme' => 'light',
                'hide_balance' => false,
                'payday_day' => 25,
                'notification_preferences' => json_encode([
                    'budget_alerts' => true,
                    'upcoming_bills' => true,
                    'export_ready' => true,
                    'security_alerts' => true,
                ]),
                'created_at' => $now,
                'updated_at' => $now,
            ]
        );

        return (int) $userId;
    }

    /**
     * Seed default categories idempotently for a workspace.
     */
    public function seedDefaultCategories(int $workspaceId): void
    {
        $now = now();

        foreach (self::DEFAULT_CATEGORIES as $category) {
            DB::table('transaction_categories')->updateOrInsert(
                [
                    'workspace_id' => $workspaceId,
                    'name' => $category['name'],
                    'type' => $category['type'],
                    'parent_id' => null,
                ],
                [
                    'icon' => $category['icon'],
                    'color' => $category['color'],
                    'sort_order' => $category['sort_order'],
                    'is_default' => true,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]
            );
        }
    }
}
