import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Car,
  Edit3,
  Plus,
  Search,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  AssignmentHistory,
  DateRangeFilter,
  Driver,
  Expense,
  FUEL_TYPES,
  FuelType,
  Payment,
  Trip,
  VEHICLE_CATEGORIES,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '@/src/types/erp';
import { buildVehicleReportRows, classifyExpenseBucket } from '@/src/lib/accounting';
import {
  assignDriverToVehicle,
  deleteVehicle,
  saveVehicle,
} from '@/src/lib/dataService';
import {
  formatDateDDMMYYYY,
  formatINR,
  formatNumberIN,
  formatRangeLabel,
  formatVehicleStatus,
  getActiveRangeBounds,
  getExpiryStatus,
  isDateInRange,
  todayISO,
} from '@/src/lib/format';
import {
  ConfirmDialog,
  DateRangeBar,
  DemoLabel,
  EmptyState,
  Modal,
  Pagination,
  inputCls,
  labelCls,
  primaryBtnCls,
  secondaryBtnCls,
} from './ui/SharedUI';

export function VehiclesView({
  vehicles,
  drivers,
  assignments,
  trips,
  expenses,
  payments,
  dateFilter,
  onDateFilterChange,
  onRefresh,
  notify,
  initialSelectedId,
  onClearInitialSelection,
}: {
  vehicles: Vehicle[];
  drivers: Driver[];
  assignments: AssignmentHistory[];
  trips: Trip[];
  expenses: Expense[];
  payments: Payment[];
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | VehicleStatus>('all');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId || null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [assignTarget, setAssignTarget] = useState<Vehicle | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | null>(null);

  React.useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, onClearInitialSelection]);

  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const reportRows = useMemo(
    () => buildVehicleReportRows(vehicles, trips, expenses, payments, startDate, endDate),
    [vehicles, trips, expenses, payments, startDate, endDate],
  );
  const rowMap = useMemo(() => new Map(reportRows.map((r) => [r.vehicleId, r])), [reportRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (!q) return true;
      return (
        v.regNumber.toLowerCase().includes(q) ||
        v.model.toLowerCase().includes(q) ||
        v.vehicleCode.toLowerCase().includes(q) ||
        (v.currentDriverName || '').toLowerCase().includes(q)
      );
    });
  }, [vehicles, search, statusFilter]);

  const pageSize = 10;
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);
  const selectedVehicle = selectedId ? vehicles.find((v) => v.id === selectedId) || null : null;

  if (selectedVehicle) {
    return (
      <VehicleProfileView
        vehicle={selectedVehicle}
        assignments={assignments.filter((a) => a.vehicleId === selectedVehicle.id)}
        trips={trips.filter((t) => t.vehicleId === selectedVehicle.id && isDateInRange(t.tripDate, startDate, endDate))}
        expenses={expenses.filter((e) => e.scope === 'vehicle' && e.vehicleId === selectedVehicle.id && isDateInRange(e.expenseDate, startDate, endDate))}
        dateFilter={dateFilter}
        onDateFilterChange={onDateFilterChange}
        onBack={() => setSelectedId(null)}
        onEdit={() => {
          setEditing(selectedVehicle);
          setFormOpen(true);
        }}
        onAssignDriver={() => setAssignTarget(selectedVehicle)}
      >
        <VehicleFormModal
          open={formOpen}
          vehicle={editing}
          existingCount={vehicles.length}
          onClose={() => { setFormOpen(false); setEditing(null); }}
          onSaved={async () => {
            setFormOpen(false);
            setEditing(null);
            await onRefresh();
            notify('Vehicle saved successfully.');
          }}
        />
        <AssignDriverModal
          vehicle={assignTarget}
          drivers={drivers}
          allAssignments={assignments}
          onClose={() => setAssignTarget(null)}
          onSaved={async () => {
            setAssignTarget(null);
            await onRefresh();
            notify('Driver assignment updated.');
          }}
        />
      </VehicleProfileView>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Vehicles / वाहन
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {vehicles.length} fleet vehicle(s) · {vehicles.filter((v) => v.status === 'active').length} active
          </p>
        </div>
        <button
          onClick={() => { setEditing(null); setFormOpen(true); }}
          className={primaryBtnCls}
        >
          <Plus className="w-4 h-4" />
          Add Vehicle
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search reg no, model, or driver..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            {(['all', 'active', 'maintenance', 'inactive'] as const).map((st) => (
              <button
                key={st}
                onClick={() => { setStatusFilter(st); setPage(1); }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {st === 'all' ? 'All' : formatVehicleStatus(st)}
              </button>
            ))}
          </div>
        </div>
        <DateRangeBar value={dateFilter} onChange={onDateFilterChange} />
      </div>

      {vehicles.length === 0 ? (
        <EmptyState
          icon={Car}
          title="No vehicles added yet"
          description="Add your commercial vehicles with registration, insurance, fitness, and permit expiry dates to start tracking trips and expenses."
          actionLabel="Add First Vehicle"
          onAction={() => { setEditing(null); setFormOpen(true); }}
        />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-3">Vehicle</th>
                  <th className="px-4 py-3">Fuel / Type</th>
                  <th className="px-4 py-3">Assigned Driver</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Trips</th>
                  <th className="px-4 py-3 text-right">Revenue</th>
                  <th className="px-4 py-3 text-right">Expenses</th>
                  <th className="px-4 py-3 text-right">Profit</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageItems.map((v) => {
                  const row = rowMap.get(v.id);
                  const insState = getExpiryStatus(v.insuranceExpiry);
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <button
                          onClick={() => setSelectedId(v.id)}
                          className="text-left group cursor-pointer"
                        >
                          <span className="font-mono text-xs font-semibold text-[#0F2942] dark:text-amber-400 group-hover:underline">
                            {v.regNumber}
                          </span>
                          {v.isDemo && <DemoLabel />}
                          <span className="block text-xs text-slate-600 dark:text-slate-300">{v.model}</span>
                          <span className="block text-[11px] text-slate-400 font-mono">
                            {v.vehicleCode}
                            {insState !== 'none' && insState !== 'ok' && (
                              <span className={`ml-1.5 font-sans font-medium ${insState === 'expired' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
                                · Ins {insState === 'expired' ? 'expired' : 'due soon'}
                              </span>
                            )}
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {v.category} · {v.fuelType}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-200">
                        {v.currentDriverName || <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className={`px-4 py-3 text-xs font-medium ${
                        v.status === 'active'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : v.status === 'maintenance'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500'
                      }`}>
                        {formatVehicleStatus(v.status)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{row?.totalTrips ?? 0}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatINR(row?.revenue ?? 0)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-amber-700 dark:text-amber-400">{formatINR(row?.totalExpenses ?? 0)}</td>
                      <td className={`px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold ${(row?.operatingProfit ?? 0) >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {formatINR(row?.operatingProfit ?? 0)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            title="Assign / Change Driver"
                            onClick={() => setAssignTarget(v)}
                            className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                          >
                            <UserCheck className="w-4 h-4" />
                          </button>
                          <button
                            title="Edit Vehicle"
                            onClick={() => { setEditing(v); setFormOpen(true); }}
                            className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            title="Delete Vehicle"
                            onClick={() => setDeleteTarget(v)}
                            className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {pageItems.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-400">
                      No matching vehicles found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}

      <VehicleFormModal
        open={formOpen}
        vehicle={editing}
        existingCount={vehicles.length}
        onClose={() => { setFormOpen(false); setEditing(null); }}
        onSaved={async () => {
          setFormOpen(false);
          setEditing(null);
          await onRefresh();
          notify('Vehicle saved successfully.');
        }}
      />

      <AssignDriverModal
        vehicle={assignTarget}
        drivers={drivers}
        allAssignments={assignments}
        onClose={() => setAssignTarget(null)}
        onSaved={async () => {
          setAssignTarget(null);
          await onRefresh();
          notify('Driver assignment updated.');
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Vehicle"
        message={`Delete ${deleteTarget?.regNumber} (${deleteTarget?.model})? Historical trip records will keep their vehicle snapshot.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteVehicle(deleteTarget.id, deleteTarget.regNumber);
          setDeleteTarget(null);
          await onRefresh();
          notify('Vehicle deleted.');
        }}
      />
    </div>
  );
}

function VehicleProfileView({
  vehicle,
  assignments,
  trips,
  expenses,
  dateFilter,
  onDateFilterChange,
  onBack,
  onEdit,
  onAssignDriver,
  children,
}: {
  vehicle: Vehicle;
  assignments: AssignmentHistory[];
  trips: Trip[];
  expenses: Expense[];
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  onBack: () => void;
  onEdit: () => void;
  onAssignDriver: () => void;
  children: React.ReactNode;
}) {
  const activeTrips = trips.filter((t) => t.status !== 'cancelled');
  const totalKm = activeTrips.reduce((s, t) => s + t.totalKm, 0);
  const revenue = activeTrips.reduce((s, t) => s + t.finalAmount, 0);
  const received = activeTrips.reduce((s, t) => s + t.totalPaid, 0);
  const outstanding = activeTrips.reduce((s, t) => s + t.remainingBalance, 0);

  let cng = 0, petrol = 0, diesel = 0, maint = 0, other = 0;
  for (const e of expenses) {
    const b = classifyExpenseBucket(e);
    if (b === 'cng') cng += e.totalAmount;
    else if (b === 'petrol') petrol += e.totalAmount;
    else if (b === 'diesel') diesel += e.totalAmount;
    else if (b === 'servicing' || b === 'repair') maint += e.totalAmount;
    else other += e.totalAmount;
  }
  const totalExp = expenses.reduce((s, e) => s + e.totalAmount, 0);
  const profit = revenue - totalExp;

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {vehicle.regNumber}
              {vehicle.isDemo && <DemoLabel />}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {vehicle.vehicleCode} · {vehicle.model} · {vehicle.category} · {vehicle.fuelType} · {formatVehicleStatus(vehicle.status)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={onAssignDriver} className={secondaryBtnCls}>
            <UserCheck className="w-4 h-4" />
            Change Driver
          </button>
          <button onClick={onEdit} className={primaryBtnCls}>
            <Edit3 className="w-4 h-4" />
            Edit Vehicle
          </button>
        </div>
      </div>

      <DateRangeBar value={dateFilter} onChange={onDateFilterChange} />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          ['Trips', String(activeTrips.length)],
          ['Total KM', `${formatNumberIN(totalKm)} km`],
          ['Revenue', formatINR(revenue)],
          ['Received', formatINR(received)],
          ['Outstanding', formatINR(outstanding)],
          ['CNG Exp', formatINR(cng)],
          ['Petrol Exp', formatINR(petrol)],
          ['Diesel Exp', formatINR(diesel)],
          ['Maintenance', formatINR(maint)],
          ['Period Profit', formatINR(profit)],
        ].map(([k, v]) => (
          <div key={k} className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{k}</p>
            <p className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">{v}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5 text-xs">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">Vehicle Information</h3>
          <InfoRow label="Current Driver" value={vehicle.currentDriverName || 'Unassigned'} />
          <InfoRow label="Registration Date" value={formatDateDDMMYYYY(vehicle.regDate)} />
          <InfoRow label="Insurance Expiry" value={formatDateDDMMYYYY(vehicle.insuranceExpiry)} state={getExpiryStatus(vehicle.insuranceExpiry)} />
          <InfoRow label="Fitness Expiry" value={formatDateDDMMYYYY(vehicle.fitnessExpiry)} state={getExpiryStatus(vehicle.fitnessExpiry)} />
          <InfoRow label="Permit Expiry" value={formatDateDDMMYYYY(vehicle.permitExpiry)} state={getExpiryStatus(vehicle.permitExpiry)} />
          <InfoRow label="Other Expenses" value={formatINR(other)} />
          {vehicle.notes && <p className="pt-2 border-t border-slate-100 dark:border-slate-800 text-slate-500">{vehicle.notes}</p>}
        </div>

        <div className="lg:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">Assigned Driver History</h3>
          {assignments.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No assignment changes logged yet. Current driver: {vehicle.currentDriverName || 'Unassigned'}.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {assignments.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">{a.driverName}</p>
                    {a.notes && <p className="text-slate-500 mt-0.5">{a.notes}</p>}
                  </div>
                  <span className="font-mono tabular-nums text-slate-500">
                    {formatDateDDMMYYYY(a.assignedFrom)} → {a.assignedTo ? formatDateDDMMYYYY(a.assignedTo) : 'Present'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Period Trips */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
          <h3 className="text-sm font-semibold">Trips ({formatRangeLabel(dateFilter)})</h3>
          <span className="text-xs text-slate-400">{trips.length} trip(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Trip ID</th>
                <th className="px-4 py-2.5">Driver</th>
                <th className="px-4 py-2.5">Route</th>
                <th className="px-4 py-2.5 text-right">KM</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {trips.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-2.5 font-mono tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</td>
                  <td className="px-4 py-2.5 font-mono">{t.tripCode}</td>
                  <td className="px-4 py-2.5">{t.driverName}</td>
                  <td className="px-4 py-2.5">{t.pickupLocation} → {t.destinationLocation}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(t.totalKm)}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(t.finalAmount)}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(t.remainingBalance)}</td>
                </tr>
              ))}
              {trips.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No trips for this vehicle in selected period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Period Expenses */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
          <h3 className="text-sm font-semibold">Expenses ({formatRangeLabel(dateFilter)})</h3>
          <span className="font-mono text-xs font-semibold tabular-nums">{formatINR(totalExp)}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Vendor / Description</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2.5 font-mono tabular-nums">{formatDateDDMMYYYY(e.expenseDate)}</td>
                  <td className="px-4 py-2.5">{e.subCategory}</td>
                  <td className="px-4 py-2.5 text-slate-500">{[e.vendorName, e.description].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">{formatINR(e.totalAmount)}</td>
                </tr>
              ))}
              {expenses.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">No expenses for this vehicle in selected period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {children}
    </div>
  );
}

function InfoRow({ label, value, state }: { label: string; value: string; state?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className={`font-mono tabular-nums font-medium ${
        state === 'expired'
          ? 'text-red-600 dark:text-red-400'
          : state === 'expiring'
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-slate-900 dark:text-slate-100'
      }`}>
        {value}
      </span>
    </div>
  );
}

function VehicleFormModal({
  open,
  vehicle,
  existingCount,
  onClose,
  onSaved,
}: {
  open: boolean;
  vehicle: Vehicle | null;
  existingCount: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [regNumber, setRegNumber] = useState(vehicle?.regNumber || '');
  const [model, setModel] = useState(vehicle?.model || '');
  const [category, setCategory] = useState<VehicleCategory>(vehicle?.category || 'SUV');
  const [fuelType, setFuelType] = useState<FuelType>(vehicle?.fuelType || 'CNG + Petrol');
  const [regDate, setRegDate] = useState(vehicle?.regDate || '');
  const [insuranceExpiry, setInsuranceExpiry] = useState(vehicle?.insuranceExpiry || '');
  const [fitnessExpiry, setFitnessExpiry] = useState(vehicle?.fitnessExpiry || '');
  const [permitExpiry, setPermitExpiry] = useState(vehicle?.permitExpiry || '');
  const [status, setStatus] = useState<VehicleStatus>(vehicle?.status || 'active');
  const [notes, setNotes] = useState(vehicle?.notes || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (open) {
      setRegNumber(vehicle?.regNumber || '');
      setModel(vehicle?.model || '');
      setCategory(vehicle?.category || 'SUV');
      setFuelType(vehicle?.fuelType || 'CNG + Petrol');
      setRegDate(vehicle?.regDate || '');
      setInsuranceExpiry(vehicle?.insuranceExpiry || '');
      setFitnessExpiry(vehicle?.fitnessExpiry || '');
      setPermitExpiry(vehicle?.permitExpiry || '');
      setStatus(vehicle?.status || 'active');
      setNotes(vehicle?.notes || '');
      setErr('');
    }
  }, [open, vehicle]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regNumber.trim() || !model.trim()) {
      setErr('Registration number and model are required.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      await saveVehicle(
        {
          id: vehicle?.id,
          vehicleCode: vehicle?.vehicleCode,
          regNumber: regNumber.trim().toUpperCase(),
          model: model.trim(),
          category,
          fuelType,
          regDate,
          insuranceExpiry,
          fitnessExpiry,
          permitExpiry,
          currentDriverId: vehicle?.currentDriverId || '',
          currentDriverName: vehicle?.currentDriverName || '',
          status,
          notes,
          isDemo: vehicle?.isDemo || false,
        },
        existingCount,
      );
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save vehicle.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={vehicle ? `Edit Vehicle (${vehicle.regNumber})` : 'Add New Vehicle'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">{err}</p>}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Registration Number *</label>
            <input className={`${inputCls} font-mono uppercase`} value={regNumber} onChange={(e) => setRegNumber(e.target.value)} placeholder="e.g. UP16KT4521" required />
          </div>
          <div>
            <label className={labelCls}>Vehicle Model *</label>
            <input className={inputCls} value={model} onChange={(e) => setModel(e.target.value)} placeholder="e.g. Maruti Ertiga VXi" required />
          </div>
          <div>
            <label className={labelCls}>Category</label>
            <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value as VehicleCategory)}>
              {VEHICLE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Fuel Type</label>
            <select className={inputCls} value={fuelType} onChange={(e) => setFuelType(e.target.value as FuelType)}>
              {FUEL_TYPES.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Status</label>
            <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as VehicleStatus)}>
              <option value="active">Active</option>
              <option value="maintenance">Under Maintenance</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Registration Date</label>
            <input type="date" className={inputCls} value={regDate} onChange={(e) => setRegDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Insurance Expiry</label>
            <input type="date" className={inputCls} value={insuranceExpiry} onChange={(e) => setInsuranceExpiry(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Fitness Expiry</label>
            <input type="date" className={inputCls} value={fitnessExpiry} onChange={(e) => setFitnessExpiry(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Permit Expiry</label>
            <input type="date" className={inputCls} value={permitExpiry} onChange={(e) => setPermitExpiry(e.target.value)} />
          </div>
        </div>
        <div>
          <label className={labelCls}>Notes</label>
          <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional details, chassis note, etc." />
        </div>
        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtnCls}>{saving ? 'Saving...' : 'Save Vehicle'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AssignDriverModal({
  vehicle,
  drivers,
  allAssignments,
  onClose,
  onSaved,
}: {
  vehicle: Vehicle | null;
  drivers: Driver[];
  allAssignments: AssignmentHistory[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [driverId, setDriverId] = useState(vehicle?.currentDriverId || '');
  const [effectiveDate, setEffectiveDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (vehicle) {
      setDriverId(vehicle.currentDriverId || '');
      setEffectiveDate(todayISO());
      setNotes('');
    }
  }, [vehicle]);

  if (!vehicle) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const selected = drivers.find((d) => d.id === driverId) || null;
      await assignDriverToVehicle({
        vehicle,
        newDriver: selected,
        allDrivers: drivers,
        allAssignments,
        effectiveDate,
        notes,
      });
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(vehicle)} onClose={onClose} title={`Assign Driver — ${vehicle.regNumber}`} subtitle="Previous assignment history is permanently preserved." maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className={labelCls}>Driver</label>
          <select className={inputCls} value={driverId} onChange={(e) => setDriverId(e.target.value)}>
            <option value="">— Unassigned —</option>
            {drivers.filter((d) => d.status !== 'inactive' || d.id === vehicle.currentDriverId).map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName} ({d.mobile}){d.assignedVehicleReg && d.assignedVehicleId !== vehicle.id ? ` · currently ${d.assignedVehicleReg}` : ''}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Effective Date</label>
          <input type="date" className={inputCls} value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} required />
        </div>
        <div>
          <label className={labelCls}>Notes</label>
          <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional shift or handover remark" />
        </div>
        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtnCls}>{saving ? 'Updating...' : 'Update Assignment'}</button>
        </div>
      </form>
    </Modal>
  );
}
