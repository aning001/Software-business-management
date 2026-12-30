import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Database,
  Fuel,
  IndianRupee,
  Phone,
  Plus,
  Route,
} from 'lucide-react';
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
  buildVehicleReportRows,
  buildYearlyMonthlySeries,
} from '@/src/lib/accounting';
import {
  formatDateDDMMYYYY,
  formatINR,
  formatNumberIN,
  formatRangeLabel,
  getActiveRangeBounds,
  getExpiryStatus,
} from '@/src/lib/format';
import { DateRangeBar, primaryBtnCls, secondaryBtnCls } from './ui/SharedUI';
import { DashboardDetailModal, DashboardModalType } from './DashboardDetailModal';

const FUEL_COLORS = ['#0F2942', '#D97706', '#0D9488', '#64748B'];

export function DashboardView({
  vehicles,
  drivers,
  trips,
  payments,
  expenses,
  dutyRecords,
  dateFilter,
  onDateFilterChange,
  onNavigate,
  onOpenEntity,
  onLoadDemo,
  demoLoading,
  darkMode,
}: {
  vehicles: Vehicle[];
  drivers: Driver[];
  trips: Trip[];
  payments: Payment[];
  expenses: Expense[];
  dutyRecords: DutyRecord[];
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  onNavigate: (section: NavSection) => void;
  onOpenEntity: (section: NavSection, entityId: string) => void;
  onLoadDemo: () => void;
  demoLoading: boolean;
  darkMode: boolean;
}) {
  const [detailModal, setDetailModal] = useState<DashboardModalType>(null);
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

  const yearlySeries = useMemo(
    () => buildYearlyMonthlySeries(dateFilter.year, trips, expenses),
    [dateFilter.year, trips, expenses],
  );

  const fuelPieData = useMemo(
    () =>
      [
        { name: 'CNG', value: summary.cngExpense },
        { name: 'Petrol', value: summary.petrolExpense },
        { name: 'Diesel', value: summary.dieselExpense },
        { name: 'Other Fuel', value: summary.otherFuelExpense },
      ].filter((x) => x.value > 0),
    [summary],
  );

  const vehicleChartData = useMemo(
    () =>
      vehicleRows
        .filter((r) => r.revenue > 0 || r.totalExpenses > 0)
        .map((r) => ({
          name: r.vehicleReg,
          revenue: r.revenue,
          expenses: r.totalExpenses,
          profit: r.operatingProfit,
        })),
    [vehicleRows],
  );

  // Fleet & Driver Stats
  const activeVehicles = vehicles.filter((v) => v.status === 'active').length;
  const inactiveVehicles = vehicles.filter((v) => v.status === 'inactive').length;
  const maintenanceVehicles = vehicles.filter((v) => v.status === 'maintenance').length;
  const activeDrivers = drivers.filter((d) => d.status === 'active').length;
  const assignedDrivers = drivers.filter((d) => Boolean(d.assignedVehicleId)).length;

  // Document expiry reminders (expired first, clickable to open exact Vehicle/Driver profile)
  const expiryAlerts = useMemo(() => {
    const items: Array<{
      label: string;
      entity: string;
      date: string;
      state: 'expired' | 'expiring';
      targetSection: NavSection;
      targetId: string;
    }> = [];
    for (const v of vehicles) {
      for (const [label, date] of [
        ['Insurance', v.insuranceExpiry],
        ['Fitness', v.fitnessExpiry],
        ['Permit', v.permitExpiry],
      ] as const) {
        const s = getExpiryStatus(date);
        if (s === 'expired' || s === 'expiring') {
          items.push({
            label: `${label} Expiry`,
            entity: v.regNumber,
            date: date!,
            state: s,
            targetSection: 'vehicles',
            targetId: v.id,
          });
        }
      }
    }
    for (const d of drivers) {
      const s = getExpiryStatus(d.licenseExpiry);
      if (s === 'expired' || s === 'expiring') {
        items.push({
          label: 'Driving Licence',
          entity: d.fullName,
          date: d.licenseExpiry!,
          state: s,
          targetSection: 'drivers',
          targetId: d.id,
        });
      }
    }
    return items.sort((a, b) => {
      if (a.state !== b.state) return a.state === 'expired' ? -1 : 1;
      return a.date.localeCompare(b.date);
    });
  }, [vehicles, drivers]);

  // All-time pending customer dues for daily payment follow-up
  const pendingCustomerDues = useMemo(() => {
    const map = new Map<
      string,
      {
        customerId: string;
        customerName: string;
        customerMobile: string;
        pendingAmount: number;
        tripCount: number;
        oldestDate: string;
      }
    >();
    let totalAllTimePending = 0;

    for (const t of trips) {
      if (t.status === 'cancelled' || (t.remainingBalance || 0) <= 0.01) continue;
      totalAllTimePending += t.remainingBalance;
      const existing = map.get(t.customerId);
      if (existing) {
        existing.pendingAmount += t.remainingBalance;
        existing.tripCount += 1;
        if (t.tripDate < existing.oldestDate) existing.oldestDate = t.tripDate;
        if (!existing.customerMobile && t.customerMobile) {
          existing.customerMobile = t.customerMobile;
        }
      } else {
        map.set(t.customerId, {
          customerId: t.customerId,
          customerName: t.customerName,
          customerMobile: t.customerMobile || '',
          pendingAmount: t.remainingBalance,
          tripCount: 1,
          oldestDate: t.tripDate,
        });
      }
    }

    const rows = Array.from(map.values()).sort((a, b) => b.pendingAmount - a.pendingAmount);
    return { rows, totalAllTimePending };
  }, [trips]);

  const isDatabaseEmpty = vehicles.length === 0 && drivers.length === 0 && trips.length === 0;
  const axisColor = darkMode ? '#94A3B8' : '#64748B';
  const gridColor = darkMode ? '#1E293B' : '#E2E8F0';
  const tooltipStyle = {
    backgroundColor: darkMode ? '#0F172A' : '#FFFFFF',
    border: `1px solid ${darkMode ? '#334155' : '#E2E8F0'}`,
    borderRadius: '8px',
    fontSize: '12px',
    color: darkMode ? '#F8FAFC' : '#0F172A',
  };

  return (
    <div className="space-y-6">
      {/* Header & Filter Row */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Dashboard Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Showing live records for <span className="font-medium text-slate-700 dark:text-slate-200">{periodLabel}</span> · INR (₹)
          </p>
        </div>
        <DateRangeBar value={dateFilter} onChange={onDateFilterChange} />
      </div>

      {/* Empty Database Prompt (optional explicit Demo Seed) */}
      {isDatabaseEmpty && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Your Tripurari Travels database is ready
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Start by adding your first vehicle and driver, or load clearly marked DEMO DATA to explore charts and monthly reports.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            <button onClick={() => onNavigate('vehicles')} className={primaryBtnCls}>
              Add First Vehicle
            </button>
            <button onClick={onLoadDemo} disabled={demoLoading} className={secondaryBtnCls}>
              {demoLoading ? 'Loading...' : 'Load Demo Data'}
            </button>
          </div>
        </div>
      )}

      {/* Quick Daily Actions */}
      {!isDatabaseEmpty && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('trips')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F2942] hover:bg-[#173A5C] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-medium transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <Route className="w-3.5 h-3.5" />
            <span>New Trip</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 hover:border-[#0F2942]/40 dark:hover:border-amber-500/40 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
          >
            <IndianRupee className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Record Payment</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('expenses')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 hover:border-[#0F2942]/40 dark:hover:border-amber-500/40 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
          >
            <Fuel className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Add Fuel / Expense</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 hover:border-[#0F2942]/40 dark:hover:border-amber-500/40 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#0F2942] dark:text-amber-400" />
            <span>Monthly Reports</span>
          </button>
        </div>
      )}

      {/* Primary Financial KPI Strip — All Clickable */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
        <StatCard
          label="Trip Billing"
          subLabel="कुल बिलिंग"
          value={formatINR(summary.billedRevenue)}
          hint={`${summary.completedTrips + summary.ongoingTrips} active trip(s)`}
          onClick={() => setDetailModal({ kind: 'billing' })}
        />
        <StatCard
          label="Amount Received"
          subLabel="कुल प्राप्त राशि"
          value={formatINR(summary.cashCollected)}
          hint="Payments in selected period"
          tone="success"
          onClick={() => setDetailModal({ kind: 'received' })}
        />
        <StatCard
          label="Outstanding"
          subLabel="बकाया राशि"
          value={formatINR(summary.outstandingAmount)}
          hint="Pending from customers"
          tone={summary.outstandingAmount > 0 ? 'warning' : 'neutral'}
          onClick={() => setDetailModal({ kind: 'outstanding' })}
        />
        <StatCard
          label="Total Expenses"
          subLabel="कुल खर्च"
          value={formatINR(summary.totalOperatingExpenses)}
          hint={`Vehicle: ${formatINR(summary.totalVehicleExpenses)}`}
          tone="danger"
          onClick={() => setDetailModal({ kind: 'expenses' })}
        />
        <StatCard
          label="Operating Profit"
          subLabel="शुद्ध लाभ"
          value={formatINR(summary.netOperatingProfit)}
          hint={
            summary.billedRevenue > 0
              ? `${((summary.netOperatingProfit / summary.billedRevenue) * 100).toFixed(1)}% margin`
              : 'Revenue - Expenses'
          }
          tone={summary.netOperatingProfit >= 0 ? 'success' : 'danger'}
          onClick={() => setDetailModal({ kind: 'profit' })}
        />
      </div>

      {/* Operational Counts Strip (Vehicles / Drivers / Trips) — All Clickable */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setDetailModal({ kind: 'vehicles' })}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetailModal({ kind: 'vehicles' }); } }}
          className="group bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#0F2942]/40 dark:hover:border-amber-500/40 hover:shadow-sm rounded-xl p-5 transition-all cursor-pointer text-left"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Fleet / वाहन</h3>
            <span className="text-xs text-[#0F2942] dark:text-amber-400 group-hover:underline inline-flex items-center gap-0.5">
              View details <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <MiniMetric label="Total" value={vehicles.length} />
            <MiniMetric label="Active" value={activeVehicles} color="text-emerald-700 dark:text-emerald-400" />
            <MiniMetric label="Maint." value={maintenanceVehicles} color="text-amber-700 dark:text-amber-400" />
            <MiniMetric label="Inactive" value={inactiveVehicles} color="text-slate-500" />
          </div>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => setDetailModal({ kind: 'drivers' })}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetailModal({ kind: 'drivers' }); } }}
          className="group bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#0F2942]/40 dark:hover:border-amber-500/40 hover:shadow-sm rounded-xl p-5 transition-all cursor-pointer text-left"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Drivers / ड्राइवर</h3>
            <span className="text-xs text-[#0F2942] dark:text-amber-400 group-hover:underline inline-flex items-center gap-0.5">
              Days &amp; Salary <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <MiniMetric label="Total" value={drivers.length} />
            <MiniMetric label="Active" value={activeDrivers} color="text-emerald-700 dark:text-emerald-400" />
            <MiniMetric label="Assigned" value={assignedDrivers} color="text-[#0F2942] dark:text-amber-400" />
          </div>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => setDetailModal({ kind: 'trips' })}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetailModal({ kind: 'trips' }); } }}
          className="group bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#0F2942]/40 dark:hover:border-amber-500/40 hover:shadow-sm rounded-xl p-5 transition-all cursor-pointer text-left"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Trips / यात्राएं</h3>
            <span className="text-xs text-[#0F2942] dark:text-amber-400 group-hover:underline inline-flex items-center gap-0.5">
              View all <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <MiniMetric label="Total" value={summary.totalTrips} />
            <MiniMetric label="Done" value={summary.completedTrips} color="text-emerald-700 dark:text-emerald-400" />
            <MiniMetric label="Cancel" value={summary.cancelledTrips} color="text-red-600 dark:text-red-400" />
            <MiniMetric label="KM" value={formatNumberIN(summary.totalKm)} />
          </div>
        </div>
      </div>

      {/* Expiry Reminders (clickable) */}
      {expiryAlerts.length > 0 && (
        <div className="bg-white dark:bg-[#111827] border border-amber-200 dark:border-amber-900/50 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Document Expiry Alerts ({expiryAlerts.length})</span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Click any row to open profile
            </span>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1.5 text-xs">
            {expiryAlerts.slice(0, 9).map((a, idx) => (
              <button
                key={`${a.targetId}_${a.label}_${idx}`}
                type="button"
                onClick={() => onOpenEntity(a.targetSection, a.targetId)}
                className="flex items-center justify-between gap-2 py-1.5 px-2 -mx-2 rounded-lg hover:bg-amber-50/70 dark:hover:bg-amber-950/30 border-b border-slate-100 dark:border-slate-800 last:border-0 text-left transition-colors cursor-pointer"
              >
                <span className="text-slate-700 dark:text-slate-300 truncate">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{a.entity}</span> · {a.label}
                </span>
                <span className={`font-mono tabular-nums font-medium shrink-0 ${a.state === 'expired' ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {formatDateDDMMYYYY(a.date)} ({a.state === 'expired' ? 'Expired' : 'Soon'})
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Pending Customer Dues Follow-Up (All-Time Bakaya) */}
      {pendingCustomerDues.rows.length > 0 && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Pending Customer Dues / बकाया सूची
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All-time unpaid balance: <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">{formatINR(pendingCustomerDues.totalAllTimePending)}</span> across {pendingCustomerDues.rows.length} customer(s)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="text-xs font-medium text-[#0F2942] dark:text-amber-400 hover:underline cursor-pointer"
            >
              Collect Payment
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {pendingCustomerDues.rows.slice(0, 6).map((row) => (
              <div
                key={row.customerId}
                className="px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onOpenEntity('customers', row.customerId)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate hover:text-[#0F2942] dark:hover:text-amber-400">
                    {row.customerName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {row.tripCount} unpaid trip(s) · Oldest: {formatDateDDMMYYYY(row.oldestDate)}
                  </p>
                </button>
                <div className="flex items-center gap-3 shrink-0">
                  {row.customerMobile && (
                    <a
                      href={`tel:${row.customerMobile}`}
                      title={`Call ${row.customerName} (${row.customerMobile})`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors"
                    >
                      <Phone className="w-3 h-3" />
                      <span className="hidden sm:inline">Call</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenEntity('customers', row.customerId)}
                    className="font-mono tabular-nums text-sm font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {formatINR(row.pendingAmount)}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Charts Row 1: Revenue vs Expenses & Fuel Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monthly Revenue vs Expenses ({dateFilter.year})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Billed revenue compared with total operating expenses across the year
            </p>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={yearlySeries} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="month" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} />
                <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatINR(Number(val))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name="Revenue" fill="#0F2942" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Fuel Expense Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {periodLabel} · Total {formatINR(summary.totalFuelExpense)}
            </p>
          </div>
          {fuelPieData.length === 0 ? (
            <div className="h-[270px] flex items-center justify-center text-xs text-slate-400">
              No fuel expenses in this period
            </div>
          ) : (
            <div className="h-[270px] w-full flex flex-col">
              <div className="flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={fuelPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {fuelPieData.map((_, i) => (
                        <Cell key={i} fill={FUEL_COLORS[i % FUEL_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatINR(Number(val))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                {fuelPieData.map((item, i) => (
                  <div key={item.name} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: FUEL_COLORS[i % FUEL_COLORS.length] }} />
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {formatINR(item.value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Charts Row 2: Vehicle-wise Revenue & Expenses + Monthly Trip Count */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Vehicle-Wise Revenue vs Expenses
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{periodLabel}</p>
          </div>
          {vehicleChartData.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-xs text-slate-400">
              No vehicle activity in this period
            </div>
          ) : (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={vehicleChartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatINR(Number(val))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="revenue" name="Revenue" fill="#0D9488" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenses" name="Expenses" fill="#DC2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monthly Trip Count ({dateFilter.year})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Non-cancelled trips recorded per month
            </p>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={yearlySeries} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="month" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  type="monotone"
                  dataKey="trips"
                  name="Trips"
                  stroke="#0F2942"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#D97706', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Vehicle-Wise Snapshot Table */}
      {vehicleRows.length > 0 && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Vehicle Performance Summary
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{periodLabel}</p>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-[#0F2942] dark:text-amber-400 hover:underline cursor-pointer"
            >
              Open Monthly Reports
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="px-4 py-2.5">Vehicle</th>
                  <th className="px-4 py-2.5">Driver</th>
                  <th className="px-4 py-2.5 text-right">Trips</th>
                  <th className="px-4 py-2.5 text-right">KM</th>
                  <th className="px-4 py-2.5 text-right">Revenue</th>
                  <th className="px-4 py-2.5 text-right">Expenses</th>
                  <th className="px-4 py-2.5 text-right">Profit</th>
                  <th className="px-4 py-2.5 text-right">Profit / KM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {vehicleRows.map((r) => (
                  <tr
                    key={r.vehicleId}
                    onClick={() => setDetailModal({ kind: 'vehicle_detail', vehicleId: r.vehicleId })}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#0F2942] dark:text-amber-400">
                      {r.vehicleReg}
                      <span className="block font-sans font-normal text-slate-500 dark:text-slate-400">{r.model}</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 text-xs">{r.assignedDriver}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">{r.totalTrips}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">{formatNumberIN(r.totalKm)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100">{formatINR(r.revenue)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-amber-700 dark:text-amber-400">{formatINR(r.totalExpenses)}</td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular-nums text-xs font-semibold ${r.operatingProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {formatINR(r.operatingProfit)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                      {r.totalKm > 0 ? `${formatINR(r.operatingProfit / r.totalKm, true)}/km` : '—'}
                      {r.totalKm > 0 && (
                        <span className="block text-[10px] text-slate-400">
                          Cost {formatINR(r.totalExpenses / r.totalKm, true)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Drill-down Calculation Modal */}
      <DashboardDetailModal
        modal={detailModal}
        onClose={() => setDetailModal(null)}
        vehicles={vehicles}
        drivers={drivers}
        trips={trips}
        payments={payments}
        expenses={expenses}
        dutyRecords={dutyRecords}
        dateFilter={dateFilter}
        onNavigate={onNavigate}
        onOpenEntity={onOpenEntity}
      />
    </div>
  );
}

function StatCard({
  label,
  subLabel,
  value,
  hint,
  tone = 'neutral',
  onClick,
}: {
  label: string;
  subLabel: string;
  value: string;
  hint: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  onClick: () => void;
}) {
  const toneCls =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-red-700 dark:text-red-400'
          : 'text-slate-900 dark:text-slate-100';

  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full text-left bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#0F2942]/45 dark:hover:border-amber-500/45 hover:shadow-sm rounded-xl p-4 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F2942]/30 dark:focus-visible:ring-amber-500/40"
    >
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</span>
        <span className="text-[11px] text-slate-400 dark:text-slate-500">{subLabel}</span>
      </div>
      <p className={`font-mono text-xl font-semibold tabular-nums tracking-tight ${toneCls}`}>
        {value}
      </p>
      <div className="flex items-center justify-between gap-2 mt-2">
        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{hint}</p>
        <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-[#0F2942] dark:group-hover:text-amber-400 shrink-0 transition-colors" />
      </div>
    </button>
  );
}

function MiniMetric({ label, value, color }: { label: string; value: number | string; color?: string }) {
  return (
    <div>
      <p className={`font-mono text-lg font-semibold tabular-nums ${color || 'text-slate-900 dark:text-slate-100'}`}>
        {value}
      </p>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
    </div>
  );
}
