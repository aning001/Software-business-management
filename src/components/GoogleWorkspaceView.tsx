import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Cloud,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Link2,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import { AllERPData, saveGoogleWorkspaceSettings } from '@/src/lib/dataService';
import { DateRangeFilter, NavSection } from '@/src/types/erp';
import {
  DriveFileSummary,
  GoogleAuthExpiredError,
  ensureErpFolders,
  listAppDriveFiles,
  saveMonthlyReportToGoogleDoc,
  syncAllDataToGoogleSheets,
  syncBusinessSummaryDoc,
  verifyExistingDocument,
  verifyExistingSpreadsheet,
} from '@/src/lib/googleWorkspace';
import {
  formatDateDDMMYYYY,
  formatRangeLabel,
  getActiveRangeBounds,
} from '@/src/lib/format';
import {
  ConfirmDialog,
  DateRangeBar,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
} from './ui/SharedUI';

type PendingAction =
  | null
  | { kind: 'sync_sheet' }
  | { kind: 'sync_doc' }
  | { kind: 'monthly_doc' }
  | { kind: 'enable_autosync' }
  | { kind: 'disable_autosync' }
  | { kind: 'unlink_sheet' }
  | { kind: 'unlink_doc' };

export function GoogleWorkspaceView({
  data,
  dateFilter,
  onDateFilterChange,
  googleToken,
  onConnectGoogle,
  onDisconnectGoogle,
  isConnecting,
  onRefresh,
  onNavigate,
  notify,
}: {
  data: AllERPData;
  dateFilter: DateRangeFilter;
  onDateFilterChange: (next: DateRangeFilter) => void;
  googleToken: string | null;
  onConnectGoogle: () => Promise<string | null>;
  onDisconnectGoogle: () => void;
  isConnecting: boolean;
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
  notify: (msg: string, tone?: 'success' | 'error') => void;
}) {
  const s = data.settings;
  const periodLabel = formatRangeLabel(dateFilter);
  const { startDate, endDate } = getActiveRangeBounds(dateFilter);

  const [busy, setBusy] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [files, setFiles] = useState<DriveFileSummary[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);

  const [linkSheetInput, setLinkSheetInput] = useState('');
  const [linkDocInput, setLinkDocInput] = useState('');

  const demoCount =
    data.vehicles.filter((x) => x.isDemo).length +
    data.drivers.filter((x) => x.isDemo).length +
    data.customers.filter((x) => x.isDemo).length +
    data.trips.filter((x) => x.isDemo).length +
    data.payments.filter((x) => x.isDemo).length +
    data.expenses.filter((x) => x.isDemo).length;

  const loadDriveFiles = useCallback(async () => {
    if (!googleToken) {
      setFiles([]);
      setFilesError(null);
      return;
    }
    setFilesLoading(true);
    setFilesError(null);
    try {
      const list = await listAppDriveFiles(googleToken, s.googleFolderId);
      setFiles(list);
    } catch (err) {
      if (err instanceof GoogleAuthExpiredError) {
        setFilesError('Google Drive session expired. Please reconnect to refresh your files.');
      } else {
        setFilesError(err instanceof Error ? err.message : 'Could not load Drive files.');
      }
    } finally {
      setFilesLoading(false);
    }
  }, [googleToken, s.googleFolderId]);

  useEffect(() => {
    loadDriveFiles();
  }, [loadDriveFiles]);

  const requireToken = async (): Promise<string | null> => {
    if (googleToken) return googleToken;
    return onConnectGoogle();
  };

  const executeSheetSync = async () => {
    setBusy('sheet');
    try {
      const token = await requireToken();
      if (!token) return;
      const folders = await ensureErpFolders(token, s.businessName || 'Tripurari Travels', s.googleFolderId);
      const result = await syncAllDataToGoogleSheets({
        token,
        data,
        dateFilter,
        existingSheetId: s.googleSheetId || undefined,
        folderId: folders.rootId,
      });
      await saveGoogleWorkspaceSettings(
        s,
        {
          googleFolderId: folders.rootId,
          googleFolderUrl: folders.rootUrl,
          googleSheetId: result.spreadsheetId,
          googleSheetUrl: result.spreadsheetUrl,
          googleLastSyncedAt: new Date().toISOString(),
        },
        `Synced ${result.totalRows} rows across ${result.tabCount} tabs to Google Sheets`,
      );
      await onRefresh();
      await loadDriveFiles();
      notify(`Synced ${result.tabCount} tabs (${result.totalRows} rows) to Google Sheets.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google Sheets sync failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const executeSummaryDocSync = async () => {
    setBusy('doc');
    try {
      const token = await requireToken();
      if (!token) return;
      const folders = await ensureErpFolders(token, s.businessName || 'Tripurari Travels', s.googleFolderId);
      const docRes = await syncBusinessSummaryDoc({
        token,
        data,
        dateFilter,
        existingDocId: s.googleSummaryDocId || undefined,
        folderId: folders.rootId,
      });
      await saveGoogleWorkspaceSettings(
        s,
        {
          googleFolderId: folders.rootId,
          googleFolderUrl: folders.rootUrl,
          googleSummaryDocId: docRes.documentId,
          googleSummaryDocUrl: docRes.documentUrl,
          googleLastSyncedAt: new Date().toISOString(),
        },
        `Updated Business Register in Google Docs (${docRes.title})`,
      );
      await onRefresh();
      await loadDriveFiles();
      notify('Business Register saved to Google Docs.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google Docs sync failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const executeMonthlyReportDoc = async () => {
    setBusy('monthly');
    try {
      const token = await requireToken();
      if (!token) return;
      const folders = await ensureErpFolders(token, s.businessName || 'Tripurari Travels', s.googleFolderId);
      const docRes = await saveMonthlyReportToGoogleDoc({
        token,
        settings: s,
        periodLabel,
        startDate,
        endDate,
        vehicles: data.vehicles,
        drivers: data.drivers,
        trips: data.trips,
        payments: data.payments,
        expenses: data.expenses,
        dutyRecords: data.dutyRecords,
        folderId: folders.reportsFolderId,
      });
      await saveGoogleWorkspaceSettings(
        s,
        {
          googleFolderId: folders.rootId,
          googleFolderUrl: folders.rootUrl,
          googleLastSyncedAt: new Date().toISOString(),
        },
        `Created Monthly Report Google Doc (${periodLabel})`,
      );
      await onRefresh();
      await loadDriveFiles();
      notify(`Monthly Report (${periodLabel}) saved to Google Docs.`);
      if (docRes.documentUrl) {
        // Show clickable link via toast & Recent Files list (avoid window.open inside iframe)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create monthly Google Doc.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleLinkSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkSheetInput.trim()) return;
    setBusy('link_sheet');
    try {
      const token = await requireToken();
      if (!token) return;
      const meta = await verifyExistingSpreadsheet(token, linkSheetInput);
      await saveGoogleWorkspaceSettings(
        s,
        { googleSheetId: meta.id, googleSheetUrl: meta.url },
        `Linked existing Google Sheet: ${meta.title}`,
      );
      setLinkSheetInput('');
      await onRefresh();
      notify(`Linked Google Sheet: ${meta.title}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not link spreadsheet.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleLinkDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkDocInput.trim()) return;
    setBusy('link_doc');
    try {
      const token = await requireToken();
      if (!token) return;
      const meta = await verifyExistingDocument(token, linkDocInput);
      await saveGoogleWorkspaceSettings(
        s,
        { googleSummaryDocId: meta.id, googleSummaryDocUrl: meta.url },
        `Linked existing Google Doc: ${meta.title}`,
      );
      setLinkDocInput('');
      await onRefresh();
      notify(`Linked Google Doc: ${meta.title}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not link document.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmAction = async () => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;

    if (action.kind === 'sync_sheet') {
      await executeSheetSync();
    } else if (action.kind === 'sync_doc') {
      await executeSummaryDocSync();
    } else if (action.kind === 'monthly_doc') {
      await executeMonthlyReportDoc();
    } else if (action.kind === 'enable_autosync') {
      await saveGoogleWorkspaceSettings(s, { googleAutoSync: true }, 'Enabled automatic Google Sheets sync on save');
      await onRefresh();
      notify('Auto-sync to Google Sheets enabled.');
    } else if (action.kind === 'disable_autosync') {
      await saveGoogleWorkspaceSettings(s, { googleAutoSync: false }, 'Disabled automatic Google Sheets sync');
      await onRefresh();
      notify('Auto-sync turned off. You can sync manually anytime.');
    } else if (action.kind === 'unlink_sheet') {
      await saveGoogleWorkspaceSettings(
        s,
        { googleSheetId: '', googleSheetUrl: '', googleAutoSync: false },
        'Unlinked Master Google Sheet',
      );
      await onRefresh();
      notify('Google Sheet unlinked. Existing file remains safe in Drive.');
    } else if (action.kind === 'unlink_doc') {
      await saveGoogleWorkspaceSettings(
        s,
        { googleSummaryDocId: '', googleSummaryDocUrl: '' },
        'Unlinked Master Google Doc',
      );
      await onRefresh();
      notify('Google Doc unlinked. Existing file remains safe in Drive.');
    }
  };

  const readinessChecks = [
    {
      label: 'Business profile configured (Phone & Address)',
      done: Boolean(s.businessName && s.phone && s.address),
      action: () => onNavigate('settings'),
      actionLabel: 'Settings',
    },
    {
      label: 'Demo / sample data cleared for real business use',
      done: demoCount === 0,
      action: () => onNavigate('settings'),
      actionLabel: demoCount > 0 ? `Clear ${demoCount}` : undefined,
    },
    {
      label: 'Google Sheets Master ERP Ledger connected',
      done: Boolean(s.googleSheetId),
    },
    {
      label: 'Google Docs Business Register connected',
      done: Boolean(s.googleSummaryDocId),
    },
    {
      label: 'Auto-sync enabled for real-time Google Sheets updates',
      done: Boolean(s.googleAutoSync && s.googleSheetId),
    },
  ];
  const readyCount = readinessChecks.filter((c) => c.done).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Google Docs &amp; Sheets Sync
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Save invoices, receipts, and business reports in Google Docs, and keep all fleet, driver, customer, trip, payment, and expense tables synced in Google Sheets.
          </p>
        </div>
        <DateRangeBar value={dateFilter} onChange={onDateFilterChange} />
      </div>

      {/* Connection Banner */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
              googleToken
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Cloud className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {googleToken ? 'Connected to Google Drive, Docs & Sheets' : 'Connect Google Drive, Docs & Sheets'}
              </h2>
              <span
                className={`text-xs font-medium ${
                  googleToken
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {googleToken ? '· Active Session' : '· Reconnect Required'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed max-w-2xl">
              {googleToken
                ? `Files are organized inside your "${s.businessName || 'Tripurari Travels'} ERP" folder in Google Drive.${s.googleLastSyncedAt ? ` Last synced: ${formatDateDDMMYYYY(s.googleLastSyncedAt.slice(0, 10))} ${new Date(s.googleLastSyncedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}.` : ''}`
                : 'Connect with your Google Admin account to create and update your Master Google Sheet ledger, Business Register Google Doc, trip invoices, payment receipts, and monthly reports directly in your Drive.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          {s.googleFolderUrl && (
            <a
              href={s.googleFolderUrl}
              target="_blank"
              rel="noreferrer"
              className={secondaryBtnCls}
            >
              <FolderOpen className="w-4 h-4" />
              Open Drive Folder
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {googleToken ? (
            <button onClick={onDisconnectGoogle} className={secondaryBtnCls}>
              <Unlink className="w-4 h-4" />
              Disconnect Session
            </button>
          ) : (
            <button
              onClick={() => onConnectGoogle()}
              disabled={isConnecting}
              className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer shadow-sm disabled:opacity-60"
            >
              <GoogleGIcon />
              {isConnecting ? 'Connecting...' : 'Sign in with Google'}
            </button>
          )}
        </div>
      </div>

      {/* Primary Sync Cards: Google Sheets & Google Docs */}
      <div className="grid lg:grid-cols-2 gap-5">
        {/* Google Sheets Card */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Google Sheets — Master ERP Ledger
                  </h3>
                  <p className="text-xs text-slate-500">
                    9 live tabs: Summary, Vehicles, Drivers, Duty, Customers, Trips, Payments, Expenses, Monthly
                  </p>
                </div>
              </div>
            </div>

            {s.googleSheetId ? (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Linked Sheet ID</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                    {s.googleSheetId}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                  <a
                    href={s.googleSheetUrl || `https://docs.google.com/spreadsheets/d/${s.googleSheetId}/edit`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    Open in Google Sheets <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    onClick={() => setPendingAction({ kind: 'unlink_sheet' })}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    Unlink
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 bg-slate-50 dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg p-3.5">
                No Master Google Sheet linked yet. Click <strong>Create &amp; Sync Sheet</strong> to generate a fully formatted workbook in your Google Drive, or paste an existing Sheet URL below.
              </p>
            )}

            {/* Auto-sync toggle */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Auto-sync on record save
                </p>
                <p className="text-[11px] text-slate-500">
                  Automatically updates the Master Google Sheet whenever you save a trip, payment, expense, vehicle, driver, or customer.
                </p>
              </div>
              <button
                type="button"
                disabled={!s.googleSheetId}
                onClick={() =>
                  setPendingAction({
                    kind: s.googleAutoSync ? 'disable_autosync' : 'enable_autosync',
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors shrink-0 cursor-pointer disabled:opacity-40 ${
                  s.googleAutoSync
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                {s.googleAutoSync ? 'Auto-Sync: ON' : 'Auto-Sync: OFF'}
              </button>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              disabled={Boolean(busy)}
              onClick={() => setPendingAction({ kind: 'sync_sheet' })}
              className={`${primaryBtnCls} w-full`}
            >
              <RefreshCw className={`w-4 h-4 ${busy === 'sheet' ? 'animate-spin' : ''}`} />
              {busy === 'sheet'
                ? 'Syncing all 9 tabs...'
                : s.googleSheetId
                  ? 'Sync All Data to Google Sheet Now'
                  : 'Create & Sync Master Google Sheet'}
            </button>

            <form onSubmit={handleLinkSheet} className="flex gap-2">
              <input
                value={linkSheetInput}
                onChange={(e) => setLinkSheetInput(e.target.value)}
                placeholder="Paste existing Google Sheet URL or ID..."
                className={`${inputCls} text-xs`}
              />
              <button type="submit" disabled={Boolean(busy) || !linkSheetInput.trim()} className={secondaryBtnCls}>
                <Link2 className="w-4 h-4" />
                Link
              </button>
            </form>
          </div>
        </div>

        {/* Google Docs Card */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Google Docs — Business Register &amp; Documents
                </h3>
                <p className="text-xs text-slate-500">
                  Company profile, P&amp;L summary, invoices, payment receipts &amp; monthly report docs
                </p>
              </div>
            </div>

            {s.googleSummaryDocId ? (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Linked Business Doc ID</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                    {s.googleSummaryDocId}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                  <a
                    href={s.googleSummaryDocUrl || `https://docs.google.com/document/d/${s.googleSummaryDocId}/edit`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    Open in Google Docs <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    onClick={() => setPendingAction({ kind: 'unlink_doc' })}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    Unlink
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 bg-slate-50 dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg p-3.5">
                No Business Register Google Doc linked yet. Create one to keep a formatted living record of your profile, fleet roster, driver attendance, and pending balances.
              </p>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Tip: You can also save individual <strong>Trip Invoices</strong> from the Trips page and <strong>Payment Receipts</strong> from the Payments page directly into Google Docs inside your Drive folder.
            </p>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="grid sm:grid-cols-2 gap-2.5">
              <button
                disabled={Boolean(busy)}
                onClick={() => setPendingAction({ kind: 'sync_doc' })}
                className={primaryBtnCls}
              >
                <FileText className="w-4 h-4" />
                {busy === 'doc'
                  ? 'Saving Doc...'
                  : s.googleSummaryDocId
                    ? 'Update Business Doc'
                    : 'Create Business Doc'}
              </button>
              <button
                disabled={Boolean(busy)}
                onClick={() => setPendingAction({ kind: 'monthly_doc' })}
                className={secondaryBtnCls}
              >
                <FileText className="w-4 h-4" />
                {busy === 'monthly' ? 'Creating...' : `Save ${periodLabel} Report`}
              </button>
            </div>

            <form onSubmit={handleLinkDoc} className="flex gap-2">
              <input
                value={linkDocInput}
                onChange={(e) => setLinkDocInput(e.target.value)}
                placeholder="Paste existing Google Doc URL or ID..."
                className={`${inputCls} text-xs`}
              />
              <button type="submit" disabled={Boolean(busy) || !linkDocInput.trim()} className={secondaryBtnCls}>
                <Link2 className="w-4 h-4" />
                Link
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Real-Business Readiness Checklist + Recent Google Drive Files */}
      <div className="grid lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Real-Business Go-Live Checklist
              </h3>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
              {readyCount}/{readinessChecks.length}
            </span>
          </div>

          <div className="space-y-2.5">
            {readinessChecks.map((item, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2.5 text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0"
              >
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  {item.done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                  )}
                  <span className={item.done ? '' : 'text-slate-600 dark:text-slate-400'}>{item.label}</span>
                </span>
                {item.action && item.actionLabel && !item.done && (
                  <button
                    onClick={item.action}
                    className="text-[11px] font-medium text-[#0F2942] dark:text-amber-400 hover:underline shrink-0 cursor-pointer"
                  >
                    {item.actionLabel}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-3 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Google Docs &amp; Sheets Files
              </h3>
              <p className="text-[11px] text-slate-500">Live files managed by Tripurari Travels ERP in Drive</p>
            </div>
            {googleToken && (
              <button
                onClick={loadDriveFiles}
                disabled={filesLoading}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${filesLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
          </div>

          {!googleToken ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Connect Google Drive above to browse your synced Docs and Sheets.
            </div>
          ) : filesError ? (
            <div className="p-6 text-center space-y-2.5">
              <p className="text-xs text-red-600 dark:text-red-400">{filesError}</p>
              <button onClick={() => onConnectGoogle()} className={secondaryBtnCls}>
                Reconnect Google Drive
              </button>
            </div>
          ) : filesLoading ? (
            <div className="p-6 space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-9 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : files.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No Google Docs or Sheets created yet. Use the buttons above to create your first Master Sheet or Business Doc.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[300px]">
              {files.map((f) => {
                const isSheet = f.mimeType.includes('spreadsheet');
                return (
                  <a
                    key={f.id}
                    href={
                      f.webViewLink ||
                      (isSheet
                        ? `https://docs.google.com/spreadsheets/d/${f.id}/edit`
                        : `https://docs.google.com/document/d/${f.id}/edit`)
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {isSheet ? (
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {f.name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {isSheet ? 'Google Sheet' : 'Google Doc'}
                          {f.modifiedTime ? ` · Updated ${formatDateDDMMYYYY(f.modifiedTime.slice(0, 10))}` : ''}
                        </p>
                      </div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Modal for All Mutating Google Workspace Actions */}
      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction?.kind === 'sync_sheet'
            ? s.googleSheetId
              ? 'Update Master Google Sheet?'
              : 'Create Master Google Sheet?'
            : pendingAction?.kind === 'sync_doc'
              ? s.googleSummaryDocId
                ? 'Update Business Register Google Doc?'
                : 'Create Business Register Google Doc?'
              : pendingAction?.kind === 'monthly_doc'
                ? `Create Monthly Report Google Doc?`
                : pendingAction?.kind === 'enable_autosync'
                  ? 'Enable Auto-Sync to Google Sheets?'
                  : pendingAction?.kind === 'disable_autosync'
                    ? 'Disable Auto-Sync?'
                    : pendingAction?.kind === 'unlink_sheet'
                      ? 'Unlink Master Google Sheet?'
                      : 'Unlink Business Register Google Doc?'
        }
        message={
          pendingAction?.kind === 'sync_sheet'
            ? s.googleSheetId
              ? `This will overwrite all 9 tabs (Dashboard Summary, Vehicles, Drivers, Duty Records, Customers, Trips, Payments, Expenses, Monthly Summary) in your linked Google Sheet with the latest ${data.trips.length} trip(s), ${data.payments.length} payment(s), and ${data.expenses.length} expense(s).`
              : `This will create a new "${s.businessName || 'Tripurari Travels'} — Master ERP Ledger" Google Sheet inside your Drive folder with 9 structured tabs containing your real ERP data.`
            : pendingAction?.kind === 'sync_doc'
              ? s.googleSummaryDocId
                ? `This will replace the contents of your linked Business Register Google Doc with the latest profile, fleet, driver attendance, and pending balance snapshot for ${periodLabel}.`
                : `This will create a formatted "${s.businessName || 'Tripurari Travels'} — Business Register & Summary" Google Doc inside your Drive folder.`
              : pendingAction?.kind === 'monthly_doc'
                ? `This will create a new Google Doc titled "Monthly Report — ${periodLabel} — ${s.businessName || 'Tripurari Travels'}" inside your "Monthly Reports & Docs" Drive folder.`
                : pendingAction?.kind === 'enable_autosync'
                  ? 'Whenever you save a trip, payment, expense, vehicle, driver, duty record, or customer while Google Drive is connected, the linked Master Google Sheet will be updated automatically.'
                  : pendingAction?.kind === 'disable_autosync'
                    ? 'Automatic background updates to Google Sheets will stop. Your existing sheet stays unchanged and you can still sync manually anytime.'
                    : 'This only removes the link from ERP settings. The file itself will NOT be deleted from your Google Drive.'
        }
        confirmLabel={
          pendingAction?.kind === 'unlink_sheet' || pendingAction?.kind === 'unlink_doc'
            ? 'Unlink'
            : pendingAction?.kind === 'disable_autosync'
              ? 'Turn Off'
              : 'Confirm & Proceed'
        }
        onCancel={() => setPendingAction(null)}
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}

export function GoogleGIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}
