import React, { useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  DateRangeFilter,
  Driver,
  DutyRecord,
  Expense,
  NavSection,
  Payment,
  Trip,
  Vehicle,
} from '@/src/types/erp';
import {
  buildBusinessSummary,
  buildDriverReportRows,
  buildVehicleReportRows,
  classifyExpenseBucket,
} from '@/src/lib/accounting';
import {
  formatDateDDMMYYYY,
  formatDriverStatus,
  formatINR,
  formatNumberIN,
  formatRangeLabel,
  formatVehicleStatus,
  getActiveRangeBounds,
  isDateInRange,
  roundMoney,
} from '@/src/lib/format';
import { Modal, primaryBtnCls, secondaryBtnCls } from './ui/SharedUI';

export type DashboardModalType =
  | null
  | { kind: 'billing' }
  | { kind: 'received' }
  | { kind: 'outstanding' }
  | { kind: 'expenses' }
  | { kind: 'profit' }
  | { kind: 'vehicles' }
  | { kind: 'drivers' }
  | { kind: 'trips' }
  | { kind: 'vehicle_detail'; vehicleId: string };

export function DashboardDetailModal({
  modal,
  onClose,
  vehicles,
  drivers,
  trips,
  payments,
  expenses,
  dutyRecords,
  dateFilter,
  onNavigate,
  onOpenEntity,
}: {
  modal: DashboardModalType;
  onClose: () => void;
  vehicles: Vehicle[];
  drivers: Driver[];
  trips: Trip[];
  payments: Payment[];
  expenses: Expense[];
  dutyRecords: DutyRecord[];
  dateFilter: DateRangeFilter;
  onNavigate: (section: NavSection) => void;
  onOpenEntity: (section: NavSection, entityId: string) => void;
}) {
  const [salaryBasis, setSalaryBasis] = useState<'actual' | '30'>('30');
  const [tripTab, setTripTab] = useState<'all' | 'completed' | 'ongoing' | 'cancelled'>('all');

  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const periodLabel = formatRangeLabel(dateFilter);

  const actualDaysInRange = useMemo(() => {
    const s = new Date(`${startDate}T00:00:00`);
    const e = new Date(`${endDate}T00:00:00`);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 30;
    return Math.max(1, Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1);
  }, [startDate, endDate]);

  const daysInPeriod = salaryBasis === '30' && dateFilter.mode === 'month' ? 30 : actualDaysInRange;

  const periodTrips = useMemo(
    () => trips.filter((t) => isDateInRange(t.tripDate, startDate, endDate)),
    [trips, startDate, endDate],
  );
  const activeTrips = useMemo(
    () => periodTrips.filter((t) => t.status !== 'cancelled'),
    [periodTrips],
  );
  const periodPayments = useMemo(() => {
    const cancelledIds = new Set(periodTrips.filter((t) => t.status === 'cancelled').map((t) => t.id));
    return payments.filter((p) => !cancelledIds.has(p.tripId) && isDateInRange(p.paymentDate, startDate, endDate));
  }, [payments, periodTrips, startDate, endDate]);
  const periodExpenses = useMemo(
    () => expenses.filter((e) => isDateInRange(e.expenseDate, startDate, endDate)),
    [expenses, startDate, endDate],
  );

  const summary = useMemo(
    () => buildBusinessSummary(trips, payments, expenses, startDate, endDate),
    [trips, payments, expenses, startDate, endDate],
  );
  const vehicleRows = useMemo(
    () => buildVehicleReportRows(vehicles, trips, expenses, payments, startDate, endDate),
    [vehicles, trips, expenses, payments, startDate, endDate],
  );
  const driverRows = useMemo(
    () => buildDriverReportRows(drivers, trips, dutyRecords, startDate, endDate),
    [drivers, trips, dutyRecords, startDate, endDate],
  );

  // Customer-wise aggregation for Received modal
  const customerReceivedMap = useMemo(() => {
    const map = new Map<string, { customerName: string; count: number; total: number }>();
    for (const p of periodPayments) {
      const cur = map.get(p.customerId) || { customerName: p.customerName, count: 0, total: 0 };
      cur.count += 1;
      cur.total += p.amount;
      map.set(p.customerId, cur);
    }
    return Array.from(map.entries()).map(([customerId, v]) => ({ customerId, ...v })).sort((a, b) => b.total - a.total);
  }, [periodPayments]);

  // Customer-wise outstanding for Outstanding modal
  const pendingTrips = useMemo(
    () => activeTrips.filter((t) => t.remainingBalance > 0),
    [activeTrips],
  );
  const customerPendingMap = useMemo(() => {
    const map = new Map<string, { customerName: string; mobile: string; trips: number; billed: number; paid: number; due: number }>();
    for (const t of pendingTrips) {
      const cur = map.get(t.customerId) || {
        customerName: t.customerName,
        mobile: t.customerMobile || '—',
        trips: 0,
        billed: 0,
        paid: 0,
        due: 0,
      };
      cur.trips += 1;
      cur.billed += t.finalAmount;
      cur.paid += t.totalPaid;
      cur.due += t.remainingBalance;
      map.set(t.customerId, cur);
    }
    return Array.from(map.entries()).map(([customerId, v]) => ({ customerId, ...v })).sort((a, b) => b.due - a.due);
  }, [pendingTrips]);

  if (!modal) return null;

  // Determine title & subtitle
  let title = '';
  let subtitle = `${periodLabel} · INR (₹)`;
  let maxWidth = 'max-w-4xl';

  if (modal.kind === 'billing') {
    title = `Trip Billing Breakdown — ${formatINR(summary.billedRevenue)}`;
    subtitle = `${activeTrips.length} active trip(s) in ${periodLabel} · Cancelled trips excluded`;
  } else if (modal.kind === 'received') {
    title = `Amount Received Breakdown — ${formatINR(summary.cashCollected)}`;
    subtitle = `${periodPayments.length} payment(s) received in ${periodLabel}`;
  } else if (modal.kind === 'outstanding') {
    title = `Outstanding Balance — ${formatINR(summary.outstandingAmount)}`;
    subtitle = `${pendingTrips.length} unpaid/partial trip(s) in ${periodLabel}`;
  } else if (modal.kind === 'expenses') {
    title = `Expense Breakdown — ${formatINR(summary.totalOperatingExpenses)}`;
    subtitle = `${periodExpenses.length} expense entry/entries in ${periodLabel}`;
  } else if (modal.kind === 'profit') {
    title = `Operating Profit Calculation — ${formatINR(summary.netOperatingProfit)}`;
    subtitle = `Recognized Revenue − Recognized Operating Expenses (${periodLabel})`;
  } else if (modal.kind === 'vehicles') {
    title = `Fleet Overview (${vehicles.length} Vehicles)`;
    subtitle = `Click any vehicle to open its full profile · ${periodLabel}`;
    maxWidth = 'max-w-5xl';
  } else if (modal.kind === 'drivers') {
    title = `Driver Working Days & Payable Calculation`;
    subtitle = `${drivers.length} driver(s) · Unique trip dates + manual duty records (${periodLabel})`;
    maxWidth = 'max-w-5xl';
  } else if (modal.kind === 'trips') {
    title = `Trips Breakdown (${periodTrips.length})`;
    subtitle = `${summary.completedTrips} completed · ${summary.ongoingTrips} ongoing · ${summary.cancelledTrips} cancelled (${periodLabel})`;
    maxWidth = 'max-w-5xl';
  } else if (modal.kind === 'vehicle_detail') {
    const v = vehicles.find((x) => x.id === modal.vehicleId);
    title = v ? `${v.regNumber} — ${v.model}` : 'Vehicle Details';
    subtitle = `${v?.currentDriverName ? `Driver: ${v.currentDriverName} · ` : ''}${periodLabel}`;
    maxWidth = 'max-w-4xl';
  }

  return (
    <Modal open={Boolean(modal)} onClose={onClose} title={title} subtitle={subtitle} maxWidth={maxWidth}>
      {/* 1. TRIP BILLING */}
      {modal.kind === 'billing' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <MiniSum label="Active Trips" value={String(activeTrips.length)} />
            <MiniSum label="Total KM" value={`${formatNumberIN(summary.totalKm)} km`} />
            <MiniSum label="Total Billed" value={formatINR(summary.billedRevenue)} />
            <MiniSum label="Balance Pending" value={formatINR(summary.outstandingAmount)} tone="warning" />
          </div>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Route</th>
                  <th className="px-3 py-2.5">Vehicle / Driver</th>
                  <th className="px-3 py-2.5 text-right">KM</th>
                  <th className="px-3 py-2.5 text-right">Final Bill</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeTrips.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 whitespace-nowrap">
                    <td className="px-3 py-2 font-mono tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</td>
                    <td className="px-3 py-2">
                      <button
                        onClick={() => { onClose(); onOpenEntity('customers', t.customerId); }}
                        className="font-medium text-[#0F2942] dark:text-amber-400 hover:underline cursor-pointer"
                      >
                        {t.customerName}
                      </button>
                      {t.customerMobile && <span className="block font-mono text-[11px] text-slate-400">{t.customerMobile}</span>}
                    </td>
                    <td className="px-3 py-2">{t.pickupLocation} → {t.destinationLocation}</td>
                    <td className="px-3 py-2">
                      <span className="font-mono">{t.vehicleReg}</span>
                      <span className="block text-[11px] text-slate-500">{t.driverName}</span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatNumberIN(t.totalKm)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">{formatINR(t.finalAmount)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(t.totalPaid)}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${t.remainingBalance > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'}`}>{formatINR(t.remainingBalance)}</td>
                  </tr>
                ))}
                {activeTrips.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No active trips in this period.</td></tr>
                )}
              </tbody>
              {activeTrips.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 dark:bg-slate-900 font-semibold border-t border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    <td className="px-3 py-2.5" colSpan={4}>GRAND TOTAL</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(summary.totalKm)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(summary.billedRevenue)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(activeTrips.reduce((s, t) => s + t.totalPaid, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatINR(summary.outstandingAmount)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={secondaryBtnCls}>Close</button>
            <button onClick={() => { onClose(); onNavigate('trips'); }} className={primaryBtnCls}>
              Open Trips Module <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 2. AMOUNT RECEIVED */}
      {modal.kind === 'received' && (
        <div className="space-y-5">
          {customerReceivedMap.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Customer-Wise Total Received
              </h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {customerReceivedMap.map((c) => (
                  <button
                    key={c.customerId}
                    onClick={() => { onClose(); onOpenEntity('customers', c.customerId); }}
                    className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#0F2942]/40 dark:hover:border-amber-500/40 bg-slate-50/60 dark:bg-slate-900/50 transition-colors cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{c.customerName}</p>
                    <div className="flex items-baseline justify-between mt-1">
                      <span className="text-[11px] text-slate-500">{c.count} payment(s)</span>
                      <span className="font-mono text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(c.total)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              All Payments Received in {periodLabel}
            </h3>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Receipt</th>
                    <th className="px-3 py-2.5">Customer</th>
                    <th className="px-3 py-2.5">Trip</th>
                    <th className="px-3 py-2.5">Method</th>
                    <th className="px-3 py-2.5">Ref</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {periodPayments.map((p) => (
                    <tr key={p.id} className="whitespace-nowrap">
                      <td className="px-3 py-2 font-mono tabular-nums">{formatDateDDMMYYYY(p.paymentDate)}</td>
                      <td className="px-3 py-2 font-mono">{p.paymentCode}</td>
                      <td className="px-3 py-2 font-medium">{p.customerName}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">{p.tripCode}</td>
                      <td className="px-3 py-2">{p.paymentMethod}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">{p.transactionRef || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(p.amount)}</td>
                    </tr>
                  ))}
                  {periodPayments.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No payments received in this period.</td></tr>
                  )}
                </tbody>
                {periodPayments.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-50 dark:bg-slate-900 font-semibold border-t border-slate-200 dark:border-slate-700">
                      <td colSpan={6} className="px-3 py-2.5">TOTAL RECEIVED</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(summary.cashCollected)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={secondaryBtnCls}>Close</button>
            <button onClick={() => { onClose(); onNavigate('payments'); }} className={primaryBtnCls}>
              Open Payments Module <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 3. OUTSTANDING */}
      {modal.kind === 'outstanding' && (
        <div className="space-y-5">
          {customerPendingMap.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Customer-Wise Pending Balance (बकाया)
              </h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {customerPendingMap.map((c) => (
                  <button
                    key={c.customerId}
                    onClick={() => { onClose(); onOpenEntity('customers', c.customerId); }}
                    className="text-left p-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 hover:border-amber-400 transition-colors cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{c.customerName}</p>
                    <p className="text-[11px] font-mono text-slate-500">{c.mobile} · {c.trips} trip(s)</p>
                    <div className="flex items-baseline justify-between mt-1.5 text-[11px]">
                      <span className="text-slate-500">Paid {formatINR(c.paid)} / {formatINR(c.billed)}</span>
                      <span className="font-mono text-sm font-semibold tabular-nums text-amber-700 dark:text-amber-400">{formatINR(c.due)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Unpaid &amp; Partially Paid Trips
            </h3>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                    <th className="px-3 py-2.5">Trip Date</th>
                    <th className="px-3 py-2.5">Customer</th>
                    <th className="px-3 py-2.5">Route</th>
                    <th className="px-3 py-2.5 text-right">Billed</th>
                    <th className="px-3 py-2.5 text-right">Received</th>
                    <th className="px-3 py-2.5 text-right">Pending Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pendingTrips.map((t) => (
                    <tr key={t.id} className="whitespace-nowrap">
                      <td className="px-3 py-2 font-mono tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</td>
                      <td className="px-3 py-2 font-medium">{t.customerName}<span className="block font-mono text-[11px] text-slate-400">{t.customerMobile || '—'}</span></td>
                      <td className="px-3 py-2">{t.pickupLocation} → {t.destinationLocation}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(t.finalAmount)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(t.totalPaid)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">{formatINR(t.remainingBalance)}</td>
                    </tr>
                  ))}
                  {pendingTrips.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">All trips in this period are fully paid!</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={secondaryBtnCls}>Close</button>
            <button onClick={() => { onClose(); onNavigate('payments'); }} className={primaryBtnCls}>
              Record Payment <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 4. TOTAL EXPENSES */}
      {modal.kind === 'expenses' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <MiniSum label="CNG" value={formatINR(summary.cngExpense)} />
            <MiniSum label="Petrol" value={formatINR(summary.petrolExpense)} />
            <MiniSum label="Diesel" value={formatINR(summary.dieselExpense)} />
            <MiniSum label="Other Fuel" value={formatINR(summary.otherFuelExpense)} />
            <MiniSum label="Servicing" value={formatINR(summary.servicingExpense)} />
            <MiniSum label="Repairs" value={formatINR(summary.repairExpense)} />
            <MiniSum label="Other Vehicle" value={formatINR(summary.otherVehicleExpenses)} />
            <MiniSum label="Business Overhead" value={formatINR(summary.otherBusinessExpenses)} />
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Vehicle / Scope</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5">Vendor / Description</th>
                  <th className="px-3 py-2.5">Method</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {periodExpenses.map((e) => (
                  <tr key={e.id} className="whitespace-nowrap">
                    <td className="px-3 py-2 font-mono tabular-nums">{formatDateDDMMYYYY(e.expenseDate)}</td>
                    <td className="px-3 py-2 font-mono">{e.scope === 'business' ? 'Business' : (e.vehicleReg || '—')}</td>
                    <td className="px-3 py-2 font-medium">{e.subCategory}</td>
                    <td className="px-3 py-2 text-slate-500">{[e.vendorName, e.description].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="px-3 py-2">{e.paymentMethod}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-red-700 dark:text-red-400">{formatINR(e.totalAmount)}</td>
                  </tr>
                ))}
                {periodExpenses.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No expenses recorded in this period.</td></tr>
                )}
              </tbody>
              {periodExpenses.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 dark:bg-slate-900 font-semibold border-t border-slate-200 dark:border-slate-700">
                    <td colSpan={5} className="px-3 py-2.5">TOTAL OPERATING EXPENSES</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-red-700 dark:text-red-400">{formatINR(summary.totalOperatingExpenses)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={secondaryBtnCls}>Close</button>
            <button onClick={() => { onClose(); onNavigate('expenses'); }} className={primaryBtnCls}>
              Open Expenses Module <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 5. OPERATING PROFIT */}
      {modal.kind === 'profit' && (
        <div className="space-y-5">
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            <CalcRow label="Total Recognized Trip Revenue (Billed, excl. cancelled)" value={formatINR(summary.billedRevenue)} sign="+" />
            <CalcRow label="Fuel Expenses (CNG + Petrol + Diesel + Other)" value={formatINR(summary.totalFuelExpense)} sign="−" />
            <CalcRow label="Maintenance (Servicing + Repairs)" value={formatINR(summary.servicingExpense + summary.repairExpense)} sign="−" />
            <CalcRow label="Other Vehicle Expenses (Toll, Insurance, Permit, etc.)" value={formatINR(summary.otherVehicleExpenses)} sign="−" />
            <CalcRow label="Other Business Expenses" value={formatINR(summary.otherBusinessExpenses)} sign="−" />
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900 flex items-center justify-between font-semibold">
              <span>Net Operating Profit</span>
              <span className={`font-mono text-lg tabular-nums ${summary.netOperatingProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                {formatINR(summary.netOperatingProfit)}
                {summary.billedRevenue > 0 && (
                  <span className="ml-2 text-xs font-normal text-slate-500">
                    ({((summary.netOperatingProfit / summary.billedRevenue) * 100).toFixed(1)}% margin)
                  </span>
                )}
              </span>
            </div>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-6 gap-y-1 px-1">
            <span>Cash Collected this period: <strong className="font-mono text-slate-800 dark:text-slate-200">{formatINR(summary.cashCollected)}</strong></span>
            <span>Pending Customer Balance: <strong className="font-mono text-amber-700 dark:text-amber-400">{formatINR(summary.outstandingAmount)}</strong></span>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Vehicle-Wise Profit Contribution</h3>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                    <th className="px-3 py-2">Vehicle</th>
                    <th className="px-3 py-2">Driver</th>
                    <th className="px-3 py-2 text-right">Revenue</th>
                    <th className="px-3 py-2 text-right">Expenses</th>
                    <th className="px-3 py-2 text-right">Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {vehicleRows.map((r) => (
                    <tr key={r.vehicleId}>
                      <td className="px-3 py-2 font-mono font-semibold">{r.vehicleReg}</td>
                      <td className="px-3 py-2">{r.assignedDriver}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(r.revenue)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatINR(r.totalExpenses)}</td>
                      <td className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${r.operatingProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{formatINR(r.operatingProfit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={secondaryBtnCls}>Close</button>
            <button onClick={() => { onClose(); onNavigate('reports'); }} className={primaryBtnCls}>
              Open Monthly Reports <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 6. FLEET / VEHICLES */}
      {modal.kind === 'vehicles' && (
        <div className="space-y-4">
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  <th className="px-3 py-2.5">Vehicle</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Assigned Driver</th>
                  <th className="px-3 py-2.5 text-right">Trips</th>
                  <th className="px-3 py-2.5 text-right">KM</th>
                  <th className="px-3 py-2.5 text-right">Revenue</th>
                  <th className="px-3 py-2.5 text-right">Expenses</th>
                  <th className="px-3 py-2.5 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {vehicleRows.map((r) => (
                  <tr
                    key={r.vehicleId}
                    onClick={() => { onClose(); onOpenEntity('vehicles', r.vehicleId); }}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer whitespace-nowrap"
                  >
                    <td className="px-3 py-2.5">
                      <span className="font-mono font-semibold text-[#0F2942] dark:text-amber-400">{r.vehicleReg}</span>
                      <span className="block text-[11px] text-slate-500">{r.model}</span>
                    </td>
                    <td className={`px-3 py-2.5 font-medium ${r.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : r.status === 'maintenance' ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500'}`}>
                      {formatVehicleStatus(r.status)}
                    </td>
                    <td className="px-3 py-2.5">{r.assignedDriver}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.totalTrips}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(r.totalKm)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(r.revenue)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatINR(r.totalExpenses)}</td>
                    <td className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${r.operatingProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{formatINR(r.operatingProfit)}</td>
                  </tr>
                ))}
                {vehicleRows.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No vehicles registered yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={secondaryBtnCls}>Close</button>
            <button onClick={() => { onClose(); onNavigate('vehicles'); }} className={primaryBtnCls}>
              Manage Fleet <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 7. DRIVERS — Working Days & Prorated Monthly Salary */}
      {modal.kind === 'drivers' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
            <span className="text-slate-600 dark:text-slate-300">
              Salary calculation formula: <strong className="font-mono">(Monthly Salary ÷ {daysInPeriod} days) × Working Days</strong>
            </span>
            <div className="inline-flex items-center p-0.5 bg-white dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700 shrink-0">
              <button
                onClick={() => setSalaryBasis('30')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${salaryBasis === '30' ? 'bg-[#0F2942] text-white dark:bg-amber-500 dark:text-slate-950' : 'text-slate-600 dark:text-slate-300'}`}
              >
                30-Day Standard
              </button>
              <button
                onClick={() => setSalaryBasis('actual')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${salaryBasis === 'actual' ? 'bg-[#0F2942] text-white dark:bg-amber-500 dark:text-slate-950' : 'text-slate-600 dark:text-slate-300'}`}
              >
                Actual Days ({actualDaysInRange})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  <th className="px-3 py-2.5">Driver Name</th>
                  <th className="px-3 py-2.5">Vehicle</th>
                  <th className="px-3 py-2.5 text-right">Days Worked</th>
                  <th className="px-3 py-2.5 text-right">Trips / KM</th>
                  <th className="px-3 py-2.5 text-right">Revenue</th>
                  <th className="px-3 py-2.5 text-right">Monthly Salary</th>
                  <th className="px-3 py-2.5 text-right">Payable Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {driverRows.map((d) => {
                  const drvObj = drivers.find((x) => x.id === d.driverId);
                  const earned = d.monthlySalary > 0 ? roundMoney((d.monthlySalary / daysInPeriod) * d.workingDays) : 0;
                  const perDay = d.monthlySalary > 0 ? roundMoney(d.monthlySalary / daysInPeriod) : 0;
                  return (
                    <tr
                      key={d.driverId}
                      onClick={() => { onClose(); onOpenEntity('drivers', d.driverId); }}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="font-semibold text-[#0F2942] dark:text-amber-400">{d.driverName}</span>
                        <span className="block text-[11px] text-slate-500">
                          {d.mobile} · {drvObj ? formatDriverStatus(drvObj.status) : 'Active'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono whitespace-nowrap">{d.assignedVehicle}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">{d.workingDays}</span>
                        <span className="block text-[10px] text-slate-400">{d.tripDays} trip + {d.manualPresentDays} manual</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {d.totalTrips} · {formatNumberIN(d.totalKm)} km
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">{formatINR(d.revenueGenerated)}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {d.monthlySalary > 0 ? (
                          <>
                            {formatINR(d.monthlySalary)}
                            <span className="block text-[10px] text-slate-400">{formatINR(perDay)}/day</span>
                          </>
                        ) : (
                          <span className="font-sans text-slate-400">Not set</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <span className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {d.monthlySalary > 0 ? formatINR(earned) : '—'}
                        </span>
                        {d.monthlySalary > 0 && d.workingDays > 0 && (
                          <span className="block text-[10px] font-mono text-slate-400">
                            {formatINR(perDay)} × {d.workingDays}d
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {driverRows.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No drivers registered yet.</td></tr>
                )}
              </tbody>
              {driverRows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 dark:bg-slate-900 font-semibold border-t border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    <td className="px-3 py-2.5" colSpan={2}>GRAND TOTAL</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{driverRows.reduce((s, d) => s + d.workingDays, 0)} days</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{driverRows.reduce((s, d) => s + d.totalTrips, 0)} trips</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(driverRows.reduce((s, d) => s + d.revenueGenerated, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(driverRows.reduce((s, d) => s + d.monthlySalary, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatINR(
                        driverRows.reduce(
                          (s, d) => s + (d.monthlySalary > 0 ? roundMoney((d.monthlySalary / daysInPeriod) * d.workingDays) : 0),
                          0,
                        ),
                      )}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            Click any driver row to view their full trip history or add/correct manual duty days.
          </p>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={secondaryBtnCls}>Close</button>
            <button onClick={() => { onClose(); onNavigate('drivers'); }} className={primaryBtnCls}>
              Open Drivers Module <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 8. TRIPS BREAKDOWN */}
      {modal.kind === 'trips' && (
        <div className="space-y-4">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            {([
              ['all', `All (${periodTrips.length})`],
              ['completed', `Completed (${summary.completedTrips})`],
              ['ongoing', `Ongoing (${summary.ongoingTrips})`],
              ['cancelled', `Cancelled (${summary.cancelledTrips})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTripTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  tripTab === key
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Trip ID</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Route</th>
                  <th className="px-3 py-2.5">Vehicle / Driver</th>
                  <th className="px-3 py-2.5 text-right">KM</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {periodTrips
                  .filter((t) => tripTab === 'all' || t.status === tripTab)
                  .map((t) => (
                    <tr key={t.id} className={`whitespace-nowrap ${t.status === 'cancelled' ? 'opacity-60' : ''}`}>
                      <td className="px-3 py-2 font-mono tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</td>
                      <td className="px-3 py-2 font-mono">{t.tripCode}</td>
                      <td className="px-3 py-2 font-medium">{t.customerName}</td>
                      <td className="px-3 py-2">{t.pickupLocation} → {t.destinationLocation}</td>
                      <td className="px-3 py-2">{t.vehicleReg} · {t.driverName}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatNumberIN(t.totalKm)}</td>
                      <td className={`px-3 py-2 text-right font-mono tabular-nums ${t.status === 'cancelled' ? 'line-through' : ''}`}>{formatINR(t.finalAmount)}</td>
                      <td className={`px-3 py-2 font-medium capitalize ${t.status === 'cancelled' ? 'text-red-600' : t.status === 'completed' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700'}`}>
                        {t.status}
                        {t.cancelReason ? <span className="block text-[10px] font-normal text-slate-400">{t.cancelReason}</span> : null}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className={secondaryBtnCls}>Close</button>
            <button onClick={() => { onClose(); onNavigate('trips'); }} className={primaryBtnCls}>
              Open Trips Module <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 9. SINGLE VEHICLE BREAKDOWN */}
      {modal.kind === 'vehicle_detail' && (() => {
        const vRow = vehicleRows.find((r) => r.vehicleId === modal.vehicleId);
        const vTrips = activeTrips.filter((t) => t.vehicleId === modal.vehicleId);
        const vExps = periodExpenses.filter((e) => e.scope === 'vehicle' && e.vehicleId === modal.vehicleId);
        let cng = 0, petrol = 0, diesel = 0, maint = 0, other = 0;
        for (const e of vExps) {
          const b = classifyExpenseBucket(e);
          if (b === 'cng') cng += e.totalAmount;
          else if (b === 'petrol') petrol += e.totalAmount;
          else if (b === 'diesel') diesel += e.totalAmount;
          else if (b === 'servicing' || b === 'repair') maint += e.totalAmount;
          else other += e.totalAmount;
        }
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <MiniSum label="Revenue" value={formatINR(vRow?.revenue || 0)} />
              <MiniSum label="Expenses" value={formatINR(vRow?.totalExpenses || 0)} tone="warning" />
              <MiniSum label="Operating Profit" value={formatINR(vRow?.operatingProfit || 0)} tone={(vRow?.operatingProfit || 0) >= 0 ? 'success' : 'danger'} />
              <MiniSum label="Trips / KM" value={`${vTrips.length} · ${formatNumberIN(vRow?.totalKm || 0)} km`} />
              <MiniSum label="CNG" value={formatINR(cng)} />
              <MiniSum label="Petrol" value={formatINR(petrol)} />
              <MiniSum label="Diesel" value={formatINR(diesel)} />
              <MiniSum label="Maint. + Other" value={formatINR(maint + other)} />
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Customer</th>
                    <th className="px-3 py-2">Driver</th>
                    <th className="px-3 py-2">Route</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {vTrips.map((t) => (
                    <tr key={t.id}>
                      <td className="px-3 py-2 font-mono tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</td>
                      <td className="px-3 py-2 font-medium">{t.customerName}</td>
                      <td className="px-3 py-2">{t.driverName}</td>
                      <td className="px-3 py-2">{t.pickupLocation} → {t.destinationLocation}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(t.finalAmount)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatINR(t.remainingBalance)}</td>
                    </tr>
                  ))}
                  {vTrips.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No trips for this vehicle in {periodLabel}.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <button onClick={onClose} className={secondaryBtnCls}>Close</button>
              <button onClick={() => { onClose(); onOpenEntity('vehicles', modal.vehicleId); }} className={primaryBtnCls}>
                Open Full Vehicle Profile <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })()}
    </Modal>
  );
}

function MiniSum({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  const color =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-red-700 dark:text-red-400'
          : 'text-slate-900 dark:text-slate-100';
  return (
    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`font-mono text-sm font-semibold tabular-nums mt-0.5 ${color}`}>{value}</p>
    </div>
  );
}

function CalcRow({ label, value, sign }: { label: string; value: string; sign: '+' | '−' }) {
  return (
    <div className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs sm:text-sm">
      <span className="text-slate-600 dark:text-slate-300">
        <span className="inline-block w-4 font-mono font-bold text-slate-400">{sign}</span>
        {label}
      </span>
      <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">{value}</span>
    </div>
  );
}
