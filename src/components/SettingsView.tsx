import React, { useRef, useState } from 'react';
import {
  Cloud,
  Database,
  Download,
  ExternalLink,
  History,
  Save,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { AllERPData, exportDatabaseBackup, loadDemoData, removeAllDemoData, restoreDatabaseBackup, saveBusinessSettings } from '@/src/lib/dataService';
import { BusinessSettings } from '@/src/types/erp';
import { formatINR, formatTimestampDDMMYYYY } from '@/src/lib/format';
import {
  ConfirmDialog,
  LogoMark,
  dangerBtnCls,
  inputCls,
  labelCls,
  primaryBtnCls,
  secondaryBtnCls,
} from './ui/SharedUI';

export function SettingsView({
  data,
  adminEmail,
  adminName,
  onRefresh,
  notify,
  onOpenWorkspace,
}: {
  data: AllERPData;
  adminEmail: string;
  adminName: string;
  onRefresh: () => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error') => void;
  onOpenWorkspace?: () => void;
}) {
  const [form, setForm] = useState<BusinessSettings>(data.settings);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmRemoveDemo, setConfirmRemoveDemo] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setForm(data.settings);
  }, [data.settings]);

  const demoCount =
    data.vehicles.filter((x) => x.isDemo).length +
    data.drivers.filter((x) => x.isDemo).length +
    data.customers.filter((x) => x.isDemo).length +
    data.trips.filter((x) => x.isDemo).length +
    data.payments.filter((x) => x.isDemo).length +
    data.expenses.filter((x) => x.isDemo).length;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveBusinessSettings(form);
      await onRefresh();
      notify('Business settings saved.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const count = await restoreDatabaseBackup(text);
      await onRefresh();
      notify(`Restored ${count} record(s) from backup.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Backup restore failed.', 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
          Business Settings &amp; Security
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage Tripurari Travels branding, invoice defaults, backups, and administrator account details.
        </p>
      </div>

      {/* Business Profile Form */}
      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="flex items-center gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <LogoMark size={52} url={form.logoUrl} />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {form.businessName || 'Tripurari Travels'}
            </h2>
            <p className="text-xs text-slate-500">Currency: INR (₹) · Date Format: DD-MM-YYYY</p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Business Name *</label>
            <input className={inputCls} value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} required />
          </div>
          <div>
            <label className={labelCls}>Tagline</label>
            <input className={inputCls} value={form.tagline || ''} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Contact Phone</label>
            <input className={`${inputCls} font-mono`} value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 ..." />
          </div>
          <div>
            <label className={labelCls}>Business Email</label>
            <input type="email" className={inputCls} value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>GST Number (Optional)</label>
            <input className={`${inputCls} font-mono uppercase`} value={form.gstNumber || ''} onChange={(e) => setForm({ ...form, gstNumber: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Financial Year</label>
            <input className={`${inputCls} font-mono`} value={form.financialYear || '2026-27'} onChange={(e) => setForm({ ...form, financialYear: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Invoice Prefix</label>
            <input className={`${inputCls} font-mono uppercase`} value={form.invoicePrefix || 'TT-INV'} onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Business Logo URL</label>
            <input className={inputCls} value={form.logoUrl || ''} onChange={(e) => setForm({ ...form, logoUrl: e.target.value })} placeholder="/src/assets/images/..." />
          </div>
        </div>

        <div>
          <label className={labelCls}>Office / Depot Address</label>
          <textarea className={inputCls} rows={2} value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Bank / UPI Details (Shown on Invoices)</label>
            <textarea className={inputCls} rows={2} value={form.bankDetails || ''} onChange={(e) => setForm({ ...form, bankDetails: e.target.value })} placeholder="UPI ID, Bank Name, Account No, IFSC" />
          </div>
          <div>
            <label className={labelCls}>Invoice Footer Note</label>
            <textarea className={inputCls} rows={2} value={form.invoiceFooter || ''} onChange={(e) => setForm({ ...form, invoiceFooter: e.target.value })} />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={primaryBtnCls}>
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Google Docs & Sheets Shortcut Card */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0F2942] dark:text-amber-400 flex items-center justify-center shrink-0">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Google Docs &amp; Google Sheets Sync
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {data.settings.googleSheetId
                ? `Master Sheet linked${data.settings.googleAutoSync ? ' (Auto-Sync ON)' : ''}`
                : 'No Master Sheet linked yet'}
              {' · '}
              {data.settings.googleSummaryDocId ? 'Business Doc linked' : 'No Business Doc linked yet'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {data.settings.googleSheetUrl && (
            <a href={data.settings.googleSheetUrl} target="_blank" rel="noreferrer" className={`${secondaryBtnCls} text-xs`}>
              Open Sheet <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {data.settings.googleSummaryDocUrl && (
            <a href={data.settings.googleSummaryDocUrl} target="_blank" rel="noreferrer" className={`${secondaryBtnCls} text-xs`}>
              Open Doc <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {onOpenWorkspace && (
            <button type="button" onClick={onOpenWorkspace} className={`${primaryBtnCls} text-xs`}>
              Manage Sync
            </button>
          )}
        </div>
      </div>

      {/* Admin Security & Backup */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
            <h3 className="text-base font-semibold">Administrator Profile &amp; Security</h3>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Admin Name</span>
              <span className="font-medium">{adminName}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Admin Email</span>
              <span className="font-mono font-medium">{adminEmail}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Authentication Provider</span>
              <span className="font-medium">Google Sign-In (Single Admin)</span>
            </div>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Your ERP login is secured via Google Authentication. To change your password or enable 2-Step Verification, update your Google Account security settings directly.
          </p>
          <a
            href="https://myaccount.google.com/security"
            target="_blank"
            rel="noreferrer"
            className={`${secondaryBtnCls} text-xs`}
          >
            Manage Google Password &amp; Security
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
            <h3 className="text-base font-semibold">Database Backup &amp; Demo Data</h3>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Download a complete JSON snapshot of all vehicles, drivers, customers, trips, payments, expenses, and duty records for safekeeping.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button onClick={() => exportDatabaseBackup(data)} className={secondaryBtnCls}>
              <Download className="w-4 h-4" />
              Download Backup JSON
            </button>
            <input ref={fileRef} type="file" accept=".json" onChange={handleRestore} className="hidden" />
            <button disabled={busy} onClick={() => fileRef.current?.click()} className={secondaryBtnCls}>
              <Upload className="w-4 h-4" />
              {busy ? 'Restoring...' : 'Restore Backup'}
            </button>
          </div>
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Sample Testing Records ({demoCount} demo record(s) currently in database)
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await loadDemoData();
                    await onRefresh();
                    notify('DEMO DATA loaded successfully.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className={secondaryBtnCls}
              >
                Load Demo Data
              </button>
              {demoCount > 0 && (
                <button disabled={busy} onClick={() => setConfirmRemoveDemo(true)} className={dangerBtnCls}>
                  <Trash2 className="w-4 h-4" />
                  Remove All Demo Data
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Audit History */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold">Recent Financial &amp; Operational Audit History</h3>
        </div>
        <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Module</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Summary</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.auditLogs.slice(0, 50).map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2 font-mono tabular-nums text-slate-500 whitespace-nowrap">{formatTimestampDDMMYYYY(log.createdAt)}</td>
                  <td className="px-4 py-2 capitalize">{log.entityType}</td>
                  <td className="px-4 py-2 capitalize font-medium">{log.action}</td>
                  <td className="px-4 py-2 text-slate-700 dark:text-slate-300">{log.summary}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{log.amount ? formatINR(log.amount) : '—'}</td>
                </tr>
              ))}
              {data.auditLogs.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">No audit entries logged yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRemoveDemo}
        title="Remove All Demo Data"
        message="This will permanently delete all records tagged as DEMO DATA without affecting any of your real business records."
        confirmLabel="Remove Demo Data"
        destructive
        onCancel={() => setConfirmRemoveDemo(false)}
        onConfirm={async () => {
          setConfirmRemoveDemo(false);
          setBusy(true);
          try {
            const count = await removeAllDemoData();
            await onRefresh();
            notify(`Removed ${count} DEMO DATA record(s).`);
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
