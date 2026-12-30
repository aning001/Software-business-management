import React, { useMemo, useState } from 'react';
import { Cloud, Download, FileText, IndianRupee, Plus, Search, Trash2 } from 'lucide-react';
import {
  BusinessSettings,
  DateRangeFilter,
  PAYMENT_METHODS,
  Payment,
  PaymentMethod,
  Trip,
} from '@/src/types/erp';
import { deletePaymentAndRecalcTrip, recordPayment } from '@/src/lib/dataService';
import { exportPaymentReceiptPDF, exportPaymentStatementPDF } from '@/src/lib/exports';
import {
  formatDateDDMMYYYY,
  formatINR,
  formatRangeLabel,
  getActiveRangeBounds,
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

export function PaymentsView({
  payments,
  trips,
  settings,
  dateFilter,
  onDateFilterChange,
  onRefresh,
  notify,
  onSaveReceiptDoc,
}: {
  payments: Payment[];
  trips: Trip[];
  settings: BusinessSettings;
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  onSaveReceiptDoc?: (payment: Payment, trip?: Trip) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Payment | null>(null);
  const [docTarget, setDocTarget] = useState<Payment | null>(null);
  const [docBusy, setDocBusy] = useState(false);

  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const periodLabel = formatRangeLabel(dateFilter);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (!isDateInRange(p.paymentDate, startDate, endDate)) return false;
      if (methodFilter !== 'all' && p.paymentMethod !== methodFilter) return false;
      if (!q) return true;
      return (
        p.paymentCode.toLowerCase().includes(q) ||
        p.tripCode.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        (p.transactionRef || '').toLowerCase().includes(q)
      );
    });
  }, [payments, search, methodFilter, startDate, endDate]);

  const totalReceived = useMemo(
    () => filtered.reduce((s, p) => s + p.amount, 0),
    [filtered],
  );

  const totalOutstanding = useMemo(
    () => trips.filter((t) => t.status !== 'cancelled').reduce((s, t) => s + t.remainingBalance, 0),
    [trips],
  );

  const pageSize = 12;
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Payments / भुगतान
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Collected ({periodLabel}): <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(totalReceived)}</span> · All-time Pending: <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">{formatINR(totalOutstanding)}</span>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => exportPaymentStatementPDF({ settings, periodLabel, payments: filtered })}
            disabled={filtered.length === 0}
            className={secondaryBtnCls}
          >
            <Download className="w-4 h-4" />
            Export PDF
          </button>
          <button onClick={() => setFormOpen(true)} className={primaryBtnCls}>
            <Plus className="w-4 h-4" />
            Record Payment
          </button>
        </div>
      </div>

      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search receipt, trip ID, customer, ref..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <select
            value={methodFilter}
            onChange={(e) => { setMethodFilter(e.target.value); setPage(1); }}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Methods</option>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <DateRangeBar value={dateFilter} onChange={(next) => { onDateFilterChange(next); setPage(1); }} />
      </div>

      {payments.length === 0 ? (
        <EmptyState
          icon={IndianRupee}
          title="No payments recorded yet"
          description="Every payment is linked to a trip and customer, prevents duplicates, and generates a printable PDF receipt."
          actionLabel="Record First Payment"
          onAction={() => setFormOpen(true)}
        />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-3">Receipt / Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Trip ID</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageItems.map((p) => {
                  const linkedTrip = trips.find((t) => t.id === p.tripId);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold">{p.paymentCode}</span>
                        {p.isDemo && <DemoLabel />}
                        <span className="block font-mono text-[11px] text-slate-400 tabular-nums">{formatDateDDMMYYYY(p.paymentDate)}</span>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">{p.customerName}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{p.tripCode}</td>
                      <td className="px-4 py-3 text-xs">{p.paymentMethod}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{p.transactionRef || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatINR(p.amount)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            title="Download Payment Receipt PDF"
                            onClick={() => exportPaymentReceiptPDF({ settings, payment: p, trip: linkedTrip })}
                            className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                          {onSaveReceiptDoc && (
                            <button
                              title="Save Receipt to Google Doc"
                              onClick={() => setDocTarget(p)}
                              disabled={docBusy}
                              className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <Cloud className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            title="Delete Payment"
                            onClick={() => setDeleteTarget(p)}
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
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-400">No payments match your filters for {periodLabel}.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}

      <RecordPaymentModal
        open={formOpen}
        trips={trips.filter((t) => t.status !== 'cancelled')}
        existingPayments={payments}
        onClose={() => setFormOpen(false)}
        onSaved={async () => {
          setFormOpen(false);
          await onRefresh();
          notify('Payment recorded successfully.');
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Payment"
        message={`Delete receipt ${deleteTarget?.paymentCode} (${formatINR(deleteTarget?.amount || 0)})? The linked trip's remaining balance will be recalculated automatically.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const trip = trips.find((t) => t.id === deleteTarget.tripId);
          await deletePaymentAndRecalcTrip(deleteTarget, trip, payments);
          setDeleteTarget(null);
          await onRefresh();
          notify('Payment removed and balance updated.');
        }}
      />

      <ConfirmDialog
        open={Boolean(docTarget)}
        title="Save Payment Receipt to Google Docs?"
        message={`Create a formatted receipt Google Doc for ${docTarget?.paymentCode} (${docTarget?.customerName} — ${formatINR(docTarget?.amount || 0)}) inside your "Invoices & Receipts" Google Drive folder?`}
        confirmLabel={docBusy ? 'Saving...' : 'Save to Google Doc'}
        onCancel={() => setDocTarget(null)}
        onConfirm={async () => {
          if (!docTarget || !onSaveReceiptDoc) return;
          const target = docTarget;
          setDocTarget(null);
          setDocBusy(true);
          try {
            const linkedTrip = trips.find((t) => t.id === target.tripId);
            await onSaveReceiptDoc(target, linkedTrip);
          } finally {
            setDocBusy(false);
          }
        }}
      />
    </div>
  );
}

function RecordPaymentModal({
  open,
  trips,
  existingPayments,
  onClose,
  onSaved,
}: {
  open: boolean;
  trips: Trip[];
  existingPayments: Payment[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const unpaidTrips = useMemo(() => trips.filter((t) => t.remainingBalance > 0), [trips]);
  const [tripId, setTripId] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (open) {
      const first = unpaidTrips[0] || trips[0];
      setTripId(first?.id || '');
      setAmount(first ? String(first.remainingBalance) : '');
      setPaymentDate(todayISO());
      setPaymentMethod('UPI');
      setTransactionRef('');
      setNotes('');
      setErr('');
    }
  }, [open, unpaidTrips, trips]);

  const selectedTrip = trips.find((t) => t.id === tripId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrip) { setErr('Please select a trip.'); return; }
    const amt = Number(amount || 0);
    if (amt <= 0) { setErr('Payment amount must be greater than zero.'); return; }
    setSaving(true);
    setErr('');
    try {
      await recordPayment({
        trip: selectedTrip,
        paymentDate,
        amount: amt,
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
    <Modal open={open} onClose={onClose} title="Record Customer Payment" subtitle="Duplicate payment entries are automatically flagged." maxWidth="max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">{err}</p>}
        <div>
          <label className={labelCls}>Select Trip *</label>
          <select
            className={inputCls}
            value={tripId}
            onChange={(e) => {
              setTripId(e.target.value);
              const t = trips.find((x) => x.id === e.target.value);
              if (t) setAmount(String(t.remainingBalance));
            }}
            required
          >
            {trips.length === 0 && <option value="">No trips available</option>}
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.tripCode} · {t.customerName} · Due: {formatINR(t.remainingBalance)}
              </option>
            ))}
          </select>
        </div>
        {selectedTrip && (
          <div className="text-xs p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex justify-between">
            <span>{selectedTrip.pickupLocation} → {selectedTrip.destinationLocation}</span>
            <span className="font-mono font-semibold tabular-nums">Due: {formatINR(selectedTrip.remainingBalance)}</span>
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Payment Date *</label>
            <input type="date" className={inputCls} value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} required />
          </div>
          <div>
            <label className={labelCls}>Amount (₹) *</label>
            <input type="number" min="1" step="0.01" className={`${inputCls} font-mono`} value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </div>
          <div>
            <label className={labelCls}>Payment Method</label>
            <select className={inputCls} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Transaction Reference</label>
            <input className={inputCls} value={transactionRef} onChange={(e) => setTransactionRef(e.target.value)} placeholder="UPI Ref / UTR / Cheque" />
          </div>
        </div>
        <div>
          <label className={labelCls}>Notes</label>
          <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving || trips.length === 0} className={primaryBtnCls}>{saving ? 'Saving...' : 'Save Payment'}</button>
        </div>
      </form>
    </Modal>
  );
}
