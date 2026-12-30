import React, { useMemo, useState } from 'react';
import { Cloud, Download, FileSpreadsheet, FileText } from 'lucide-react';
import {
  BusinessSettings,
  DateRangeFilter,
  Driver,
  DutyRecord,
  Expense,
  Payment,
  Trip,
  Vehicle,
} from '@/src/types/erp';
import {
  buildBusinessSummary,
  buildDriverReportRows,
  buildVehicleReportRows,
} from '@/src/lib/accounting';
import {
  exportCompleteMonthlyPDF,
  exportCustomerStatementPDF,
  exportDriverWisePDF,
  exportExpenseStatementPDF,
  exportMonthlyExcel,
  exportPaymentStatementPDF,
  exportTripStatementPDF,
  exportVehicleWisePDF,
} from '@/src/lib/exports';
import {
  formatDateDDMMYYYY,
  formatINR,
  formatNumberIN,
  formatRangeLabel,
  getActiveRangeBounds,
  isDateInRange,
} from '@/src/lib/format';
import { ConfirmDialog, DateRangeBar, primaryBtnCls, secondaryBtnCls } from './ui/SharedUI';

type ReportTab = 'business' | 'vehicle' | 'driver' | 'customer';

export function ReportsView({
  settings,
  vehicles,
  drivers,
  trips,
  payments,
  expenses,
  dutyRecords,
  dateFilter,
  onDateFilterChange,
  notify,
  onSaveMonthlyDoc,
  onSyncSheets,
}: {
  settings: BusinessSettings;
  vehicles: Vehicle[];
  drivers: Driver[];
  trips: Trip[];
  payments: Payment[];
  expenses: Expense[];
  dutyRecords: DutyRecord[];
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  onSaveMonthlyDoc?: (params: { periodLabel: string; startDate: string; endDate: string }) => Promise<void>;
  onSyncSheets?: () => Promise<void>;
}) {
  const [tab, setTab] = useState<ReportTab>('business');
  const [exporting, setExporting] = useState<string | null>(null);
  const [confirmGoogle, setConfirmGoogle] = useState<null | 'doc' | 'sheet'>(null);

  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const periodLabel = formatRangeLabel(dateFilter);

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
  const periodTrips = useMemo(
    () => trips.filter((t) => isDateInRange(t.tripDate, startDate, endDate)),
    [trips, startDate, endDate],
  );
  const periodExpenses = useMemo(
    () => expenses.filter((e) => isDateInRange(e.expenseDate, startDate, endDate)),
    [expenses, startDate, endDate],
  );
  const periodPayments = useMemo(
    () => payments.filter((p) => isDateInRange(p.paymentDate, startDate, endDate)),
    [payments, startDate, endDate],
  );

  const runExport = async (key: string, fn: () => Promise<void> | void, label: string) => {
    setExporting(key);
    try {
      await fn();
      notify(`${label} downloaded.`);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Export failed.', 'error');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Monthly Reports / मासिक रिपोर्ट
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Consistent accounting statements for <span className="font-medium text-slate-700 dark:text-slate-200">{periodLabel}</span> · INR (₹)
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            disabled={Boolean(exporting)}
            onClick={() =>
              runExport(
                'complete-pdf',
                () => exportCompleteMonthlyPDF({ settings, periodLabel, startDate, endDate, vehicles, drivers, trips, payments, expenses, dutyRecords }),
                'Complete Monthly PDF',
              )
            }
            className={primaryBtnCls}
          >
            <FileText className="w-4 h-4" />
            {exporting === 'complete-pdf' ? 'Generating...' : 'Complete PDF'}
          </button>
          <button
            disabled={Boolean(exporting)}
            onClick={() =>
              runExport(
                'excel',
                () => exportMonthlyExcel({ periodLabel, startDate, endDate, vehicles, drivers, trips, payments, expenses, dutyRecords }),
                'Excel Workbook',
              )
            }
            className={secondaryBtnCls}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export Excel
          </button>
          {onSaveMonthlyDoc && (
            <button
              disabled={Boolean(exporting)}
              onClick={() => setConfirmGoogle('doc')}
              className={secondaryBtnCls}
            >
              <Cloud className="w-4 h-4 text-blue-600" />
              {exporting === 'gdoc' ? 'Saving Doc...' : 'Save to Google Doc'}
            </button>
          )}
          {onSyncSheets && (
            <button
              disabled={Boolean(exporting)}
              onClick={() => setConfirmGoogle('sheet')}
              className={secondaryBtnCls}
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              {exporting === 'gsheet' ? 'Syncing...' : 'Sync Google Sheet'}
            </button>
          )}
        </div>
      </div>

      {/* Period Filter & Report Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 overflow-x-auto max-w-full">
          {([
            ['business', 'D. Complete Business'],
            ['vehicle', 'A. Vehicle-Wise'],
            ['driver', 'B. Driver-Wise'],
            ['customer', 'C. Customer-Wise'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === key
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <DateRangeBar value={dateFilter} onChange={onDateFilterChange} />
      </div>

      {/* Quick Export Bar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-500 mr-1">Export statements:</span>
        <button onClick={() => runExport('veh-pdf', () => exportVehicleWisePDF({ settings, periodLabel, startDate, endDate, vehicles, trips, expenses, payments }), 'Vehicle PDF')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Vehicle PDF
        </button>
        <button onClick={() => runExport('drv-pdf', () => exportDriverWisePDF({ settings, periodLabel, startDate, endDate, drivers, trips, dutyRecords }), 'Driver PDF')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Driver PDF
        </button>
        <button onClick={() => runExport('cust-pdf', () => exportCustomerStatementPDF({ settings, periodLabel, trips: periodTrips }), 'Customer Statement PDF')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Customer PDF
        </button>
        <button onClick={() => runExport('exp-pdf', () => exportExpenseStatementPDF({ settings, periodLabel, expenses: periodExpenses }), 'Expense Statement PDF')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Expense PDF
        </button>
        <button onClick={() => runExport('pay-pdf', () => exportPaymentStatementPDF({ settings, periodLabel, payments: periodPayments }), 'Payment Statement PDF')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Payment PDF
        </button>
        <button onClick={() => runExport('trip-pdf', () => exportTripStatementPDF({ settings, periodLabel, trips: periodTrips }), 'Trip Statement PDF')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Trip PDF
        </button>
      </div>

      {/* Tab Content */}
      {tab === 'business' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Revenue &amp; Collection Summary</h3>
              <p className="text-[11px] text-slate-500">Billed revenue and cash collected are reported separately</p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <LedgerRow label="Total Trips (Non-Cancelled)" value={String(summary.completedTrips + summary.ongoingTrips)} />
              <LedgerRow label="Cancelled Trips (Excluded from Revenue)" value={String(summary.cancelledTrips)} muted />
              <LedgerRow label="Total Distance Travelled" value={`${formatNumberIN(summary.totalKm)} km`} />
              <LedgerRow label="Total Trip Revenue (Billed)" value={formatINR(summary.billedRevenue)} bold />
              <LedgerRow label="Total Amount Collected (Cash/UPI/Bank)" value={formatINR(summary.cashCollected)} tone="success" />
              <LedgerRow label="Total Outstanding Customer Payments" value={formatINR(summary.outstandingAmount)} tone="warning" />
            </div>
          </div>

          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Expenses &amp; Net Operating Profit</h3>
              <p className="text-[11px] text-slate-500">Net Profit = Recognized Revenue − Recognized Expenses</p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <LedgerRow label="Total CNG Expense" value={formatINR(summary.cngExpense)} />
              <LedgerRow label="Total Petrol Expense" value={formatINR(summary.petrolExpense)} />
              <LedgerRow label="Total Diesel Expense" value={formatINR(summary.dieselExpense)} />
              <LedgerRow label="Other Fuel Expense" value={formatINR(summary.otherFuelExpense)} />
              <LedgerRow label="Total Servicing Expense" value={formatINR(summary.servicingExpense)} />
              <LedgerRow label="Total Repairing Expense" value={formatINR(summary.repairExpense)} />
              <LedgerRow label="Other Vehicle Expenses" value={formatINR(summary.otherVehicleExpenses)} />
              <LedgerRow label="Total Vehicle Expenses" value={formatINR(summary.totalVehicleExpenses)} bold />
              <LedgerRow label="Other Business Expenses" value={formatINR(summary.otherBusinessExpenses)} />
              <LedgerRow label="Total Operating Expenses" value={formatINR(summary.totalOperatingExpenses)} bold tone="danger" />
              <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/70 flex items-center justify-between">
                <span className="font-display font-semibold text-slate-900 dark:text-slate-100">Net Operating Profit</span>
                <span className={`font-mono text-lg font-bold tabular-nums ${summary.netOperatingProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                  {formatINR(summary.netOperatingProfit)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'vehicle' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  <th className="px-3 py-2.5">Vehicle</th>
                  <th className="px-3 py-2.5">Driver</th>
                  <th className="px-3 py-2.5 text-right">Trips</th>
                  <th className="px-3 py-2.5 text-right">Days</th>
                  <th className="px-3 py-2.5 text-right">KM</th>
                  <th className="px-3 py-2.5 text-right">Revenue</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5 text-right">Pending</th>
                  <th className="px-3 py-2.5 text-right">CNG</th>
                  <th className="px-3 py-2.5 text-right">Petrol</th>
                  <th className="px-3 py-2.5 text-right">Diesel</th>
                  <th className="px-3 py-2.5 text-right">Service</th>
                  <th className="px-3 py-2.5 text-right">Repair</th>
                  <th className="px-3 py-2.5 text-right">Other</th>
                  <th className="px-3 py-2.5 text-right">Total Exp</th>
                  <th className="px-3 py-2.5 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {vehicleRows.map((r) => (
                  <tr key={r.vehicleId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 whitespace-nowrap">
                    <td className="px-3 py-2.5 font-mono font-semibold">{r.vehicleReg}</td>
                    <td className="px-3 py-2.5">{r.assignedDriver}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.totalTrips}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.workingDays}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(r.totalKm)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(r.revenue)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(r.received)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatINR(r.pending)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(r.cngExpense)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(r.petrolExpense)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(r.dieselExpense)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(r.servicingExpense)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(r.repairExpense)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(r.otherExpense)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium">{formatINR(r.totalExpenses)}</td>
                    <td className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${r.operatingProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {formatINR(r.operatingProfit)}
                    </td>
                  </tr>
                ))}
                {vehicleRows.length === 0 && (
                  <tr><td colSpan={16} className="px-4 py-8 text-center text-slate-400">No vehicles found.</td></tr>
                )}
              </tbody>
              {vehicleRows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 dark:bg-slate-900 font-semibold text-xs border-t border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    <td className="px-3 py-2.5" colSpan={2}>GRAND TOTAL</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{vehicleRows.reduce((s, r) => s + r.totalTrips, 0)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">—</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(vehicleRows.reduce((s, r) => s + r.totalKm, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.revenue, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.received, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.pending, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.cngExpense, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.petrolExpense, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.dieselExpense, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.servicingExpense, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.repairExpense, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.otherExpense, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.totalExpenses, 0))}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(vehicleRows.reduce((s, r) => s + r.operatingProfit, 0))}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {tab === 'driver' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Vehicle Driven</th>
                  <th className="px-4 py-3 text-right">Working Days</th>
                  <th className="px-4 py-3 text-right">Trip Days</th>
                  <th className="px-4 py-3 text-right">Manual Days</th>
                  <th className="px-4 py-3 text-right">Trips</th>
                  <th className="px-4 py-3 text-right">Total KM</th>
                  <th className="px-4 py-3 text-right">Revenue Generated</th>
                  <th className="px-4 py-3 text-right">Monthly Salary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {driverRows.map((d) => (
                  <tr key={d.driverId}>
                    <td className="px-4 py-2.5 font-medium">{d.driverName}<span className="block font-mono text-[11px] text-slate-400">{d.mobile}</span></td>
                    <td className="px-4 py-2.5 font-mono">{d.assignedVehicle}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">{d.workingDays}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">{d.tripDays}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">{d.manualPresentDays}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{d.totalTrips}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(d.totalKm)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(d.revenueGenerated)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(d.monthlySalary)}</td>
                  </tr>
                ))}
                {driverRows.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">No drivers found.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'customer' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  <th className="px-3 py-2.5">Trip Date</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Mobile</th>
                  <th className="px-3 py-2.5">Pickup</th>
                  <th className="px-3 py-2.5">Destination</th>
                  <th className="px-3 py-2.5">Vehicle</th>
                  <th className="px-3 py-2.5">Driver</th>
                  <th className="px-3 py-2.5 text-right">KM</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {periodTrips.filter((t) => t.status !== 'cancelled').map((t) => (
                  <tr key={t.id} className="whitespace-nowrap">
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</td>
                    <td className="px-3 py-2.5 font-medium">{t.customerName}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{t.customerMobile || '—'}</td>
                    <td className="px-3 py-2.5">{t.pickupLocation}</td>
                    <td className="px-3 py-2.5">{t.destinationLocation}</td>
                    <td className="px-3 py-2.5 font-mono">{t.vehicleReg}</td>
                    <td className="px-3 py-2.5">{t.driverName}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(t.totalKm)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(t.finalAmount)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(t.totalPaid)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">{formatINR(t.remainingBalance)}</td>
                  </tr>
                ))}
                {periodTrips.filter((t) => t.status !== 'cancelled').length === 0 && (
                  <tr><td colSpan={11} className="px-4 py-8 text-center text-slate-400">No active customer trips in this period.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(confirmGoogle)}
        title={confirmGoogle === 'doc' ? 'Save Report to Google Docs?' : 'Sync ERP Data to Google Sheets?'}
        message={
          confirmGoogle === 'doc'
            ? `Create a formatted Google Doc for "${periodLabel}" including Executive P&L, Vehicle-wise breakdown, Driver working days & salary, and Customer dues inside your Google Drive?`
            : 'Update all 9 tabs of your linked Master Google Sheet with the latest Tripurari Travels ERP records?'
        }
        confirmLabel="Confirm & Sync"
        onCancel={() => setConfirmGoogle(null)}
        onConfirm={async () => {
          const action = confirmGoogle;
          setConfirmGoogle(null);
          if (action === 'doc' && onSaveMonthlyDoc) {
            setExporting('gdoc');
            try {
              await onSaveMonthlyDoc({ periodLabel, startDate, endDate });
            } finally {
              setExporting(null);
            }
          } else if (action === 'sheet' && onSyncSheets) {
            setExporting('gsheet');
            try {
              await onSyncSheets();
            } finally {
              setExporting(null);
            }
          }
        }}
      />
    </div>
  );
}

function LedgerRow({
  label,
  value,
  bold,
  muted,
  tone,
}: {
  label: string;
  value: string;
  bold?: boolean;
  muted?: boolean;
  tone?: 'success' | 'warning' | 'danger';
}) {
  const color =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-red-700 dark:text-red-400'
          : muted
            ? 'text-slate-400'
            : 'text-slate-900 dark:text-slate-100';
  return (
    <div className="px-5 py-2.5 flex items-center justify-between gap-4">
      <span className={`${bold ? 'font-semibold text-slate-900 dark:text-slate-100' : muted ? 'text-slate-400' : 'text-slate-600 dark:text-slate-300'} text-xs sm:text-sm`}>
        {label}
      </span>
      <span className={`font-mono tabular-nums text-xs sm:text-sm ${bold ? 'font-semibold' : 'font-medium'} ${color}`}>
        {value}
      </span>
    </div>
  );
}
