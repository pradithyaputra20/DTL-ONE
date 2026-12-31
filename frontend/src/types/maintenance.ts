export type StockStatus = 'normal' | 'low_stock' | 'out_of_stock';
export type SparepartItemType = 'liquid' | 'solid' | 'other';
export type DeadlineStatus = 'safe' | 'approaching' | 'expired';
export type MaintenanceTxType = 'stock_in' | 'stock_out';

export interface MaintenanceCategoryRecord {
  id: number;
  workspaceId: number;
  name: string;
  icon: string;
  color: string;
  description: string | null;
  sparepartCount: number;
  totalQuantity: number;
  createdAt: string;
  updatedAt: string;
}

export interface SparepartRecord {
  id: number;
  publicId: string;
  workspaceId: number;
  categoryId: number;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  name: string;
  icon: string | null;
  itemType: SparepartItemType;
  unit: string;
  currentStock: number;
  minStock: number;
  status: StockStatus;
  description: string | null;
  imagePath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeadlineInfo {
  dueDate: string;
  daysRemaining: number;
  status: DeadlineStatus;
  progressPercent: number;
  nextReminderDate: string | null;
  reminderDays: number[];
}

export interface VehicleRecord {
  id: number;
  publicId: string;
  workspaceId: number;
  plateNumber: string;
  name: string;
  vehicleType: string;
  specification: string | null;
  driver: string;
  iconType: 'preset' | 'emoji' | 'upload';
  iconValue: string;
  kirDueDate: string;
  stnkDueDate: string;
  kir: DeadlineInfo;
  stnk: DeadlineInfo;
  reminderDays: number[];
  description: string | null;
  totalMaintenanceCount: number;
  totalQuantityUsed: number;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenanceTransactionItemRecord {
  id: number;
  transactionId: number;
  sparepartId: number | null;
  categoryId: number | null;
  quantity: number;
  unit: string;
  sparepartName: string;
  categoryName: string;
}

export interface MaintenanceAttachmentRecord {
  id: number;
  transactionId: number;
  fileName: string;
  mimeType: string;
  fileSize: number;
  url: string;
  createdAt: string;
}

export interface MaintenanceTransactionRecord {
  id: number;
  publicId: string;
  transactionCode: string;
  workspaceId: number;
  type: MaintenanceTxType;
  vehicleId: number | null;
  plateNumber: string | null;
  vehicleName: string | null;
  driverName: string | null;
  supplierName: string | null;
  supplierOrigin: string | null;
  invoiceNumber: string | null;
  transactionDate: string;
  transactionTime: string;
  description: string | null;
  items: MaintenanceTransactionItemRecord[];
  attachments: MaintenanceAttachmentRecord[];
  createdAt: string;
}

export interface VehicleCalendarEvent {
  id: string;
  vehicleId: number;
  plateNumber: string;
  vehicleName: string;
  driver: string;
  eventType: 'kir_due' | 'stnk_due' | 'kir_reminder' | 'stnk_reminder';
  label: string;
  date: string;
  dueDate: string;
  daysBefore: number;
  status: DeadlineStatus;
}

export interface MaintenanceDashboardData {
  summary: {
    totalSparepartTypes: number;
    totalStockQuantity: number;
    totalCategories: number;
    totalVehicles: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalStockInTx: number;
    totalStockOutTx: number;
  };
  categoriesOverview: Array<{
    id: number;
    name: string;
    icon: string;
    color: string;
    items: Array<{
      id: number;
      name: string;
      currentStock: number;
      minStock: number;
      unit: string;
      status: StockStatus;
    }>;
  }>;
  lowStockItems: SparepartRecord[];
  recentTransactions: MaintenanceTransactionRecord[];
  upcomingDeadlines: VehicleCalendarEvent[];
}

export interface MaintenanceReportData {
  granularity: 'daily' | 'weekly' | 'monthly' | 'custom';
  startDate: string;
  endDate: string;
  summary: {
    totalStockInQty: number;
    totalStockOutQty: number;
    totalStockInTx: number;
    totalStockOutTx: number;
    currentStockQty: number;
    lowStockCount: number;
  };
  topUsedSpareparts: Array<{
    sparepartId: number | null;
    sparepartName: string;
    categoryName: string;
    unit: string;
    totalOutQty: number;
    usageCount: number;
  }>;
  lowStockSpareparts: SparepartRecord[];
  vehicleUsage: Array<{
    vehicleId: number;
    plateNumber: string;
    vehicleName: string;
    driver: string;
    txCount: number;
    totalOutQty: number;
  }>;
  activitySeries: Array<{
    date: string;
    stockInQty: number;
    stockOutQty: number;
    txCount: number;
  }>;
}
