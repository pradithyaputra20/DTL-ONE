<?php

declare(strict_types=1);

use App\Domain\AI\AiAssistantController;
use App\Domain\Assets\AssetController;
use App\Domain\Authentication\AuthController;
use App\Domain\Budgets\BudgetController;
use App\Domain\Calendar\CalendarController;
use App\Domain\Categories\CategoryController;
use App\Domain\Debts\DebtController;
use App\Domain\Exports\ExportController;
use App\Domain\Goals\GoalController;
use App\Domain\Imports\ImportController;
use App\Domain\Installments\InstallmentController;
use App\Domain\Investments\InvestmentController;
use App\Domain\Notifications\NotificationController;
use App\Domain\Recurring\RecurringController;
use App\Domain\Reports\ReportController;
use App\Domain\SplitBills\SplitBillController;
use App\Domain\Transactions\TransactionController;
use App\Domain\Users\UserSettingController;
use App\Domain\Wallets\WalletController;
use App\Domain\Workspaces\WorkspaceController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| DTL ONE REST API Routes (/api/v1)
|--------------------------------------------------------------------------
| Follows PRD Section 5.5, Section 4.3 (Authorization), and Section 4.4
| (User/Workspace Isolation). All protected routes require Sanctum auth
| and enforce workspace membership via middleware and policies.
*/

Route::prefix('v1')->group(function (): void {
    // Health check (safe metadata only, no credentials or internals)
    Route::get('/health', static fn () => response()->json([
        'success' => true,
        'message' => 'DTL ONE API is reachable',
        'data' => [
            'status' => 'ok',
            'timezone' => config('app.timezone', 'Asia/Jakarta'),
        ],
    ]));

    // Authentication (public with rate limiting)
    Route::prefix('auth')->middleware('throttle:10,1')->group(function (): void {
        Route::post('/register', [AuthController::class, 'register']);
        Route::post('/login', [AuthController::class, 'login']);
        Route::post('/forgot-password', [AuthController::class, 'forgotPassword']);
        Route::post('/reset-password', [AuthController::class, 'resetPassword']);
    });

    // Authenticated API surface
    Route::middleware(['auth:sanctum', 'throttle:120,1'])->group(function (): void {
        // Session & profile
        Route::prefix('auth')->group(function (): void {
            Route::post('/logout', [AuthController::class, 'logout']);
            Route::post('/logout-all', [AuthController::class, 'logoutAll']);
            Route::get('/me', [AuthController::class, 'me']);
        });

        // User settings & notifications
        Route::get('/settings', [UserSettingController::class, 'show']);
        Route::put('/settings', [UserSettingController::class, 'update']);

        Route::get('/notifications', [NotificationController::class, 'index']);
        Route::post('/notifications/{id}/read', [NotificationController::class, 'markRead'])->whereNumber('id');
        Route::post('/notifications/read-all', [NotificationController::class, 'markAllRead']);

        // Workspaces (Personal, Couple, Business)
        Route::get('/workspaces', [WorkspaceController::class, 'index']);
        Route::post('/workspaces', [WorkspaceController::class, 'store']);
        Route::get('/workspaces/{id}', [WorkspaceController::class, 'show'])->whereNumber('id');
        Route::put('/workspaces/{id}', [WorkspaceController::class, 'update'])->whereNumber('id');
        Route::post('/workspaces/{id}/invitations', [WorkspaceController::class, 'invite'])->whereNumber('id');

        // Wallets & Transfers (static /transfer registered before /{id})
        Route::prefix('wallets')->group(function (): void {
            Route::get('/', [WalletController::class, 'index']);
            Route::post('/', [WalletController::class, 'store']);
            Route::post('/transfer', [WalletController::class, 'transfer']);
            Route::get('/{id}', [WalletController::class, 'show'])->whereNumber('id');
            Route::put('/{id}', [WalletController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [WalletController::class, 'destroy'])->whereNumber('id');
            Route::post('/{id}/adjust-balance', [WalletController::class, 'adjustBalance'])->whereNumber('id');
            Route::get('/{id}/history', [WalletController::class, 'history'])->whereNumber('id');
            Route::post('/{id}/reconcile', [WalletController::class, 'reconcile'])->whereNumber('id');
        });

        // Transactions (static paths registered before /{id})
        Route::prefix('transactions')->group(function (): void {
            Route::get('/', [TransactionController::class, 'index']);
            Route::post('/', [TransactionController::class, 'store']);
            Route::post('/bulk-categorize', [TransactionController::class, 'bulkCategorize']);
            Route::get('/summary', [TransactionController::class, 'summary']);
            Route::get('/{id}', [TransactionController::class, 'show'])->whereNumber('id');
            Route::put('/{id}', [TransactionController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [TransactionController::class, 'destroy'])->whereNumber('id');
            Route::post('/{id}/attachments', [TransactionController::class, 'uploadAttachment'])->whereNumber('id');
            Route::get('/{id}/attachments/{attachmentId}/download', [TransactionController::class, 'downloadAttachment'])
                ->whereNumber(['id', 'attachmentId']);
        });

        // Categories
        Route::prefix('categories')->group(function (): void {
            Route::get('/', [CategoryController::class, 'index']);
            Route::post('/', [CategoryController::class, 'store']);
            Route::put('/{id}', [CategoryController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [CategoryController::class, 'destroy'])->whereNumber('id');
        });

        // Budgets
        Route::prefix('budgets')->group(function (): void {
            Route::get('/', [BudgetController::class, 'index']);
            Route::post('/', [BudgetController::class, 'store']);
            Route::put('/{id}', [BudgetController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [BudgetController::class, 'destroy'])->whereNumber('id');
            Route::get('/{id}/performance', [BudgetController::class, 'performance'])->whereNumber('id');
        });

        // Reports & Analytics
        Route::prefix('reports')->group(function (): void {
            Route::get('/summary', [ReportController::class, 'summary']);
            Route::get('/cash-flow', [ReportController::class, 'cashFlow']);
            Route::get('/categories', [ReportController::class, 'categories']);
            Route::get('/monthly', [ReportController::class, 'monthly']);
            Route::get('/yearly', [ReportController::class, 'yearly']);
            Route::get('/net-worth', [ReportController::class, 'netWorth']);
        });

        // Financial Calendar
        Route::prefix('calendar')->group(function (): void {
            Route::get('/', [CalendarController::class, 'index']);
            Route::get('/day/{date}', [CalendarController::class, 'day'])->where('date', '\d{4}-\d{2}-\d{2}');
        });

        // Savings Goals & Emergency Fund
        Route::prefix('goals')->group(function (): void {
            Route::get('/', [GoalController::class, 'index']);
            Route::post('/', [GoalController::class, 'store']);
            Route::put('/{id}', [GoalController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [GoalController::class, 'destroy'])->whereNumber('id');
            Route::post('/{id}/contributions', [GoalController::class, 'addContribution'])->whereNumber('id');
        });

        // Debts & Receivables
        Route::prefix('debts')->group(function (): void {
            Route::get('/', [DebtController::class, 'index']);
            Route::post('/', [DebtController::class, 'store']);
            Route::put('/{id}', [DebtController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [DebtController::class, 'destroy'])->whereNumber('id');
            Route::post('/{id}/payments', [DebtController::class, 'recordPayment'])->whereNumber('id');
        });
        Route::prefix('receivables')->group(function (): void {
            Route::get('/', [DebtController::class, 'indexReceivables']);
            Route::post('/', [DebtController::class, 'storeReceivable']);
            Route::post('/{id}/payments', [DebtController::class, 'recordReceivablePayment'])->whereNumber('id');
        });

        // Split Bills
        Route::prefix('split-bills')->group(function (): void {
            Route::get('/', [SplitBillController::class, 'index']);
            Route::post('/', [SplitBillController::class, 'store']);
            Route::get('/{id}', [SplitBillController::class, 'show'])->whereNumber('id');
            Route::put('/{id}', [SplitBillController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [SplitBillController::class, 'destroy'])->whereNumber('id');
            Route::post('/{id}/participants/{participantId}/settle', [SplitBillController::class, 'settleParticipant'])
                ->whereNumber(['id', 'participantId']);
        });

        // Recurring Transactions & Installments
        Route::prefix('recurring')->group(function (): void {
            Route::get('/', [RecurringController::class, 'index']);
            Route::post('/', [RecurringController::class, 'store']);
            Route::put('/{id}', [RecurringController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [RecurringController::class, 'destroy'])->whereNumber('id');
            Route::post('/{id}/occurrences/{occurrenceId}/confirm', [RecurringController::class, 'confirmOccurrence'])
                ->whereNumber(['id', 'occurrenceId']);
        });
        Route::prefix('installments')->group(function (): void {
            Route::get('/', [InstallmentController::class, 'index']);
            Route::post('/', [InstallmentController::class, 'store']);
            Route::post('/{id}/payments', [InstallmentController::class, 'recordPayment'])->whereNumber('id');
        });

        // Assets & Investments
        Route::prefix('assets')->group(function (): void {
            Route::get('/', [AssetController::class, 'index']);
            Route::post('/', [AssetController::class, 'store']);
            Route::put('/{id}', [AssetController::class, 'update'])->whereNumber('id');
            Route::delete('/{id}', [AssetController::class, 'destroy'])->whereNumber('id');
        });
        Route::prefix('investments')->group(function (): void {
            Route::get('/holdings', [InvestmentController::class, 'index']);
            Route::post('/holdings', [InvestmentController::class, 'store']);
            Route::post('/transactions', [InvestmentController::class, 'recordTransaction']);
            Route::post('/prices', [InvestmentController::class, 'recordPrice']);
        });

        // Import & Export Center (CSV and XLSX, private authorized downloads)
        Route::prefix('imports')->group(function (): void {
            Route::post('/', [ImportController::class, 'store']);
            Route::get('/', [ImportController::class, 'index']);
            Route::get('/{id}', [ImportController::class, 'show'])->whereNumber('id');
            Route::post('/{id}/confirm', [ImportController::class, 'confirm'])->whereNumber('id');
            Route::get('/{id}/errors', [ImportController::class, 'errors'])->whereNumber('id');
        });
        Route::prefix('exports')->group(function (): void {
            Route::post('/', [ExportController::class, 'store']);
            Route::get('/', [ExportController::class, 'index']);
            Route::get('/{id}', [ExportController::class, 'show'])->whereNumber('id');
            Route::get('/{id}/download', [ExportController::class, 'download'])->whereNumber('id');
        });

        // AI Financial Assistant (draft/action-approval only, never auto-mutates ledger)
        Route::prefix('ai')->group(function (): void {
            Route::get('/conversations', [AiAssistantController::class, 'indexConversations']);
            Route::post('/conversations', [AiAssistantController::class, 'storeConversation']);
            Route::get('/conversations/{id}/messages', [AiAssistantController::class, 'listMessages'])->whereNumber('id');
            Route::post('/conversations/{id}/messages', [AiAssistantController::class, 'sendMessage'])->whereNumber('id');
            Route::get('/action-requests', [AiAssistantController::class, 'listActionRequests']);
            Route::post('/action-requests/{id}/approve', [AiAssistantController::class, 'approveAction'])->whereNumber('id');
            Route::post('/action-requests/{id}/reject', [AiAssistantController::class, 'rejectAction'])->whereNumber('id');
        });
    });
});
