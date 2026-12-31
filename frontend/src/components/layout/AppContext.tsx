'use client';

import { createContext, useContext } from 'react';
import type { AppLanguage, TranslationKey } from '@/lib/i18n/translations';
import type { ExchangeRateRecord, NotificationRecord, SessionUser } from '@/types/finance';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error' | 'info';
}

export interface DrawerPrefill {
  mode?: 'out' | 'in' | 'transfer' | 'adjustment';
  walletId?: number;
  destinationWalletId?: number;
  description?: string;
  amount?: string;
  categoryId?: number;
  date?: string;
  transactionId?: number;
  notes?: string;
}

export interface AppContextValue {
  user: SessionUser;
  setUser: (user: SessionUser) => void;
  activeWorkspaceId: number;
  periodMonth: string; // YYYY-MM
  setPeriodMonth: (month: string) => void;
  hideBalance: boolean;
  toggleHideBalance: () => Promise<void>;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => Promise<void>;
  t: (key: TranslationKey) => string;
  theme: 'light' | 'dark';
  toggleTheme: () => Promise<void>;
  sidebarBalanceMinor: number;
  streakDays: number;
  exchangeRates: ExchangeRateRecord[];
  notifications: NotificationRecord[];
  refreshShell: () => Promise<void>;
  dataVersion: number;
  bumpDataVersion: () => void;
  switchWorkspace: (workspaceId: number) => Promise<void>;
  openTransactionDrawer: (prefill?: DrawerPrefill) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  notify: (message: string, tone?: ToastItem['tone']) => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside AppShell');
  }
  return ctx;
}
