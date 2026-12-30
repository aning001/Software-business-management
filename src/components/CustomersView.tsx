import React, { useMemo, useState } from 'react';
import { ArrowLeft, Download, Edit3, Plus, Search, Trash2, Users } from 'lucide-react';
import { BusinessSettings, Customer, Payment, Trip } from '@/src/types/erp';
import { deleteCustomer, saveCustomer } from '@/src/lib/dataService';
import { exportCustomerStatementPDF } from '@/src/lib/exports';
import {
  formatDateDDMMYYYY,
  formatINR,
  formatNumberIN,
  isValidPaymentStatusLabel,
} from '@/src/lib/format';
import {
  ConfirmDialog,
  DemoLabel,
  EmptyState,
  Modal,
  Pagination,
  inputCls,
  labelCls,
  primaryBtnCls,
  secondaryBtnCls,
} from './ui/SharedUI';

export function CustomersView({
  customers,
  trips,
  payments,
  settings,
  onRefresh,
  notify,
  initialSelectedId,
  onClearInitialSelection,
}: {
  customers: Customer[];
  trips: Trip[];
  payments: Payment[];
  settings: BusinessSettings;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId || null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);

  React.useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, onClearInitialSelection]);

  const statsMap = useMemo(() => {
    const map = new Map<string, { trips: number; billed: number; received: number; outstanding: number }>();
    for (const c of customers) {
      map.set(c.id, { trips: 0, billed: 0, received: 0, outstanding: 0 });
    }
    for (const t of trips) {
      if (t.status === 'cancelled') continue;
      const cur = map.get(t.customerId);
      if (!cur) continue;
      cur.trips += 1;
      cur.billed += t.finalAmount;
      cur.received += t.totalPaid;
      cur.outstanding += t.remainingBalance;
    }
    return map;
  }, [customers, trips]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q) ||
        (c.businessName || '').toLowerCase().includes(q)
      );
    });
  }, [customers, search]);

  const pageSize = 10;
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);
  const selected = selectedId ? customers.find((c) => c.id === selectedId) || null : null;

  if (selected) {
    const cTrips = trips.filter((t) => t.customerId === selected.id);
    const cPays = payments.filter((p) => p.customerId === selected.id);
    const st = statsMap.get(selected.id) || { trips: 0, billed: 0, received: 0, outstanding: 0 };

    return (
      <div className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button onClick={() => setSelectedId(null)} className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {selected.name}
                {selected.isDemo && <DemoLabel />}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selected.customerCode} · {selected.mobile}
                {selected.businessName ? ` · ${selected.businessName}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => exportCustomerStatementPDF({ settings, periodLabel: 'All History', trips: cTrips, customer: selected })}
              className={secondaryBtnCls}
            >
              <Download className="w-4 h-4" />
              Export Statement PDF
            </button>
            <button onClick={() => { setEditing(selected); setFormOpen(true); }} className={primaryBtnCls}>
              <Edit3 className="w-4 h-4" />
              Edit Customer
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">Total Trips</p>
            <p className="font-mono text-xl font-semibold tabular-nums mt-1">{st.trips}</p>
          </div>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">Total Billed</p>
            <p className="font-mono text-xl font-semibold tabular-nums mt-1">{formatINR(st.billed)}</p>
          </div>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">Total Received</p>
            <p className="font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">{formatINR(st.received)}</p>
          </div>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-500">Outstanding Balance</p>
            <p className={`font-mono text-xl font-semibold tabular-nums mt-1 ${st.outstanding > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}>
              {formatINR(st.outstanding)}
            </p>
          </div>
        </div>

        {selected.address && (
          <div className="text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3.5">
            <span className="font-medium text-slate-900 dark:text-slate-100">Address: </span>
            {selected.address}
            {selected.notes ? <span className="text-slate-400"> · {selected.notes}</span> : null}
          </div>
        )}

        {/* Trip History */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Trip History ({cTrips.length})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Trip ID</th>
                  <th className="px-4 py-2.5">Route</th>
                  <th className="px-4 py-2.5">Vehicle / Driver</th>
                  <th className="px-4 py-2.5 text-right">KM</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">Paid</th>
                  <th className="px-4 py-2.5 text-right">Balance</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cTrips.map((t) => (
                  <tr key={t.id} className={t.status === 'cancelled' ? 'opacity-50 line-through' : ''}>
                    <td className="px-4 py-2.5 font-mono tabular-nums">{formatDateDDMMYYYY(t.tripDate)}</td>
                    <td className="px-4 py-2.5 font-mono">{t.tripCode}</td>
                    <td className="px-4 py-2.5">{t.pickupLocation} → {t.destinationLocation}</td>
                    <td className="px-4 py-2.5">{t.vehicleReg} · {t.driverName}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatNumberIN(t.totalKm)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(t.finalAmount)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(t.totalPaid)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(t.remainingBalance)}</td>
                    <td className="px-4 py-2.5">{t.status === 'cancelled' ? 'Cancelled' : isValidPaymentStatusLabel(t.paymentStatus)}</td>
                  </tr>
                ))}
                {cTrips.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-6 text-center text-slate-400">No trips recorded for this customer.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Payment History */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Payment History ({cPays.length})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Receipt ID</th>
                  <th className="px-4 py-2.5">Trip ID</th>
                  <th className="px-4 py-2.5">Method</th>
                  <th className="px-4 py-2.5">Reference</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cPays.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-mono tabular-nums">{formatDateDDMMYYYY(p.paymentDate)}</td>
                    <td className="px-4 py-2.5 font-mono">{p.paymentCode}</td>
                    <td className="px-4 py-2.5 font-mono">{p.tripCode}</td>
                    <td className="px-4 py-2.5">{p.paymentMethod}</td>
                    <td className="px-4 py-2.5 text-slate-500">{p.transactionRef || '—'}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">{formatINR(p.amount)}</td>
                  </tr>
                ))}
                {cPays.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No payments recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <CustomerFormModal open={formOpen} customer={editing} existingCount={customers.length} onClose={() => { setFormOpen(false); setEditing(null); }} onSaved={async () => { setFormOpen(false); setEditing(null); await onRefresh(); notify('Customer saved.'); }} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Customers / ग्राहक
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {customers.length} registered customer(s)
          </p>
        </div>
        <button onClick={() => { setEditing(null); setFormOpen(true); }} className={primaryBtnCls}>
          <Plus className="w-4 h-4" />
          Add Customer
        </button>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search customer name or mobile..."
          className={`${inputCls} pl-9`}
        />
      </div>

      {customers.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No customers added yet"
          description="Save regular and corporate customers to quickly book trips and track outstanding balances."
          actionLabel="Add First Customer"
          onAction={() => { setEditing(null); setFormOpen(true); }}
        />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3">Business</th>
                  <th className="px-4 py-3 text-right">Trips</th>
                  <th className="px-4 py-3 text-right">Billed</th>
                  <th className="px-4 py-3 text-right">Received</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageItems.map((c) => {
                  const st = statsMap.get(c.id) || { trips: 0, billed: 0, received: 0, outstanding: 0 };
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <button onClick={() => setSelectedId(c.id)} className="text-left group cursor-pointer">
                          <span className="font-medium text-[#0F2942] dark:text-amber-400 group-hover:underline">{c.name}</span>
                          {c.isDemo && <DemoLabel />}
                          <span className="block text-[11px] font-mono text-slate-400">{c.customerCode}</span>
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">{c.mobile}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{c.businessName || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{st.trips}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatINR(st.billed)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-emerald-700 dark:text-emerald-400">{formatINR(st.received)}</td>
                      <td className={`px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold ${st.outstanding > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500'}`}>
                        {formatINR(st.outstanding)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button title="Edit" onClick={() => { setEditing(c); setFormOpen(true); }} className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer">
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button title="Delete" onClick={() => setDeleteTarget(c)} className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-md cursor-pointer">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {pageItems.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-400">No matching customers found.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}

      <CustomerFormModal open={formOpen} customer={editing} existingCount={customers.length} onClose={() => { setFormOpen(false); setEditing(null); }} onSaved={async () => { setFormOpen(false); setEditing(null); await onRefresh(); notify('Customer saved.'); }} />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Customer"
        message={`Delete customer ${deleteTarget?.name}? Existing trips will keep their historical customer snapshot.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteCustomer(deleteTarget.id, deleteTarget.name);
          setDeleteTarget(null);
          await onRefresh();
          notify('Customer deleted.');
        }}
      />
    </div>
  );
}

function CustomerFormModal({
  open,
  customer,
  existingCount,
  onClose,
  onSaved,
}: {
  open: boolean;
  customer: Customer | null;
  existingCount: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (open) {
      setName(customer?.name || '');
      setMobile(customer?.mobile || '');
      setBusinessName(customer?.businessName || '');
      setAddress(customer?.address || '');
      setNotes(customer?.notes || '');
      setErr('');
    }
  }, [open, customer]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !mobile.trim()) {
      setErr('Name and mobile number are required.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      await saveCustomer(
        {
          id: customer?.id,
          customerCode: customer?.customerCode,
          name: name.trim(),
          mobile: mobile.trim(),
          businessName,
          address,
          notes,
          isDemo: customer?.isDemo || false,
        },
        existingCount,
      );
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={customer ? `Edit Customer (${customer.name})` : 'Add New Customer'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">{err}</p>}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Customer Name *</label>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label className={labelCls}>Mobile Number *</label>
            <input className={`${inputCls} font-mono`} value={mobile} onChange={(e) => setMobile(e.target.value)} required />
          </div>
        </div>
        <div>
          <label className={labelCls}>Business / Company Name (Optional)</label>
          <input className={inputCls} value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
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
          <button type="submit" disabled={saving} className={primaryBtnCls}>{saving ? 'Saving...' : 'Save Customer'}</button>
        </div>
      </form>
    </Modal>
  );
}
