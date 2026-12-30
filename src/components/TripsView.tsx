import React, { useMemo, useState } from 'react';
import {
  Ban,
  Cloud,
  Download,
  Edit3,
  Eye,
  FileText,
  IndianRupee,
  Plus,
  Route,
  Search,
  Trash2,
} from 'lucide-react';
import {
  BusinessSettings,
  Customer,
  DateRangeFilter,
  Driver,
  PAYMENT_METHODS,
  Payment,
  PaymentMethod,
  Trip,
  TripStatus,
  Vehicle,
} from '@/src/types/erp';
import { computeTripFinancials } from '@/src/lib/accounting';
import {
  cancelTrip,
  deleteTrip,
  recordPayment,
  saveTrip,
} from '@/src/lib/dataService';
import { exportTripInvoicePDF, exportTripStatementPDF } from '@/src/lib/exports';
import {
  formatDateDDMMYYYY,
  formatINR,
  formatNumberIN,
  formatRangeLabel,
  formatTripStatus,
  getActiveRangeBounds,
  isDateInRange,
  isValidPaymentStatusLabel,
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

export function TripsView({
  trips,
  vehicles,
  drivers,
  customers,
  payments,
  settings,
  dateFilter,
  onDateFilterChange,
  onRefresh,
  notify,
  onSaveInvoiceDoc,
}: {
  trips: Trip[];
  vehicles: Vehicle[];
  drivers: Driver[];
  customers: Customer[];
  payments: Payment[];
  settings: BusinessSettings;
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  onSaveInvoiceDoc?: (trip: Trip, tripPayments: Payment[]) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [payFilter, setPayFilter] = useState<'all' | 'paid' | 'partial' | 'unpaid' | 'cancelled'>('all');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Trip | null>(null);
  const [detailTrip, setDetailTrip] = useState<Trip | null>(null);
  const [payTrip, setPayTrip] = useState<Trip | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Trip | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Trip | null>(null);
  const [docTarget, setDocTarget] = useState<Trip | null>(null);
  const [docBusy, setDocBusy] = useState(false);

  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const periodLabel = formatRangeLabel(dateFilter);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trips.filter((t) => {
      if (!isDateInRange(t.tripDate, startDate, endDate)) return false;
      if (vehicleFilter !== 'all' && t.vehicleId !== vehicleFilter) return false;
      if (payFilter === 'cancelled' && t.status !== 'cancelled') return false;
      if (payFilter !== 'all' && payFilter !== 'cancelled') {
        if (t.status === 'cancelled' || t.paymentStatus !== payFilter) return false;
      }
      if (!q) return true;
      return (
        t.tripCode.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        (t.customerMobile || '').toLowerCase().includes(q) ||
        t.vehicleReg.toLowerCase().includes(q) ||
        t.driverName.toLowerCase().includes(q) ||
        t.pickupLocation.toLowerCase().includes(q) ||
        t.destinationLocation.toLowerCase().includes(q)
      );
    });
  }, [trips, search, payFilter, vehicleFilter, startDate, endDate]);

  const activeTotals = useMemo(() => {
    const active = filtered.filter((t) => t.status !== 'cancelled');
    return {
      count: active.length,
      km: active.reduce((s, t) => s + t.totalKm, 0),
      billed: active.reduce((s, t) => s + t.finalAmount, 0),
      paid: active.reduce((s, t) => s + t.totalPaid, 0),
      balance: active.reduce((s, t) => s + t.remainingBalance, 0),
    };
  }, [filtered]);

  const pageSize = 12;
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Trips / Bookings · यात्राएं
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {activeTotals.count} active trip(s) · {formatNumberIN(activeTotals.km)} km · Billed {formatINR(activeTotals.billed)} · Pending {formatINR(activeTotals.balance)}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => exportTripStatementPDF({ settings, periodLabel, trips: filtered })}
            disabled={filtered.length === 0}
            className={secondaryBtnCls}
          >
            <Download className="w-4 h-4" />
            Export PDF
          </button>
          <button
            onClick={() => { setEditing(null); setFormOpen(true); }}
            className={primaryBtnCls}
          >
            <Plus className="w-4 h-4" />
            New Trip
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search trip, customer, vehicle, route..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <select
            value={vehicleFilter}
            onChange={(e) => { setVehicleFilter(e.target.value); setPage(1); }}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Vehicles</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>{v.regNumber}</option>
            ))}
          </select>
          <select
            value={payFilter}
            onChange={(e) => { setPayFilter(e.target.value as typeof payFilter); setPage(1); }}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="partial">Partially Paid</option>
            <option value="unpaid">Unpaid</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <DateRangeBar value={dateFilter} onChange={(next) => { onDateFilterChange(next); setPage(1); }} />
      </div>

      {trips.length === 0 ? (
        <EmptyState
          icon={Route}
          title="No trips recorded yet"
          description="Record bookings with odometer readings, fare breakdowns, and customer payments. Invoices and balances update automatically."
          actionLabel="Record First Trip"
          onAction={() => { setEditing(null); setFormOpen(true); }}
        />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-3">Trip / Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Vehicle / Driver</th>
                  <th className="px-4 py-3 text-right">KM</th>
                  <th className="px-4 py-3 text-right">Final Amt</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageItems.map((t) => {
                  const isCancelled = t.status === 'cancelled';
                  return (
                    <tr key={t.id} className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${isCancelled ? 'opacity-60' : ''}`}>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{t.tripCode}</span>
                        {t.isDemo && <DemoLabel />}
                        <span className="block font-mono text-[11px] text-slate-400 tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-medium text-slate-900 dark:text-slate-100">{t.customerName}</span>
                        {t.customerMobile && <span className="block font-mono text-[11px] text-slate-400 tabular-nums">{t.customerMobile}</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 max-w-[200px]">
                        <span className="truncate block">{t.pickupLocation} → {t.destinationLocation}</span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{t.vehicleReg}</span>
                        <span className="block text-[11px] text-slate-500">{t.driverName}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatNumberIN(t.totalKm)}</td>
                      <td className={`px-4 py-3 text-right font-mono tabular-nums text-xs font-medium ${isCancelled ? 'line-through' : ''}`}>
                        {formatINR(t.finalAmount)}
                      </td>
                      <td className={`px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold ${!isCancelled && t.remainingBalance > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500'}`}>
                        {isCancelled ? '—' : formatINR(t.remainingBalance)}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">
                        {isCancelled ? (
                          <span className="text-red-600 dark:text-red-400">Cancelled</span>
                        ) : t.paymentStatus === 'paid' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Paid</span>
                        ) : t.paymentStatus === 'partial' ? (
                          <span className="text-amber-700 dark:text-amber-400">Partially Paid</span>
                        ) : (
                          <span className="text-red-600 dark:text-red-400">Unpaid</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-0.5">
                          <button title="View Details" onClick={() => setDetailTrip(t)} className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer">
                            <Eye className="w-4 h-4" />
                          </button>
                          {!isCancelled && t.remainingBalance > 0 && (
                            <button title="Record Payment" onClick={() => setPayTrip(t)} className="p-1.5 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 rounded-md cursor-pointer">
                              <IndianRupee className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            title="Download Invoice PDF"
                            onClick={() => exportTripInvoicePDF({ settings, trip: t, payments: payments.filter((p) => p.tripId === t.id) })}
                            className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                          {onSaveInvoiceDoc && (
                            <button
                              title="Save Invoice to Google Doc"
                              onClick={() => setDocTarget(t)}
                              disabled={docBusy}
                              className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <Cloud className="w-4 h-4" />
                            </button>
                          )}
                          <button title="Edit Trip" onClick={() => { setEditing(t); setFormOpen(true); }} className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer">
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {!isCancelled && (
                            <button title="Cancel Trip" onClick={() => { setCancelTarget(t); setCancelReason(''); }} className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/30 rounded-md cursor-pointer">
                              <Ban className="w-4 h-4" />
                            </button>
                          )}
                          <button title="Delete Trip" onClick={() => setDeleteTarget(t)} className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-md cursor-pointer">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {pageItems.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-400">No trips match your filters for {periodLabel}.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}

      {/* Trip Entry / Edit Modal */}
      <TripFormModal
        open={formOpen}
        trip={editing}
        vehicles={vehicles}
        drivers={drivers}
        customers={customers}
        existingPaymentsTotal={
          editing ? payments.filter((p) => p.tripId === editing.id).reduce((s, p) => s + p.amount, 0) : 0
        }
        existingTripCount={trips.length}
        existingPaymentCount={payments.length}
        onClose={() => { setFormOpen(false); setEditing(null); }}
        onSaved={async () => {
          setFormOpen(false);
          setEditing(null);
          await onRefresh();
          notify('Trip saved successfully.');
        }}
      />

      {/* Trip Detail Modal */}
      {detailTrip && (
        <Modal
          open={Boolean(detailTrip)}
          onClose={() => setDetailTrip(null)}
          title={`Trip ${detailTrip.tripCode} — ${formatTripStatus(detailTrip.status)}`}
          subtitle={`${formatDateDDMMYYYY(detailTrip.tripDate)} · ${detailTrip.customerName}`}
        >
          <div className="space-y-4 text-xs">
            <div className="grid sm:grid-cols-2 gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1.5">
                <p><span className="text-slate-500">Customer:</span> <span className="font-medium">{detailTrip.customerName} ({detailTrip.customerMobile || '—'})</span></p>
                <p><span className="text-slate-500">Route:</span> <span className="font-medium">{detailTrip.pickupLocation} → {detailTrip.destinationLocation}</span></p>
                <p><span className="text-slate-500">Vehicle:</span> <span className="font-mono font-medium">{detailTrip.vehicleReg}</span></p>
                <p><span className="text-slate-500">Driver:</span> <span className="font-medium">{detailTrip.driverName}</span></p>
                <p><span className="text-slate-500">Odometer:</span> <span className="font-mono tabular-nums">{formatNumberIN(detailTrip.startOdometer)} → {formatNumberIN(detailTrip.endOdometer)} ({formatNumberIN(detailTrip.totalKm)} km)</span></p>
              </div>
              <div className="space-y-1.5 sm:text-right">
                <p><span className="text-slate-500">Agreed Fare:</span> <span className="font-mono tabular-nums">{formatINR(detailTrip.agreedAmount)}</span></p>
                <p><span className="text-slate-500">Additional Charges:</span> <span className="font-mono tabular-nums">{formatINR(detailTrip.additionalCharges)}</span></p>
                <p><span className="text-slate-500">Discount:</span> <span className="font-mono tabular-nums">- {formatINR(detailTrip.discount)}</span></p>
                <p className="font-semibold text-sm pt-1"><span className="text-slate-500 font-normal text-xs">Final Amount:</span> <span className="font-mono tabular-nums">{formatINR(detailTrip.finalAmount)}</span></p>
                <p><span className="text-slate-500">Received:</span> <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(detailTrip.totalPaid)}</span></p>
                <p><span className="text-slate-500">Balance:</span> <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-semibold">{formatINR(detailTrip.remainingBalance)}</span></p>
              </div>
            </div>
            {detailTrip.cancelReason && (
              <p className="text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">
                Cancellation reason: {detailTrip.cancelReason}
              </p>
            )}
            {detailTrip.notes && <p className="text-slate-500">Notes: {detailTrip.notes}</p>}
            <div>
              <h4 className="font-semibold text-slate-900 dark:text-slate-100 mb-2">Linked Payments</h4>
              {payments.filter((p) => p.tripId === detailTrip.id).length === 0 ? (
                <p className="text-slate-400">No payments recorded for this trip.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-lg">
                  {payments.filter((p) => p.tripId === detailTrip.id).map((p) => (
                    <div key={p.id} className="px-3 py-2 flex items-center justify-between">
                      <span><span className="font-mono">{p.paymentCode}</span> · {formatDateDDMMYYYY(p.paymentDate)} · {p.paymentMethod} {p.transactionRef ? `(${p.transactionRef})` : ''}</span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {onSaveInvoiceDoc && (
                <button
                  disabled={docBusy}
                  onClick={() => setDocTarget(detailTrip)}
                  className={secondaryBtnCls}
                >
                  <Cloud className="w-4 h-4 text-blue-600" />
                  Save to Google Doc
                </button>
              )}
              <button
                onClick={() => exportTripInvoicePDF({ settings, trip: detailTrip, payments: payments.filter((p) => p.tripId === detailTrip.id) })}
                className={secondaryBtnCls}
              >
                <FileText className="w-4 h-4" />
                Download Invoice PDF
              </button>
              <button onClick={() => setDetailTrip(null)} className={primaryBtnCls}>Close</button>
            </div>
          </div>
        </Modal>
      )}

      {/* Quick Payment Modal */}
      <QuickPaymentModal
        trip={payTrip}
        existingPayments={payments}
        onClose={() => setPayTrip(null)}
        onSaved={async () => {
          setPayTrip(null);
          await onRefresh();
          notify('Payment recorded and trip balance updated.');
        }}
      />

      {/* Cancel Trip Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel Trip ${cancelTarget?.tripCode}`}
        subtitle="Cancelled trips are excluded from revenue and driver working-day counts."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <label className={labelCls}>Cancellation Reason</label>
            <input className={inputCls} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Customer cancelled booking" />
          </div>
          <div className="flex justify-end gap-2.5">
            <button onClick={() => setCancelTarget(null)} className={secondaryBtnCls}>Keep Trip</button>
            <button
              onClick={async () => {
                if (!cancelTarget) return;
                await cancelTrip(cancelTarget, cancelReason);
                setCancelTarget(null);
                await onRefresh();
                notify('Trip marked as cancelled.');
              }}
              className={primaryBtnCls}
            >
              Confirm Cancel
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Trip Permanently"
        message={`Delete trip ${deleteTarget?.tripCode} and its linked payment records? Consider cancelling instead to preserve history.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const linked = payments.filter((p) => p.tripId === deleteTarget.id);
          await deleteTrip(deleteTarget, linked);
          setDeleteTarget(null);
          await onRefresh();
          notify('Trip deleted.');
        }}
      />

      <ConfirmDialog
        open={Boolean(docTarget)}
        title="Save Trip Invoice to Google Docs?"
        message={`Create a formatted invoice Google Doc for trip ${docTarget?.tripCode} (${docTarget?.customerName} — ${formatINR(docTarget?.finalAmount || 0)}) inside your "Invoices & Receipts" Google Drive folder?`}
        confirmLabel={docBusy ? 'Saving...' : 'Save to Google Doc'}
        onCancel={() => setDocTarget(null)}
        onConfirm={async () => {
          if (!docTarget || !onSaveInvoiceDoc) return;
          const target = docTarget;
          setDocTarget(null);
          setDocBusy(true);
          try {
            await onSaveInvoiceDoc(
              target,
              payments.filter((p) => p.tripId === target.id),
            );
          } finally {
            setDocBusy(false);
          }
        }}
      />
    </div>
  );
}

function TripFormModal({
  open,
  trip,
  vehicles,
  drivers,
  customers,
  existingPaymentsTotal,
  existingTripCount,
  existingPaymentCount,
  onClose,
  onSaved,
}: {
  open: boolean;
  trip: Trip | null;
  vehicles: Vehicle[];
  drivers: Driver[];
  customers: Customer[];
  existingPaymentsTotal: number;
  existingTripCount: number;
  existingPaymentCount: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [tripDate, setTripDate] = useState(todayISO());
  const [customerId, setCustomerId] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [pickupLocation, setPickupLocation] = useState('');
  const [destinationLocation, setDestinationLocation] = useState('');
  const [startOdometer, setStartOdometer] = useState('0');
  const [endOdometer, setEndOdometer] = useState('0');
  const [agreedAmount, setAgreedAmount] = useState('0');
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [discount, setDiscount] = useState('0');
  const [initialPaymentAmount, setInitialPaymentAmount] = useState('0');
  const [initialPaymentMethod, setInitialPaymentMethod] = useState<PaymentMethod>('Cash');
  const [initialPaymentRef, setInitialPaymentRef] = useState('');
  const [status, setStatus] = useState<TripStatus>('completed');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (open) {
      setTripDate(trip?.tripDate || todayISO());
      setCustomerId(trip?.customerId || customers[0]?.id || '');
      setCustomerMobile(trip?.customerMobile || customers[0]?.mobile || '');
      setVehicleId(trip?.vehicleId || vehicles[0]?.id || '');
      setDriverId(trip?.driverId || vehicles[0]?.currentDriverId || drivers[0]?.id || '');
      setPickupLocation(trip?.pickupLocation || '');
      setDestinationLocation(trip?.destinationLocation || '');
      setStartOdometer(String(trip?.startOdometer ?? 0));
      setEndOdometer(String(trip?.endOdometer ?? 0));
      setAgreedAmount(String(trip?.agreedAmount ?? 0));
      setAdditionalCharges(String(trip?.additionalCharges ?? 0));
      setDiscount(String(trip?.discount ?? 0));
      setInitialPaymentAmount('0');
      setInitialPaymentMethod('Cash');
      setInitialPaymentRef('');
      setStatus(trip?.status || 'completed');
      setNotes(trip?.notes || '');
      setErr('');
    }
  }, [open, trip, customers, vehicles, drivers]);

  const sOdo = Number(startOdometer || 0);
  const eOdo = Number(endOdometer || 0);
  const agreed = Number(agreedAmount || 0);
  const addChg = Number(additionalCharges || 0);
  const disc = Number(discount || 0);
  const paidNum = trip ? existingPaymentsTotal : Number(initialPaymentAmount || 0);

  const preview = computeTripFinancials({
    startOdometer: sOdo,
    endOdometer: eOdo,
    agreedAmount: agreed,
    additionalCharges: addChg,
    discount: disc,
    totalPaid: paidNum,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (eOdo < sOdo) {
      setErr('Ending odometer cannot be less than starting odometer.');
      return;
    }
    if (agreed < 0 || addChg < 0 || disc < 0 || paidNum < 0) {
      setErr('Amounts cannot be negative.');
      return;
    }
    const cust = customers.find((c) => c.id === customerId);
    const veh = vehicles.find((v) => v.id === vehicleId);
    const drv = drivers.find((d) => d.id === driverId);

    if (!cust && !trip) { setErr('Please add and select a customer first.'); return; }
    if (!veh && !trip) { setErr('Please add and select a vehicle first.'); return; }
    if (!drv && !trip) { setErr('Please add and select a driver first.'); return; }

    setSaving(true);
    setErr('');
    try {
      await saveTrip({
        id: trip?.id,
        tripCode: trip?.tripCode,
        tripDate,
        customerId: cust?.id || trip!.customerId,
        customerName: cust?.name || trip!.customerName,
        customerMobile: customerMobile || cust?.mobile || trip?.customerMobile || '',
        vehicleId: veh?.id || trip!.vehicleId,
        vehicleReg: veh?.regNumber || trip!.vehicleReg,
        driverId: drv?.id || trip!.driverId,
        driverName: drv?.fullName || trip!.driverName,
        pickupLocation: pickupLocation.trim(),
        destinationLocation: destinationLocation.trim(),
        startOdometer: sOdo,
        endOdometer: eOdo,
        agreedAmount: agreed,
        additionalCharges: addChg,
        discount: disc,
        status,
        notes,
        initialPaymentAmount: !trip ? Number(initialPaymentAmount || 0) : 0,
        initialPaymentMethod,
        initialPaymentRef,
        existingPaymentsTotal,
        existingTripCount,
        existingPaymentCount,
        isDemo: trip?.isDemo || false,
      });
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save trip.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={trip ? `Edit Trip (${trip.tripCode})` : 'New Trip / Booking'} maxWidth="max-w-3xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">{err}</p>}
        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Trip Date *</label>
            <input type="date" className={inputCls} value={tripDate} onChange={(e) => setTripDate(e.target.value)} required />
          </div>
          <div>
            <label className={labelCls}>Customer *</label>
            <select
              className={inputCls}
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                const c = customers.find((x) => x.id === e.target.value);
                if (c) setCustomerMobile(c.mobile);
              }}
              required={!trip}
            >
              {customers.length === 0 && <option value="">Add a customer first</option>}
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.mobile})</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Customer Mobile</label>
            <input className={`${inputCls} font-mono`} value={customerMobile} onChange={(e) => setCustomerMobile(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Vehicle *</label>
            <select
              className={inputCls}
              value={vehicleId}
              onChange={(e) => {
                setVehicleId(e.target.value);
                const v = vehicles.find((x) => x.id === e.target.value);
                if (v?.currentDriverId) setDriverId(v.currentDriverId);
              }}
              required={!trip}
            >
              {vehicles.length === 0 && <option value="">Add a vehicle first</option>}
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.regNumber} · {v.model}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Driver *</label>
            <select className={inputCls} value={driverId} onChange={(e) => setDriverId(e.target.value)} required={!trip}>
              {drivers.length === 0 && <option value="">Add a driver first</option>}
              {drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Trip Status</label>
            <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as TripStatus)}>
              <option value="completed">Completed</option>
              <option value="ongoing">Ongoing</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Pickup Location *</label>
            <input className={inputCls} value={pickupLocation} onChange={(e) => setPickupLocation(e.target.value)} placeholder="e.g. Noida Sector 62" required />
          </div>
          <div>
            <label className={labelCls}>Destination Location *</label>
            <input className={inputCls} value={destinationLocation} onChange={(e) => setDestinationLocation(e.target.value)} placeholder="e.g. IGI Airport T3" required />
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Starting Odometer (km)</label>
            <input type="number" min="0" className={`${inputCls} font-mono`} value={startOdometer} onChange={(e) => setStartOdometer(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Ending Odometer (km)</label>
            <input type="number" min="0" className={`${inputCls} font-mono`} value={endOdometer} onChange={(e) => setEndOdometer(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Total Kilometres (Auto)</label>
            <div className="px-3 py-2 text-sm font-mono font-semibold tabular-nums bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg">
              {formatNumberIN(preview.totalKm)} km
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Agreed Trip Amount (₹)</label>
            <input type="number" min="0" step="0.01" className={`${inputCls} font-mono`} value={agreedAmount} onChange={(e) => setAgreedAmount(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Additional Charges (₹)</label>
            <input type="number" min="0" step="0.01" className={`${inputCls} font-mono`} value={additionalCharges} onChange={(e) => setAdditionalCharges(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Discount (₹)</label>
            <input type="number" min="0" step="0.01" className={`${inputCls} font-mono`} value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </div>
        </div>

        {!trip && (
          <div className="grid sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className={labelCls}>Initial Payment Received (₹)</label>
              <input type="number" min="0" step="0.01" className={`${inputCls} font-mono`} value={initialPaymentAmount} onChange={(e) => setInitialPaymentAmount(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Payment Method</label>
              <select className={inputCls} value={initialPaymentMethod} onChange={(e) => setInitialPaymentMethod(e.target.value as PaymentMethod)}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Transaction Reference</label>
              <input className={inputCls} value={initialPaymentRef} onChange={(e) => setInitialPaymentRef(e.target.value)} placeholder="UPI / Bank Ref (optional)" />
            </div>
          </div>
        )}

        {/* Live Calculation Summary Bar */}
        <div className="grid grid-cols-3 gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
          <div>
            <span className="text-slate-500">Final Trip Amount</span>
            <p className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{formatINR(preview.finalAmount)}</p>
          </div>
          <div>
            <span className="text-slate-500">Remaining Balance</span>
            <p className="font-mono text-base font-semibold tabular-nums text-amber-700 dark:text-amber-400">{formatINR(preview.remainingBalance)}</p>
          </div>
          <div>
            <span className="text-slate-500">Payment Status</span>
            <p className="text-sm font-semibold mt-0.5 text-slate-900 dark:text-slate-100">{isValidPaymentStatusLabel(preview.paymentStatus)}</p>
          </div>
        </div>

        <div>
          <label className={labelCls}>Notes</label>
          <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional trip details..." />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtnCls}>{saving ? 'Saving...' : trip ? 'Update Trip' : 'Save Trip'}</button>
        </div>
      </form>
    </Modal>
  );
}

function QuickPaymentModal({
  trip,
  existingPayments,
  onClose,
  onSaved,
}: {
  trip: Trip | null;
  existingPayments: Payment[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (trip) {
      setAmount(String(trip.remainingBalance));
      setPaymentDate(todayISO());
      setPaymentMethod('UPI');
      setTransactionRef('');
      setNotes('');
      setErr('');
    }
  }, [trip]);

  if (!trip) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount || 0);
    if (num <= 0) { setErr('Amount must be greater than zero.'); return; }
    setSaving(true);
    setErr('');
    try {
      await recordPayment({
        trip,
        paymentDate,
        amount: num,
        paymentMethod,
        transactionRef,
        notes,
        existingPayments,
        existingPaymentCount: existingPayments.length,
      });
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to record payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(trip)} onClose={onClose} title={`Receive Payment — ${trip.tripCode}`} subtitle={`${trip.customerName} · Remaining Balance: ${formatINR(trip.remainingBalance)}`} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">{err}</p>}
        <div>
          <label className={labelCls}>Payment Amount (₹) *</label>
          <input type="number" min="1" step="0.01" className={`${inputCls} font-mono`} value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Payment Date *</label>
            <input type="date" className={inputCls} value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} required />
          </div>
          <div>
            <label className={labelCls}>Method</label>
            <select className={inputCls} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className={labelCls}>Transaction Reference</label>
          <input className={inputCls} value={transactionRef} onChange={(e) => setTransactionRef(e.target.value)} placeholder="UPI Ref / UTR / Cheque No." />
        </div>
        <div>
          <label className={labelCls}>Notes</label>
          <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtnCls}>{saving ? 'Recording...' : 'Save Payment'}</button>
        </div>
      </form>
    </Modal>
  );
}
