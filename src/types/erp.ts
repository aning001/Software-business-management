export type VehicleCategory =
  | 'Sedan'
  | 'SUV'
  | 'Hatchback'
  | 'Tempo Traveller'
  | 'Bus'
  | 'MUV'
  | 'Commercial'
  | 'Other';

export type FuelType =
  | 'CNG'
  | 'Petrol'
  | 'Diesel'
  | 'CNG + Petrol'
  | 'Electric'
  | 'Hybrid';

export type VehicleStatus = 'active' | 'inactive' | 'maintenance';
export type DriverStatus = 'active' | 'inactive' | 'on_leave';
export type TripStatus = 'completed' | 'ongoing' | 'cancelled';
export type PaymentStatus = 'paid' | 'partial' | 'unpaid';
export type PaymentMethod = 'Cash' | 'UPI' | 'Bank Transfer' | 'Card' | 'Other';
export type ExpenseScope = 'vehicle' | 'business';
export type ExpenseCategory = 'fuel' | 'maintenance' | 'other' | 'business';
export type DutyStatus = 'present' | 'absent' | 'half_day';

export const VEHICLE_CATEGORIES: VehicleCategory[] = [
  'Sedan',
  'SUV',
  'Hatchback',
  'Tempo Traveller',
  'Bus',
  'MUV',
  'Commercial',
  'Other',
];

export const FUEL_TYPES: FuelType[] = [
  'CNG',
  'Petrol',
  'Diesel',
  'CNG + Petrol',
  'Electric',
  'Hybrid',
];

export const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Card',
  'Other',
];

export const EXPENSE_SUBCATEGORIES: Record<ExpenseCategory, string[]> = {
  fuel: ['CNG', 'Petrol', 'Diesel', 'Other Fuel'],
  maintenance: [
    'Regular Servicing',
    'Engine Oil',
    'Engine Repair',
    'Tyre Replacement',
    'Battery',
    'Brake Repair',
    'Mechanical Repair',
    'Washing',
  ],
  other: ['Insurance', 'Permit', 'Challan', 'Parking', 'Toll', 'Miscellaneous'],
  business: [
    'Office Rent',
    'Driver Salary',
    'Staff Salary',
    'Electricity & Utilities',
    'Phone & Internet',
    'Stationery & Software',
    'Marketing',
    'Other Business Expense',
  ],
};

export const BRAND_LOGO_PATH = '/src/assets/images/tripurari_logo_1798429832437.jpg';
export const LOGIN_BANNER_PATH = '/src/assets/images/login_fleet_banner_1798429832410.jpg';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'jhaashish054@gmail.com';
export const AUTHORIZED_ADMIN_EMAILS: readonly string[] = [
  'jhaashish054@gmail.com',
  'enterprisessaradha779@gmail.com',
];

export interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin';
  lastLoginAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusinessSettings {
  businessName: string;
  tagline?: string;
  logoUrl?: string;
  address?: string;
  phone?: string;
  email?: string;
  gstNumber?: string;
  currency: 'INR';
  dateFormat: 'DD-MM-YYYY';
  financialYear?: string;
  invoicePrefix?: string;
  invoiceFooter?: string;
  bankDetails?: string;
  demoDataLoaded?: boolean;
  googleFolderId?: string;
  googleFolderUrl?: string;
  googleSheetId?: string;
  googleSheetUrl?: string;
  googleSummaryDocId?: string;
  googleSummaryDocUrl?: string;
  googleAutoSync?: boolean;
  googleLastSyncedAt?: string;
  updatedAt?: unknown;
}

export interface Vehicle {
  id: string;
  vehicleCode: string;
  regNumber: string;
  model: string;
  category: VehicleCategory;
  fuelType: FuelType;
  regDate?: string;
  insuranceExpiry?: string;
  fitnessExpiry?: string;
  permitExpiry?: string;
  currentDriverId?: string;
  currentDriverName?: string;
  status: VehicleStatus;
  notes?: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Driver {
  id: string;
  driverCode: string;
  fullName: string;
  mobile: string;
  address?: string;
  licenseNumber?: string;
  licenseExpiry?: string;
  joiningDate?: string;
  assignedVehicleId?: string;
  assignedVehicleReg?: string;
  monthlySalary?: number;
  status: DriverStatus;
  notes?: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AssignmentHistory {
  id: string;
  vehicleId: string;
  vehicleReg: string;
  driverId: string;
  driverName: string;
  assignedFrom: string;
  assignedTo?: string;
  notes?: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Customer {
  id: string;
  customerCode: string;
  name: string;
  mobile: string;
  address?: string;
  businessName?: string;
  notes?: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Trip {
  id: string;
  tripCode: string;
  tripDate: string; // YYYY-MM-DD stored internally, displayed DD-MM-YYYY
  customerId: string;
  customerName: string;
  customerMobile?: string;
  vehicleId: string;
  vehicleReg: string;
  driverId: string;
  driverName: string;
  pickupLocation: string;
  destinationLocation: string;
  startOdometer: number;
  endOdometer: number;
  totalKm: number;
  agreedAmount: number;
  additionalCharges: number;
  discount: number;
  finalAmount: number;
  totalPaid: number;
  remainingBalance: number;
  paymentStatus: PaymentStatus;
  status: TripStatus;
  cancelReason?: string;
  notes?: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Payment {
  id: string;
  paymentCode: string;
  tripId: string;
  tripCode: string;
  customerId: string;
  customerName: string;
  paymentDate: string; // YYYY-MM-DD
  amount: number;
  paymentMethod: PaymentMethod;
  transactionRef?: string;
  idempotencyKey?: string;
  notes?: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Expense {
  id: string;
  expenseCode: string;
  expenseDate: string; // YYYY-MM-DD
  scope: ExpenseScope;
  vehicleId?: string;
  vehicleReg?: string;
  category: ExpenseCategory;
  subCategory: string;
  description?: string;
  fuelQuantity?: number;
  unitPrice?: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  vendorName?: string;
  receiptRef?: string;
  notes?: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DutyRecord {
  id: string;
  driverId: string;
  driverName: string;
  vehicleId?: string;
  vehicleReg?: string;
  dutyDate: string; // YYYY-MM-DD
  status: DutyStatus;
  notes?: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  entityType:
    | 'vehicle'
    | 'driver'
    | 'customer'
    | 'trip'
    | 'payment'
    | 'expense'
    | 'duty'
    | 'settings'
    | 'demo'
    | 'backup';
  entityId: string;
  action: 'create' | 'update' | 'cancel' | 'delete' | 'restore';
  summary: string;
  amount?: number;
  performedBy: string;
  createdAt?: unknown;
}

export type NavSection =
  | 'dashboard'
  | 'vehicles'
  | 'drivers'
  | 'customers'
  | 'trips'
  | 'payments'
  | 'expenses'
  | 'reports'
  | 'workspace'
  | 'settings';

export interface DateRangeFilter {
  mode: 'month' | 'custom' | 'year';
  month: number; // 1-12
  year: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}
