export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'user'
  | 'workspace_owner'
  | 'workspace_member'
  | 'business_manager'
  | 'viewer';

export type WorkspaceType = 'personal' | 'couple' | 'business';

export type WalletType =
  | 'cash'
  | 'bank'
  | 'e_wallet'
  | 'savings'
  | 'credit_card'
  | 'paylater'
  | 'foreign_currency'
  | 'gold'
  | 'stock'
  | 'crypto'
  | 'investment'
  | 'other_asset';

export type TransactionType =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'balance_adjustment'
  | 'debt_payment'
  | 'debt_receipt'
  | 'investment_purchase'
  | 'investment_sale'
  | 'asset_purchase'
  | 'asset_sale';

export type AdjustmentDirection = 'increase' | 'decrease';

export type PeriodGranularity = 'week' | 'month' | 'year' | 'custom';

export interface SessionUser {
  id: number;
  name: string;
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  username?: string | null;
  email: string;
  emailVerified?: boolean;
  role: UserRole;
  requestedRole?: string | null;
  roleApprovalStatus?: 'approved' | 'pending' | 'rejected';
  status: 'active' | 'inactive';
  defaultCurrency: string;
  timezone: string;
  dateFormat: string;
  language: 'en' | 'id';
  theme: 'light' | 'dark';
  hideBalance: boolean;
  paydayDay: number;
  activeWorkspaceId: number;
  workspaces: WorkspaceSummary[];
}

export interface WorkspaceSummary {
  id: number;
  name: string;
  type: WorkspaceType;
  ownerUserId: number;
  defaultCurrency: string;
  role: UserRole;
}

export interface WalletFolder {
  id: number;
  workspaceId: number;
  name: string;
  sortOrder: number;
}

export interface CreditCardMeta {
  id: number;
  walletId: number;
  creditLimitMinor: number;
  billingDay: number;
  dueDay: number;
  minimumPaymentMinor: number;
}

export interface WalletRecord {
  id: number;
  workspaceId: number;
  folderId: number | null;
  folderName: string | null;
  name: string;
  icon?: string | null;
  walletType: WalletType;
  currencyCode: string;
  openingBalanceMinor: number;
  currentBalanceMinor: number;
  delta30dMinor: number;
  includeInTotal: boolean;
  institutionName: string | null;
  isActive: boolean;
  creditCard: CreditCardMeta | null;
  sparkline: Array<{ date: string; balanceMinor: number }>;
  convertedIdrMinor: number;
  rateToIdr: number;
}

export interface CategoryRecord {
  id: number;
  workspaceId: number;
  name: string;
  type: 'income' | 'expense';
  kind: 'need' | 'want' | 'savings' | 'income';
  icon: string;
  color: string;
  parentId: number | null;
  sortOrder: number;
  isFavorite: boolean;
  isDefault: boolean;
}

export interface TransactionRecord {
  id: number;
  publicId: string;
  workspaceId: number;
  walletId: number;
  walletName: string;
  destinationWalletId: number | null;
  destinationWalletName: string | null;
  transactionGroupId: string | null;
  transactionNumber: string;
  transactionType: TransactionType;
  transferDirection: 'out' | 'in' | null;
  adjustmentDirection: AdjustmentDirection | null;
  categoryId: number | null;
  categoryName: string | null;
  categoryIcon: string | null;
  categoryKind: 'need' | 'want' | 'savings' | 'income' | null;
  description: string;
  amountMinor: number;
  currencyCode: string;
  transactionDate: string;
  notes: string | null;
  tags: string[];
  attachmentId: number | null;
  attachmentFilename: string | null;
  status: 'posted' | 'pending' | 'void';
  createdAt: string;
}

export interface BudgetCategoryItem {
  categoryId: number;
  categoryName: string;
  categoryIcon: string;
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percentage: number;
  status: 'on_track' | 'needs_attention' | 'over_budget' | 'no_limit';
}

export interface BudgetRecord {
  id: number;
  workspaceId: number;
  name: string;
  budgetType: 'monthly' | 'weekly' | 'payday' | '50_30_20' | 'custom';
  periodType: 'weekly' | 'monthly' | 'custom';
  startDate: string;
  endDate: string;
  totalLimitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  safePerDayMinor: number;
  percentage: number;
  status: 'on_track' | 'needs_attention' | 'over_budget' | 'no_limit';
  alertThreshold: number;
  categories: BudgetCategoryItem[];
}

export interface GoalRecord {
  id: number;
  workspaceId: number;
  name: string;
  goalType: 'savings' | 'emergency_fund';
  targetAmountMinor: number;
  currentAmountMinor: number;
  currencyCode: string;
  targetDate: string | null;
  status: 'active' | 'completed' | 'archived';
  percentage: number;
}

export interface DebtRecord {
  id: number;
  workspaceId: number;
  recordKind: 'debt' | 'receivable';
  counterpartyName: string;
  principalAmountMinor: number;
  outstandingAmountMinor: number;
  interestRate: number;
  startDate: string;
  dueDate: string | null;
  status: 'active' | 'settled' | 'overdue';
  notes: string | null;
  payments: Array<{
    id: number;
    amountMinor: number;
    paymentDate: string;
    walletId: number;
    walletName: string;
    notes: string | null;
  }>;
}

export interface SplitBillRecord {
  id: number;
  workspaceId: number;
  title: string;
  splitMethod: 'equal' | 'custom' | 'percentage' | 'item_based';
  totalAmountMinor: number;
  currencyCode: string;
  paidBy: string;
  billDate: string;
  status: 'open' | 'settled';
  participants: Array<{
    id: number;
    participantName: string;
    shareAmountMinor: number;
    paidAmountMinor: number;
    settlementStatus: 'unpaid' | 'partial' | 'settled';
  }>;
}

export interface RecurringRecord {
  id: number;
  workspaceId: number;
  title: string;
  transactionType: 'income' | 'expense';
  walletId: number;
  walletName: string;
  categoryId: number | null;
  categoryName: string | null;
  amountMinor: number;
  currencyCode: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  intervalValue: number;
  startDate: string;
  nextExecutionDate: string;
  confirmationRequired: boolean;
  status: 'active' | 'paused';
}

export interface InstallmentRecord {
  id: number;
  workspaceId: number;
  name: string;
  walletId: number;
  walletName: string;
  principalAmountMinor: number;
  interestRate: number;
  totalInstallments: number;
  installmentAmountMinor: number;
  remainingInstallments: number;
  startDate: string;
  dueDay: number;
  status: 'active' | 'completed';
}

export interface AssetRecord {
  id: number;
  workspaceId: number;
  name: string;
  assetType: 'gold' | 'property' | 'vehicle' | 'deposit' | 'other_asset';
  purchasePriceMinor: number;
  currentValueMinor: number;
  purchaseDate: string;
  currencyCode: string;
  walletId: number | null;
}

export interface InvestmentHoldingRecord {
  id: number;
  workspaceId: number;
  assetType: 'stock' | 'mutual_fund' | 'etf' | 'gold' | 'bond' | 'crypto' | 'deposit';
  symbol: string;
  assetName: string;
  quantity: number;
  averagePriceMinor: number;
  currentPriceMinor: number;
  currencyCode: string;
  totalCostMinor: number;
  currentValueMinor: number;
  unrealizedPnlMinor: number;
  roiPercent: number;
}

export interface ExchangeRateRecord {
  pair: string;
  baseCurrency: string;
  quoteCurrency: string;
  rateMicros: number;
  rateDisplay: number;
  changePercent: number;
  updatedAt: string;
}

export interface NotificationRecord {
  id: number;
  title: string;
  message: string;
  notificationType: 'budget' | 'bill' | 'goal' | 'system';
  isRead: boolean;
  createdAt: string;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data?: T;
  errors?: Record<string, string[]>;
}
