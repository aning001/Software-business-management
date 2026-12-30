import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarCheck,
  Edit3,
  Plus,
  Search,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import {
  DateRangeFilter,
  Driver,
  DriverStatus,
  DutyRecord,
  DutyStatus,
  Trip,
  Vehicle,
} from '@/src/types/erp';
import { buildDriverReportRows, calculateDriverWorkingDays } from '@/src/lib/accounting';
import {
  deleteDriver,
  deleteDutyRecord,
  saveDriver,
  saveDutyRecord,
} from '@/src/lib/dataService';
import {
  formatDateDDMMYYYY,
  formatDriverStatus,
  formatINR,
  formatNumberIN,
  formatRangeLabel,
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

export function DriversView({
  drivers,
  vehicles,
  trips,
  dutyRecords,
  dateFilter,
  onDateFilterChange,
  onRefresh,
  notify,
  initialSelectedId,
  onClearInitialSelection,
}: {
  drivers: Driver[];
  vehicles: Vehicle[];
  trips: Trip[];
  dutyRecords: DutyRecord[];
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId || null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Driver | null>(null);
  const [dutyTarget, setDutyTarget] = useState<Driver | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Driver | null>(null);

  React.useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, onClearInitialSelection]);

  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const reportRows = useMemo(
    () => buildDriverReportRows(drivers, trips, dutyRecords, startDate, endDate),
    [drivers, trips, dutyRecords, startDate, endDate],
  );
  const rowMap = useMemo(() => new Map(reportRows.map((r) => [r.driverId, r])), [reportRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drivers.filter((d) => {
      if (!q) return true;
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.mobile.toLowerCase().includes(q) ||
        d.driverCode.toLowerCase().includes(q) ||
        (d.assignedVehicleReg || '').toLowerCase().includes(q)
      );
    });
  }, [drivers, search]);

  const pageSize = 10;
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);
  const selectedDriver = selectedId ? drivers.find((d) => d.id === selectedId) || null : null;

  if (selectedDriver) {
    const work = calculateDriverWorkingDays(selectedDriver.id, trips, dutyRecords, startDate, endDate);
    const dTrips = trips.filter((t) => t.driverId === selectedDriver.id && isDateInRange(t.tripDate, startDate, endDate));
    const dDuty = dutyRecords.filter((r) => r.driverId === selectedDriver.id && isDateInRange(r.dutyDate, startDate, endDate));
    const activeTrips = dTrips.filter((t) => t.status !== 'cancelled');
    const km = activeTrips.reduce((s, t) => s + t.totalKm, 0);
    const rev = activeTrips.reduce((s, t) => s + t.finalAmount, 0);

    return (
      <div className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button onClick={() => setSelectedId(null)} className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {selectedDriver.fullName}
                {selectedDriver.isDemo && <DemoLabel />}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedDriver.driverCode} · {selectedDriver.mobile} · {formatDriverStatus(selectedDriver.status)} · Vehicle: {selectedDriver.assignedVehicleReg || 'Unassigned'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => setDutyTarget(selectedDriver)} className={secondaryBtnCls}>
              <CalendarCheck className="w-4 h-4" />
              Add Duty Record
            </button>
            <button onClick={() => { setEditing(selectedDriver); setFormOpen(true); }} className={primaryBtnCls}>
              <Edit3 className="w-4 h-4" />
              Edit Driver
            </button>
          </div>
        </div>

        <DateRangeBar value={dateFilter} onChange={onDateFilterChange} />

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <MetricBox label="Working Days" value={`${work.workingDays}`} hint={`${work.tripDays} trip day(s) · ${work.manualPresentDays} manual`} />
          <MetricBox label="Total Trips" value={`${activeTrips.length}`} hint="Excludes cancelled" />
          <MetricBox label="KM Driven" value={`${formatNumberIN(km)} km`} hint={formatRangeLabel(dateFilter)} />
          <MetricBox label="Revenue Generated" value={formatINR(rev)} hint="From assigned trips" />
          <MetricBox label="Monthly Salary" value={selectedDriver.monthlySalary ? formatINR(selectedDriver.monthlySalary) : 'Not set'} hint="Optional fixed pay" />
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2 text-xs">
            <h3 className="text-sm font-semibold mb-2">Driver Profile</h3>
            <ProfileRow label="Licence No." value={selectedDriver.licenseNumber || '—'} />
            <ProfileRow label="Licence Expiry" value={formatDateDDMMYYYY(selectedDriver.licenseExpiry)} warn={getExpiryStatus(selectedDriver.licenseExpiry)} />
            <ProfileRow label="Joining Date" value={formatDateDDMMYYYY(selectedDriver.joiningDate)} />
            <ProfileRow label="Address" value={selectedDriver.address || '—'} />
            {selectedDriver.notes && <p className="pt-2 border-t border-slate-100 dark:border-slate-800 text-slate-500">{selectedDriver.notes}</p>}
          </div>

          <div className="lg:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold">Manual Duty Records / ड्यूटी रिकॉर्ड</h3>
              <button onClick={() => setDutyTarget(selectedDriver)} className="text-xs font-medium text-[#0F2942] dark:text-amber-400 hover:underline cursor-pointer">
                + Add / Correct Day
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mb-3">
              Working days automatically count unique trip dates. Multiple trips on the same date count as 1 day. Add manual records below for non-trip duty or absence corrections.
            </p>
            {dDuty.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">No manual duty records in this period.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {dDuty.map((r) => (
                  <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono tabular-nums font-medium">{formatDateDDMMYYYY(r.dutyDate)}</span>
                      <span className={`ml-2 font-medium capitalize ${
                        r.status === 'present' ? 'text-emerald-700 dark:text-emerald-400' : r.status === 'half_day' ? 'text-amber-700 dark:text-amber-400' : 'text-red-600 dark:text-red-400'
                      }`}>
                        {r.status.replace('_', ' ')}
                      </span>
                      {r.notes && <span className="text-slate-500 ml-2">· {r.notes}</span>}
                    </div>
                    <button
                      onClick={async () => {
                        await deleteDutyRecord(r.id);
                        await onRefresh();
                        notify('Duty record removed.');
                      }}
                      className="text-slate-400 hover:text-red-600 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Driver Trips Table */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Trip History ({formatRangeLabel(dateFilter)})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Trip ID</th>
                  <th className="px-4 py-2.5">Vehicle</th>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5">Route</th>
                  <th className="px-4 py-2.5 text-right">KM</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {dTrips.map((t) => (
                  <tr key={t.id} className={t.status === 'cancelled' ? 'opacity-50 line-through' : ''}>
                    <td className="px-4 py-2.5 font-mono tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</td>
                    <td className="px-4 py-2.5 font-mono">{t.tripCode}</td>
                    <td className="px-4 py-2.5 font-mono">{t.vehicleReg}</td>
                    <td className="px-4 py-2.5">{t.customerName}</td>
                    <td className="px-4 py-2.5">{t.pickupLocation} → {t.destinationLocation}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(t.totalKm)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(t.finalAmount)}</td>
                  </tr>
                ))}
                {dTrips.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-400">No trips recorded for this driver in selected period.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <DriverFormModal open={formOpen} driver={editing} existingCount={drivers.length} onClose={() => { setFormOpen(false); setEditing(null); }} onSaved={async () => { setFormOpen(false); setEditing(null); await onRefresh(); notify('Driver saved.'); }} />
        <DutyModal driver={dutyTarget} vehicles={vehicles} onClose={() => setDutyTarget(null)} onSaved={async () => { setDutyTarget(null); await onRefresh(); notify('Duty record saved.'); }} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Drivers / ड्राइवर
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {drivers.length} driver(s) · Working days count unique trip dates + manual duty records
          </p>
        </div>
        <button onClick={() => { setEditing(null); setFormOpen(true); }} className={primaryBtnCls}>
          <Plus className="w-4 h-4" />
          Add Driver
        </button>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search driver name, mobile, vehicle..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <DateRangeBar value={dateFilter} onChange={onDateFilterChange} />
      </div>

      {drivers.length === 0 ? (
        <EmptyState
          icon={UserCircle2}
          title="No drivers added yet"
          description="Register your drivers with mobile numbers, licence expiry dates, and optional monthly salary."
          actionLabel="Add First Driver"
          onAction={() => { setEditing(null); setFormOpen(true); }}
        />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3">Assigned Vehicle</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Working Days</th>
                  <th className="px-4 py-3 text-right">Trips</th>
                  <th className="px-4 py-3 text-right">KM</th>
                  <th className="px-4 py-3 text-right">Revenue</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageItems.map((d) => {
                  const row = rowMap.get(d.id);
                  const licWarn = getExpiryStatus(d.licenseExpiry);
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <button onClick={() => setSelectedId(d.id)} className="text-left group cursor-pointer">
                          <span className="font-medium text-[#0F2942] dark:text-amber-400 group-hover:underline">
                            {d.fullName}
                          </span>
                          {d.isDemo && <DemoLabel />}
                          <span className="block text-[11px] text-slate-400 font-mono">
                            {d.driverCode}
                            {licWarn !== 'none' && licWarn !== 'ok' && (
                              <span className={`ml-1.5 font-sans font-medium ${licWarn === 'expired' ? 'text-red-600' : 'text-amber-600'}`}>
                                · DL {licWarn === 'expired' ? 'expired' : 'expiring'}
                              </span>
                            )}
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">{d.mobile}</td>
                      <td className="px-4 py-3 font-mono text-xs">{d.assignedVehicleReg || <span className="font-sans text-slate-400">Unassigned</span>}</td>
                      <td className={`px-4 py-3 text-xs font-medium ${d.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : d.status === 'on_leave' ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500'}`}>
                        {formatDriverStatus(d.status)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold">{row?.workingDays ?? 0}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{row?.totalTrips ?? 0}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatNumberIN(row?.totalKm ?? 0)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatINR(row?.revenueGenerated ?? 0)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button title="Add Manual Duty Record" onClick={() => setDutyTarget(d)} className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer">
                            <CalendarCheck className="w-4 h-4" />
                          </button>
                          <button title="Edit Driver" onClick={() => { setEditing(d); setFormOpen(true); }} className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer">
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button title="Delete Driver" onClick={() => setDeleteTarget(d)} className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-md cursor-pointer">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {pageItems.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-400">No matching drivers found.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}

      <DriverFormModal open={formOpen} driver={editing} existingCount={drivers.length} onClose={() => { setFormOpen(false); setEditing(null); }} onSaved={async () => { setFormOpen(false); setEditing(null); await onRefresh(); notify('Driver saved.'); }} />
      <DutyModal driver={dutyTarget} vehicles={vehicles} onClose={() => setDutyTarget(null)} onSaved={async () => { setDutyTarget(null); await onRefresh(); notify('Duty record saved.'); }} />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Driver"
        message={`Delete driver ${deleteTarget?.fullName}? Existing trips retain their historical driver name.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteDriver(deleteTarget.id, deleteTarget.fullName);
          setDeleteTarget(null);
          await onRefresh();
          notify('Driver deleted.');
        }}
      />
    </div>
  );
}

function MetricBox({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
      <p className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">{value}</p>
      <p className="text-[11px] text-slate-400 mt-0.5">{hint}</p>
    </div>
  );
}

function ProfileRow({ label, value, warn }: { label: string; value: string; warn?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
      <span className="text-slate-500 shrink-0">{label}</span>
      <span className={`text-right font-medium ${warn === 'expired' ? 'text-red-600' : warn === 'expiring' ? 'text-amber-600' : 'text-slate-900 dark:text-slate-100'}`}>{value}</span>
    </div>
  );
}

function DriverFormModal({
  open,
  driver,
  existingCount,
  onClose,
  onSaved,
}: {
  open: boolean;
  driver: Driver | null;
  existingCount: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseExpiry, setLicenseExpiry] = useState('');
  const [joiningDate, setJoiningDate] = useState('');
  const [monthlySalary, setMonthlySalary] = useState('');
  const [status, setStatus] = useState<DriverStatus>('active');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (open) {
      setFullName(driver?.fullName || '');
      setMobile(driver?.mobile || '');
      setAddress(driver?.address || '');
      setLicenseNumber(driver?.licenseNumber || '');
      setLicenseExpiry(driver?.licenseExpiry || '');
      setJoiningDate(driver?.joiningDate || todayISO());
      setMonthlySalary(driver?.monthlySalary ? String(driver.monthlySalary) : '');
      setStatus(driver?.status || 'active');
      setNotes(driver?.notes || '');
      setErr('');
    }
  }, [open, driver]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !mobile.trim()) {
      setErr('Full name and mobile number are required.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      await saveDriver(
        {
          id: driver?.id,
          driverCode: driver?.driverCode,
          fullName: fullName.trim(),
          mobile: mobile.trim(),
          address,
          licenseNumber,
          licenseExpiry,
          joiningDate,
          assignedVehicleId: driver?.assignedVehicleId || '',
          assignedVehicleReg: driver?.assignedVehicleReg || '',
          monthlySalary: Number(monthlySalary || 0),
          status,
          notes,
          isDemo: driver?.isDemo || false,
        },
        existingCount,
      );
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save driver.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={driver ? `Edit Driver (${driver.fullName})` : 'Add New Driver'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">{err}</p>}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Full Name *</label>
            <input className={inputCls} value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </div>
          <div>
            <label className={labelCls}>Mobile Number *</label>
            <input className={`${inputCls} font-mono`} value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="10-digit mobile" required />
          </div>
          <div>
            <label className={labelCls}>Driving Licence No.</label>
            <input className={`${inputCls} font-mono uppercase`} value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Licence Expiry</label>
            <input type="date" className={inputCls} value={licenseExpiry} onChange={(e) => setLicenseExpiry(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Joining Date</label>
            <input type="date" className={inputCls} value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Monthly Salary (₹ Optional)</label>
            <input type="number" min="0" step="1" className={`${inputCls} font-mono`} value={monthlySalary} onChange={(e) => setMonthlySalary(e.target.value)} placeholder="0" />
          </div>
          <div>
            <label className={labelCls}>Status</label>
            <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as DriverStatus)}>
              <option value="active">Active</option>
              <option value="on_leave">On Leave</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>
        <div>
          <label className={labelCls}>Address</label>
          <input className={inputCls} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Notes</label>
          <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtnCls}>{saving ? 'Saving...' : 'Save Driver'}</button>
        </div>
      </form>
    </Modal>
  );
}

function DutyModal({
  driver,
  vehicles,
  onClose,
  onSaved,
}: {
  driver: Driver | null;
  vehicles: Vehicle[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [dutyDate, setDutyDate] = useState(todayISO());
  const [status, setStatus] = useState<DutyStatus>('present');
  const [vehicleId, setVehicleId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (driver) {
      setDutyDate(todayISO());
      setStatus('present');
      setVehicleId(driver.assignedVehicleId || '');
      setNotes('');
    }
  }, [driver]);

  if (!driver) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const veh = vehicles.find((v) => v.id === vehicleId);
      await saveDutyRecord({
        driverId: driver.id,
        driverName: driver.fullName,
        vehicleId: veh?.id || '',
        vehicleReg: veh?.regNumber || '',
        dutyDate,
        status,
        notes,
      });
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(driver)} onClose={onClose} title={`Duty Record — ${driver.fullName}`} subtitle="Add attendance for days without a recorded trip or mark absence." maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className={labelCls}>Duty Date</label>
          <input type="date" className={inputCls} value={dutyDate} onChange={(e) => setDutyDate(e.target.value)} required />
        </div>
        <div>
          <label className={labelCls}>Attendance Status</label>
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as DutyStatus)}>
            <option value="present">Present (1 working day)</option>
            <option value="half_day">Half Day (0.5 working day)</option>
            <option value="absent">Absent (excludes trip date if any)</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Vehicle (Optional)</label>
          <select className={inputCls} value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            <option value="">— None —</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.regNumber} · {v.model}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>Notes</label>
          <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Garage duty / Standby" />
        </div>
        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtnCls}>{saving ? 'Saving...' : 'Save Duty'}</button>
        </div>
      </form>
    </Modal>
  );
}
