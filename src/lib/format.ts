import { DateRangeFilter } from '@/src/types/erp';

export function formatINR(value: number | undefined | null, showDecimals = false): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(num);
}

export function formatNumberIN(value: number | undefined | null): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  return new Intl.NumberFormat('en-IN').format(num);
}

/** Format YYYY-MM-DD to DD-MM-YYYY */
export function formatDateDDMMYYYY(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  return `${d}-${m}-${y}`;
}

/** Format Firestore Timestamp / Date / ISO string to DD-MM-YYYY HH:mm */
export function formatTimestampDDMMYYYY(ts: unknown): string {
  if (!ts) return '—';
  let date: Date | null = null;
  if (typeof ts === 'string' || typeof ts === 'number') {
    date = new Date(ts);
  } else if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMonthBounds(year: number, month: number): { startDate: string; endDate: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(year, month, 0).getDate();
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function getYearBounds(year: number): { startDate: string; endDate: string } {
  return {
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
  };
}

export function getActiveRangeBounds(filter: DateRangeFilter): { startDate: string; endDate: string } {
  if (filter.mode === 'month') return getMonthBounds(filter.year, filter.month);
  if (filter.mode === 'year') return getYearBounds(filter.year);
  return {
    startDate: filter.startDate || '2000-01-01',
    endDate: filter.endDate || '2099-12-31',
  };
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function formatRangeLabel(filter: DateRangeFilter): string {
  if (filter.mode === 'month') {
    return `${MONTH_NAMES[filter.month - 1]} ${filter.year}`;
  }
  if (filter.mode === 'year') {
    return `Year ${filter.year}`;
  }
  return `${formatDateDDMMYYYY(filter.startDate)} to ${formatDateDDMMYYYY(filter.endDate)}`;
}

export function isDateInRange(isoDate: string | undefined, startDate: string, endDate: string): boolean {
  if (!isoDate) return false;
  const d = isoDate.slice(0, 10);
  return d >= startDate && d <= endDate;
}

export function getExpiryStatus(isoDate?: string): 'ok' | 'expiring' | 'expired' | 'none' {
  if (!isoDate) return 'none';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return 'none';
  const diffDays = Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'expired';
  if (diffDays <= 30) return 'expiring';
  return 'ok';
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function makeCode(prefix: string, existingCount: number): string {
  const next = String(existingCount + 1).padStart(4, '0');
  return `${prefix}-${next}`;
}

export function sanitizeStr(val: string | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

export function roundMoney(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 100) / 100;
}

export function isValidPaymentStatusLabel(status: string): string {
  if (status === 'paid') return 'Paid';
  if (status === 'partial') return 'Partially Paid';
  return 'Unpaid';
}

export function formatVehicleStatus(status: string): string {
  if (status === 'active') return 'Active';
  if (status === 'maintenance') return 'Under Maintenance';
  return 'Inactive';
}

export function formatDriverStatus(status: string): string {
  if (status === 'active') return 'Active';
  if (status === 'on_leave') return 'On Leave';
  return 'Inactive';
}

export function formatTripStatus(status: string): string {
  if (status === 'completed') return 'Completed';
  if (status === 'ongoing') return 'Ongoing';
  return 'Cancelled';
}
