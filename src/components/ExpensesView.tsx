import React, { useMemo, useState } from 'react';
import { Download, Edit3, Fuel, Plus, Search, Trash2 } from 'lucide-react';
import {
  BusinessSettings,
  DateRangeFilter,
  EXPENSE_SUBCATEGORIES,
  Expense,
  ExpenseCategory,
  ExpenseScope,
  PAYMENT_METHODS,
  PaymentMethod,
  Vehicle,
} from '@/src/types/erp';
import { classifyExpenseBucket } from '@/src/lib/accounting';
import { deleteExpense, saveExpense } from '@/src/lib/dataService';
import { exportExpenseStatementPDF } from '@/src/lib/exports';
import {
  formatDateDDMMYYYY,
  formatINR,
  formatRangeLabel,
  getActiveRangeBounds,
  isDateInRange,
  roundMoney,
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

export function ExpensesView({
  expenses,
  vehicles,
  settings,
  dateFilter,
  onDateFilterChange,
  onRefresh,
  notify,
}: {
  expenses: Expense[];
  vehicles: Vehicle[];
  settings: BusinessSettings;
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error') => void;
}) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | ExpenseCategory>('all');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);

  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const periodLabel = formatRangeLabel(dateFilter);

  const periodExpenses = useMemo(
    () => expenses.filter((e) => isDateInRange(e.expenseDate, startDate, endDate)),
    [expenses, startDate, endDate],
  );

  const breakdown = useMemo(() => {
    let cng = 0, petrol = 0, diesel = 0, servicing = 0, repair = 0, other = 0, business = 0;
    for (const e of periodExpenses) {
      const b = classifyExpenseBucket(e);
      if (b === 'cng') cng += e.totalAmount;
      else if (b === 'petrol') petrol += e.totalAmount;
      else if (b === 'diesel') diesel += e.totalAmount;
      else if (b === 'servicing') servicing += e.totalAmount;
      else if (b === 'repair') repair += e.totalAmount;
      else if (b === 'business') business += e.totalAmount;
      else other += e.totalAmount;
    }
    const total = periodExpenses.reduce((s, e) => s + e.totalAmount, 0);
    return { cng, petrol, diesel, servicing, repair, other, business, total };
  }, [periodExpenses]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodExpenses.filter((e) => {
      if (catFilter !== 'all' && e.category !== catFilter) return false;
      if (vehicleFilter === 'business' && e.scope !== 'business') return false;
      if (vehicleFilter !== 'all' && vehicleFilter !== 'business' && e.vehicleId !== vehicleFilter) return false;
      if (!q) return true;
      return (
        e.expenseCode.toLowerCase().includes(q) ||
        e.subCategory.toLowerCase().includes(q) ||
        (e.vehicleReg || '').toLowerCase().includes(q) ||
        (e.vendorName || '').toLowerCase().includes(q) ||
        (e.description || '').toLowerCase().includes(q)
      );
    });
  }, [periodExpenses, search, catFilter, vehicleFilter]);

  const pageSize = 12;
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Vehicle &amp; Business Expenses / खर्च
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Total for {periodLabel}: <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{formatINR(breakdown.total)}</span>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => exportExpenseStatementPDF({ settings, periodLabel, expenses: filtered })}
            disabled={filtered.length === 0}
            className={secondaryBtnCls}
          >
            <Download className="w-4 h-4" />
            Export PDF
          </button>
          <button onClick={() => { setEditing(null); setFormOpen(true); }} className={primaryBtnCls}>
            <Plus className="w-4 h-4" />
            Add Expense
          </button>
        </div>
      </div>

      {/* Expense Category Breakdown Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          ['CNG', breakdown.cng],
          ['Petrol', breakdown.petrol],
          ['Diesel', breakdown.diesel],
          ['Servicing', breakdown.servicing],
          ['Repairs', breakdown.repair],
          ['Other Veh.', breakdown.other],
          ['Business', breakdown.business],
        ].map(([label, amt]) => (
          <div key={String(label)} className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
            <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {formatINR(Number(amt))}
            </p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search vehicle, vendor, category..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <select
            value={vehicleFilter}
            onChange={(e) => { setVehicleFilter(e.target.value); setPage(1); }}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Vehicles &amp; Business</option>
            <option value="business">Business Expenses Only</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.regNumber}</option>)}
          </select>
          <select
            value={catFilter}
            onChange={(e) => { setCatFilter(e.target.value as typeof catFilter); setPage(1); }}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Categories</option>
            <option value="fuel">Fuel</option>
            <option value="maintenance">Maintenance</option>
            <option value="other">Other Vehicle</option>
            <option value="business">Business Overhead</option>
          </select>
        </div>
        <DateRangeBar value={dateFilter} onChange={(next) => { onDateFilterChange(next); setPage(1); }} />
      </div>

      {expenses.length === 0 ? (
        <EmptyState
          icon={Fuel}
          title="No expenses recorded yet"
          description="Log CNG, petrol, diesel, servicing, repair, toll, insurance, and business overhead expenses to compute accurate net profit."
          actionLabel="Add First Expense"
          onAction={() => { setEditing(null); setFormOpen(true); }}
        />
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                  <th className="px-4 py-3">ID / Date</th>
                  <th className="px-4 py-3">Vehicle / Scope</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Vendor / Details</th>
                  <th className="px-4 py-3 text-right">Qty × Rate</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageItems.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="font-mono text-xs font-semibold">{e.expenseCode}</span>
                      {e.isDemo && <DemoLabel />}
                      <span className="block font-mono text-[11px] text-slate-400 tabular-nums">{formatDateDDMMYYYY(e.expenseDate)}</span>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {e.scope === 'business' ? (
                        <span className="font-sans text-slate-500">Business</span>
                      ) : (
                        e.vehicleReg || '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{e.subCategory}</span>
                      <span className="block text-[11px] text-slate-400 capitalize">{e.category}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 max-w-[220px]">
                      <span className="truncate block">{[e.vendorName, e.description].filter(Boolean).join(' · ') || '—'}</span>
                      {e.receiptRef && <span className="block font-mono text-[11px] text-slate-400">Bill: {e.receiptRef}</span>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-500">
                      {e.fuelQuantity && e.unitPrice ? `${e.fuelQuantity} × ₹${e.unitPrice}` : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs">{e.paymentMethod}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold text-amber-700 dark:text-amber-400">
                      {formatINR(e.totalAmount)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button title="Edit" onClick={() => { setEditing(e); setFormOpen(true); }} className="p-1.5 text-slate-500 hover:text-[#0F2942] dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer">
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button title="Delete" onClick={() => setDeleteTarget(e)} className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-md cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {pageItems.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-400">No expenses match your filters for {periodLabel}.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalItems={filtered.length} pageSize={pageSize} onPageChange={setPage} />
        </div>
      )}

      <ExpenseFormModal
        open={formOpen}
        expense={editing}
        vehicles={vehicles}
        existingCount={expenses.length}
        onClose={() => { setFormOpen(false); setEditing(null); }}
        onSaved={async () => {
          setFormOpen(false);
          setEditing(null);
          await onRefresh();
          notify('Expense saved successfully.');
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Expense"
        message={`Delete ${deleteTarget?.subCategory} expense (${formatINR(deleteTarget?.totalAmount || 0)})? Monthly reports will update immediately.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteExpense(deleteTarget);
          setDeleteTarget(null);
          await onRefresh();
          notify('Expense deleted.');
        }}
      />
    </div>
  );
}

function ExpenseFormModal({
  open,
  expense,
  vehicles,
  existingCount,
  onClose,
  onSaved,
}: {
  open: boolean;
  expense: Expense | null;
  vehicles: Vehicle[];
  existingCount: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [expenseDate, setExpenseDate] = useState(todayISO());
  const [scope, setScope] = useState<ExpenseScope>('vehicle');
  const [vehicleId, setVehicleId] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('fuel');
  const [subCategory, setSubCategory] = useState('CNG');
  const [description, setDescription] = useState('');
  const [fuelQuantity, setFuelQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [vendorName, setVendorName] = useState('');
  const [receiptRef, setReceiptRef] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (open) {
      setExpenseDate(expense?.expenseDate || todayISO());
      setScope(expense?.scope || 'vehicle');
      setVehicleId(expense?.vehicleId || vehicles[0]?.id || '');
      const cat = expense?.category || 'fuel';
      setCategory(cat);
      setSubCategory(expense?.subCategory || EXPENSE_SUBCATEGORIES[cat][0]);
      setDescription(expense?.description || '');
      setFuelQuantity(expense?.fuelQuantity ? String(expense.fuelQuantity) : '');
      setUnitPrice(expense?.unitPrice ? String(expense.unitPrice) : '');
      setTotalAmount(expense ? String(expense.totalAmount) : '');
      setPaymentMethod(expense?.paymentMethod || 'Cash');
      setVendorName(expense?.vendorName || '');
      setReceiptRef(expense?.receiptRef || '');
      setNotes(expense?.notes || '');
      setErr('');
    }
  }, [open, expense, vehicles]);

  const recalcFuel = (qStr: string, pStr: string) => {
    const q = Number(qStr);
    const p = Number(pStr);
    if (q > 0 && p > 0) {
      setTotalAmount(String(roundMoney(q * p)));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const total = Number(totalAmount || 0);
    if (total < 0) { setErr('Expense amount cannot be negative.'); return; }
    if (total === 0) { setErr('Please enter an expense amount greater than 0.'); return; }
    if (scope === 'vehicle' && !vehicleId && vehicles.length > 0) {
      setErr('Please select a vehicle for vehicle expenses.');
      return;
    }

    setSaving(true);
    setErr('');
    try {
      const veh = scope === 'vehicle' ? vehicles.find((v) => v.id === vehicleId) : undefined;
      await saveExpense(
        {
          id: expense?.id,
          expenseCode: expense?.expenseCode,
          expenseDate,
          scope,
          vehicleId: veh?.id || '',
          vehicleReg: veh?.regNumber || '',
          category,
          subCategory,
          description,
          fuelQuantity: Number(fuelQuantity || 0),
          unitPrice: Number(unitPrice || 0),
          totalAmount: total,
          paymentMethod,
          vendorName,
          receiptRef,
          notes,
          isDemo: expense?.isDemo || false,
        },
        existingCount,
      );
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save expense.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={expense ? `Edit Expense (${expense.expenseCode})` : 'Add Vehicle / Business Expense'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">{err}</p>}

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Expense Date *</label>
            <input type="date" className={inputCls} value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} required />
          </div>
          <div>
            <label className={labelCls}>Expense Scope</label>
            <select
              className={inputCls}
              value={scope}
              onChange={(e) => {
                const nextScope = e.target.value as ExpenseScope;
                setScope(nextScope);
                if (nextScope === 'business') {
                  setCategory('business');
                  setSubCategory(EXPENSE_SUBCATEGORIES.business[0]);
                } else {
                  setCategory('fuel');
                  setSubCategory(EXPENSE_SUBCATEGORIES.fuel[0]);
                }
              }}
            >
              <option value="vehicle">Vehicle Expense</option>
              <option value="business">General Business Expense</option>
            </select>
          </div>

          {scope === 'vehicle' && (
            <div>
              <label className={labelCls}>Vehicle *</label>
              <select className={inputCls} value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} required={vehicles.length > 0}>
                {vehicles.length === 0 && <option value="">Add a vehicle first</option>}
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.regNumber} · {v.model}</option>)}
              </select>
            </div>
          )}

          <div>
            <label className={labelCls}>Category</label>
            <select
              className={inputCls}
              value={category}
              onChange={(e) => {
                const nextCat = e.target.value as ExpenseCategory;
                setCategory(nextCat);
                setSubCategory(EXPENSE_SUBCATEGORIES[nextCat][0]);
              }}
            >
              {scope === 'vehicle' ? (
                <>
                  <option value="fuel">Fuel Expenses</option>
                  <option value="maintenance">Maintenance &amp; Repair</option>
                  <option value="other">Other Vehicle Expenses</option>
                </>
              ) : (
                <option value="business">Business Overhead</option>
              )}
            </select>
          </div>

          <div>
            <label className={labelCls}>Expense Type *</label>
            <select className={inputCls} value={subCategory} onChange={(e) => setSubCategory(e.target.value)}>
              {EXPENSE_SUBCATEGORIES[category].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          <div>
            <label className={labelCls}>Payment Method</label>
            <select className={inputCls} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        </div>

        {category === 'fuel' && (
          <div className="grid sm:grid-cols-2 gap-4 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div>
              <label className={labelCls}>Fuel Quantity (kg / litre)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                className={`${inputCls} font-mono`}
                value={fuelQuantity}
                onChange={(e) => { setFuelQuantity(e.target.value); recalcFuel(e.target.value, unitPrice); }}
                placeholder="Optional"
              />
            </div>
            <div>
              <label className={labelCls}>Rate Per Unit (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                className={`${inputCls} font-mono`}
                value={unitPrice}
                onChange={(e) => { setUnitPrice(e.target.value); recalcFuel(fuelQuantity, e.target.value); }}
                placeholder="Optional"
              />
            </div>
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Total Amount (₹) *</label>
            <input type="number" min="0.01" step="0.01" className={`${inputCls} font-mono font-semibold`} value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} required placeholder="Auto-calculated or enter manually" />
          </div>
          <div>
            <label className={labelCls}>Vendor / Fuel Station</label>
            <input className={inputCls} value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="e.g. IGL Station, Maruti Service" />
          </div>
          <div>
            <label className={labelCls}>Description</label>
            <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short note about expense" />
          </div>
          <div>
            <label className={labelCls}>Bill / Receipt No.</label>
            <input className={`${inputCls} font-mono`} value={receiptRef} onChange={(e) => setReceiptRef(e.target.value)} placeholder="Optional bill reference" />
          </div>
        </div>

        <div>
          <label className={labelCls}>Notes</label>
          <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtnCls}>{saving ? 'Saving...' : 'Save Expense'}</button>
        </div>
      </form>
    </Modal>
  );
}
