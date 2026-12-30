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
import { AllERPData } from './dataService';
import {
  buildBusinessSummary,
  buildDriverReportRows,
  buildVehicleReportRows,
  buildYearlyMonthlySeries,
} from './accounting';
import { clearGoogleAccessToken } from './firebase';
import {
  formatDateDDMMYYYY,
  formatDriverStatus,
  formatINR,
  formatNumberIN,
  formatRangeLabel,
  formatTripStatus,
  formatVehicleStatus,
  getActiveRangeBounds,
  roundMoney,
} from './format';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const DOCS_API = 'https://docs.googleapis.com/v1/documents';

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const DOC_MIME = 'application/vnd.google-apps.document';

export class GoogleAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired. Please reconnect Google Docs & Sheets.') {
    super(message);
    this.name = 'GoogleAuthExpiredError';
  }
}

export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SyncFolderInfo {
  rootId: string;
  rootUrl: string;
  invoicesFolderId: string;
  reportsFolderId: string;
}

export function extractGoogleFileId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  // Match /d/{ID}/ or ?id={ID}
  const slashMatch = trimmed.match(/\/(?:d|folders)\/([a-zA-Z0-9_-]{15,})/);
  if (slashMatch?.[1]) return slashMatch[1];
  const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
  if (queryMatch?.[1]) return queryMatch[1];
  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) return trimmed;
  return '';
}

async function googleFetch<T>(
  url: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    clearGoogleAccessToken();
    throw new GoogleAuthExpiredError();
  }

  if (!res.ok) {
    let detail = '';
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      detail = errBody?.error?.message || '';
    } catch {
      detail = await res.text().catch(() => '');
    }
    throw new Error(detail || `Google API request failed (${res.status}).`);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

// ---------- Google Drive Helpers ----------
async function getDriveFileMeta(
  token: string,
  fileId: string,
): Promise<{ id: string; name: string; mimeType: string; trashed?: boolean; parents?: string[]; webViewLink?: string } | null> {
  if (!fileId) return null;
  try {
    const data = await googleFetch<{
      id: string;
      name: string;
      mimeType: string;
      trashed?: boolean;
      parents?: string[];
      webViewLink?: string;
    }>(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,trashed,parents,webViewLink`,
      token,
    );
    if (data.trashed) return null;
    return data;
  } catch (err) {
    if (err instanceof GoogleAuthExpiredError) throw err;
    return null;
  }
}

async function findChildFolderByName(
  token: string,
  name: string,
  parentId?: string,
): Promise<{ id: string; webViewLink?: string } | null> {
  const escaped = name.replace(/'/g, "\\'");
  const qParts = [`mimeType = '${FOLDER_MIME}'`, `name = '${escaped}'`, 'trashed = false'];
  if (parentId) {
    qParts.push(`'${parentId}' in parents`);
  }
  const q = encodeURIComponent(qParts.join(' and '));
  const res = await googleFetch<{ files?: Array<{ id: string; webViewLink?: string }> }>(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=5`,
    token,
  );
  return res.files?.[0] || null;
}

async function createDriveFolder(
  token: string,
  name: string,
  parentId?: string,
): Promise<{ id: string; webViewLink: string }> {
  const created = await googleFetch<{ id: string; webViewLink?: string }>(
    `${DRIVE_API}/files?fields=id,webViewLink`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        name,
        mimeType: FOLDER_MIME,
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    },
  );
  return {
    id: created.id,
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  };
}

async function moveFileToFolder(token: string, fileId: string, folderId: string): Promise<string | undefined> {
  const meta = await getDriveFileMeta(token, fileId);
  if (!meta) return undefined;
  const currentParents = meta.parents || [];
  if (currentParents.includes(folderId)) return meta.webViewLink;
  const params = new URLSearchParams({
    addParents: folderId,
    fields: 'id,webViewLink',
  });
  if (currentParents.length > 0) {
    params.set('removeParents', currentParents.join(','));
  }
  const updated = await googleFetch<{ id: string; webViewLink?: string }>(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    token,
    { method: 'PATCH', body: JSON.stringify({}) },
  );
  return updated.webViewLink;
}

export async function ensureErpFolders(
  token: string,
  businessName: string,
  existingRootId?: string,
): Promise<SyncFolderInfo> {
  const rootName = `${businessName || 'Tripurari Travels'} ERP`;
  let root: { id: string; webViewLink?: string } | null = null;

  if (existingRootId) {
    const existing = await getDriveFileMeta(token, existingRootId);
    if (existing && existing.mimeType === FOLDER_MIME) {
      root = existing;
    }
  }
  if (!root) {
    root = await findChildFolderByName(token, rootName);
  }
  if (!root) {
    root = await createDriveFolder(token, rootName);
  }

  let invoices = await findChildFolderByName(token, 'Invoices & Receipts', root.id);
  if (!invoices) {
    invoices = await createDriveFolder(token, 'Invoices & Receipts', root.id);
  }

  let reports = await findChildFolderByName(token, 'Monthly Reports & Docs', root.id);
  if (!reports) {
    reports = await createDriveFolder(token, 'Monthly Reports & Docs', root.id);
  }

  return {
    rootId: root.id,
    rootUrl: root.webViewLink || `https://drive.google.com/drive/folders/${root.id}`,
    invoicesFolderId: invoices.id,
    reportsFolderId: reports.id,
  };
}

export async function listAppDriveFiles(
  token: string,
  rootFolderId?: string,
): Promise<DriveFileSummary[]> {
  const q = encodeURIComponent(
    `trashed = false and (mimeType = '${DOC_MIME}' or mimeType = '${SHEET_MIME}')`,
  );
  const res = await googleFetch<{ files?: DriveFileSummary[] }>(
    `${DRIVE_API}/files?q=${q}&orderBy=modifiedTime desc&pageSize=30&fields=files(id,name,mimeType,modifiedTime,webViewLink,parents)`,
    token,
  );
  const files = res.files || [];
  if (!rootFolderId) return files;
  // Prioritize app's own ERP files first (still show all drive.file-scoped files)
  return files;
}

// ---------- Google Sheets Helpers ----------
const ERP_SHEET_TABS = [
  'Dashboard Summary',
  'Vehicles',
  'Drivers',
  'Duty Records',
  'Customers',
  'Trips',
  'Payments',
  'Expenses',
  'Monthly Summary',
] as const;

interface SheetMeta {
  spreadsheetId: string;
  spreadsheetUrl?: string;
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
    };
  }>;
}

function colRange(tabTitle: string, endCol = 'Z'): string {
  const escaped = tabTitle.replace(/'/g, "''");
  return `'${escaped}'!A:${endCol}`;
}

function cellRange(tabTitle: string, startCell = 'A1'): string {
  const escaped = tabTitle.replace(/'/g, "''");
  return `'${escaped}'!${startCell}`;
}

async function getSpreadsheetMeta(token: string, spreadsheetId: string): Promise<SheetMeta | null> {
  if (!spreadsheetId) return null;
  try {
    return await googleFetch<SheetMeta>(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,sheets(properties(sheetId,title))`,
      token,
    );
  } catch (err) {
    if (err instanceof GoogleAuthExpiredError) throw err;
    return null;
  }
}

export async function verifyExistingSpreadsheet(
  token: string,
  inputIdOrUrl: string,
): Promise<{ id: string; url: string; title: string }> {
  const id = extractGoogleFileId(inputIdOrUrl);
  if (!id) throw new Error('Invalid Google Sheet link or ID.');
  const meta = await googleFetch<{ spreadsheetId: string; spreadsheetUrl?: string; properties?: { title?: string } }>(
    `${SHEETS_API}/${encodeURIComponent(id)}?fields=spreadsheetId,spreadsheetUrl,properties(title)`,
    token,
  );
  return {
    id: meta.spreadsheetId,
    url: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`,
    title: meta.properties?.title || 'Google Spreadsheet',
  };
}

export async function verifyExistingDocument(
  token: string,
  inputIdOrUrl: string,
): Promise<{ id: string; url: string; title: string }> {
  const id = extractGoogleFileId(inputIdOrUrl);
  if (!id) throw new Error('Invalid Google Doc link or ID.');
  const meta = await googleFetch<{ documentId: string; title?: string }>(
    `${DOCS_API}/${encodeURIComponent(id)}?fields=documentId,title`,
    token,
  );
  return {
    id: meta.documentId,
    url: `https://docs.google.com/document/d/${meta.documentId}/edit`,
    title: meta.title || 'Google Document',
  };
}

function buildSpreadsheetTabData(
  data: AllERPData,
  dateFilter: DateRangeFilter,
): Record<(typeof ERP_SHEET_TABS)[number], (string | number)[][]> {
  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const periodLabel = formatRangeLabel(dateFilter);
  const businessName = data.settings.businessName || 'Tripurari Travels';
  const summary = buildBusinessSummary(data.trips, data.payments, data.expenses, startDate, endDate);
  const vehicleRows = buildVehicleReportRows(data.vehicles, data.trips, data.expenses, data.payments, startDate, endDate);
  const driverRows = buildDriverReportRows(data.drivers, data.trips, data.dutyRecords, startDate, endDate);
  const yearly = buildYearlyMonthlySeries(dateFilter.year, data.trips, data.expenses).map((m, idx) => {
    const prefix = `${dateFilter.year}-${String(idx + 1).padStart(2, '0')}`;
    const collected = roundMoney(
      data.payments
        .filter((p) => p.paymentDate.startsWith(prefix))
        .reduce((sum, p) => sum + p.amount, 0),
    );
    return { ...m, collected };
  });
  const nowStr = `${formatDateDDMMYYYY(new Date().toISOString().slice(0, 10))} ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;

  // Customer aggregates (all-time)
  const custStats = new Map<string, { trips: number; billed: number; paid: number; bal: number }>();
  for (const t of data.trips) {
    if (t.status === 'cancelled') continue;
    const cur = custStats.get(t.customerId) || { trips: 0, billed: 0, paid: 0, bal: 0 };
    cur.trips += 1;
    cur.billed += t.finalAmount;
    cur.paid += t.totalPaid;
    cur.bal += t.remainingBalance;
    custStats.set(t.customerId, cur);
  }

  return {
    'Dashboard Summary': [
      [`${businessName.toUpperCase()} — MASTER ERP LEDGER`, '', ''],
      ['Active Period Filter', periodLabel, ''],
      ['Last Synced At', nowStr, ''],
      ['Currency / Date Format', 'INR (₹) / DD-MM-YYYY', ''],
      ['', '', ''],
      ['Metric', 'Value', 'Notes'],
      ['Total Vehicles', data.vehicles.length, `${data.vehicles.filter((v) => v.status === 'active').length} active, ${data.vehicles.filter((v) => v.status === 'maintenance').length} maintenance`],
      ['Total Drivers', data.drivers.length, `${data.drivers.filter((d) => d.status === 'active').length} active`],
      ['Total Customers', data.customers.length, 'Registered customer accounts'],
      ['Trips (Selected Period)', summary.completedTrips + summary.ongoingTrips, `${summary.completedTrips} completed, ${summary.ongoingTrips} ongoing, ${summary.cancelledTrips} cancelled`],
      ['Distance Travelled (KM)', roundMoney(summary.totalKm), periodLabel],
      ['Total Trip Revenue (Billed ₹)', roundMoney(summary.billedRevenue), 'Cancelled trips excluded'],
      ['Total Cash Collected (₹)', roundMoney(summary.cashCollected), 'Payments dated in selected period'],
      ['Total Pending Balance (₹)', roundMoney(summary.outstandingAmount), 'Unpaid / partial trip balance'],
      ['CNG Expense (₹)', roundMoney(summary.cngExpense), periodLabel],
      ['Petrol Expense (₹)', roundMoney(summary.petrolExpense), periodLabel],
      ['Diesel Expense (₹)', roundMoney(summary.dieselExpense), periodLabel],
      ['Other Fuel Expense (₹)', roundMoney(summary.otherFuelExpense), periodLabel],
      ['Servicing Expense (₹)', roundMoney(summary.servicingExpense), periodLabel],
      ['Repairing Expense (₹)', roundMoney(summary.repairExpense), periodLabel],
      ['Other Vehicle Expenses (₹)', roundMoney(summary.otherVehicleExpenses), periodLabel],
      ['Other Business Expenses (₹)', roundMoney(summary.otherBusinessExpenses), periodLabel],
      ['Total Operating Expenses (₹)', roundMoney(summary.totalOperatingExpenses), periodLabel],
      ['Net Operating Profit (₹)', roundMoney(summary.netOperatingProfit), 'Billed Revenue - Operating Expenses'],
    ],

    Vehicles: [
      ['Vehicle Code', 'Registration No.', 'Model', 'Category', 'Fuel Type', 'Status', 'Assigned Driver', 'Reg Date', 'Insurance Expiry', 'Fitness Expiry', 'Permit Expiry', 'Demo?', 'Notes'],
      ...data.vehicles.map((v) => [
        v.vehicleCode,
        v.regNumber,
        v.model,
        v.category,
        v.fuelType,
        formatVehicleStatus(v.status),
        v.currentDriverName || 'Unassigned',
        v.regDate ? formatDateDDMMYYYY(v.regDate) : '',
        v.insuranceExpiry ? formatDateDDMMYYYY(v.insuranceExpiry) : '',
        v.fitnessExpiry ? formatDateDDMMYYYY(v.fitnessExpiry) : '',
        v.permitExpiry ? formatDateDDMMYYYY(v.permitExpiry) : '',
        v.isDemo ? 'Yes' : 'No',
        v.notes || '',
      ]),
    ],

    Drivers: [
      ['Driver Code', 'Full Name', 'Mobile', 'Assigned Vehicle', 'Status', 'Licence No.', 'Licence Expiry', 'Joining Date', 'Monthly Salary (₹)', 'Address', 'Demo?', 'Notes'],
      ...data.drivers.map((d) => [
        d.driverCode,
        d.fullName,
        d.mobile,
        d.assignedVehicleReg || 'Unassigned',
        formatDriverStatus(d.status),
        d.licenseNumber || '',
        d.licenseExpiry ? formatDateDDMMYYYY(d.licenseExpiry) : '',
        d.joiningDate ? formatDateDDMMYYYY(d.joiningDate) : '',
        roundMoney(d.monthlySalary || 0),
        d.address || '',
        d.isDemo ? 'Yes' : 'No',
        d.notes || '',
      ]),
    ],

    'Duty Records': [
      ['Date', 'Driver Name', 'Vehicle Reg', 'Status', 'Notes', 'Demo?'],
      ...data.dutyRecords.map((r) => [
        formatDateDDMMYYYY(r.dutyDate),
        r.driverName,
        r.vehicleReg || '',
        r.status,
        r.notes || '',
        r.isDemo ? 'Yes' : 'No',
      ]),
    ],

    Customers: [
      ['Customer Code', 'Name', 'Mobile', 'Business Name', 'Address', 'Active Trips', 'Total Billed (₹)', 'Total Paid (₹)', 'Pending Balance (₹)', 'Demo?', 'Notes'],
      ...data.customers.map((c) => {
        const s = custStats.get(c.id) || { trips: 0, billed: 0, paid: 0, bal: 0 };
        return [
          c.customerCode,
          c.name,
          c.mobile,
          c.businessName || '',
          c.address || '',
          s.trips,
          roundMoney(s.billed),
          roundMoney(s.paid),
          roundMoney(s.bal),
          c.isDemo ? 'Yes' : 'No',
          c.notes || '',
        ];
      }),
    ],

    Trips: [
      ['Trip Code', 'Trip Date', 'Customer', 'Mobile', 'Pickup', 'Destination', 'Vehicle', 'Driver', 'Start Odo', 'End Odo', 'Total KM', 'Agreed (₹)', 'Extra Charges (₹)', 'Discount (₹)', 'Final Amount (₹)', 'Paid (₹)', 'Balance (₹)', 'Payment Status', 'Trip Status', 'Cancel Reason', 'Demo?', 'Notes'],
      ...data.trips.map((t) => [
        t.tripCode,
        formatDateDDMMYYYY(t.tripDate),
        t.customerName,
        t.customerMobile || '',
        t.pickupLocation,
        t.destinationLocation,
        t.vehicleReg,
        t.driverName,
        t.startOdometer,
        t.endOdometer,
        t.totalKm,
        roundMoney(t.agreedAmount),
        roundMoney(t.additionalCharges),
        roundMoney(t.discount),
        roundMoney(t.finalAmount),
        roundMoney(t.totalPaid),
        roundMoney(t.remainingBalance),
        t.paymentStatus.toUpperCase(),
        formatTripStatus(t.status),
        t.cancelReason || '',
        t.isDemo ? 'Yes' : 'No',
        t.notes || '',
      ]),
    ],

    Payments: [
      ['Receipt Code', 'Payment Date', 'Trip Code', 'Customer', 'Amount (₹)', 'Method', 'Transaction Ref', 'Demo?', 'Notes'],
      ...data.payments.map((p) => [
        p.paymentCode,
        formatDateDDMMYYYY(p.paymentDate),
        p.tripCode,
        p.customerName,
        roundMoney(p.amount),
        p.paymentMethod,
        p.transactionRef || '',
        p.isDemo ? 'Yes' : 'No',
        p.notes || '',
      ]),
    ],

    Expenses: [
      ['Expense Code', 'Date', 'Scope', 'Vehicle', 'Category', 'Sub-Category', 'Description', 'Quantity', 'Unit Price (₹)', 'Total Amount (₹)', 'Method', 'Vendor', 'Receipt Ref', 'Demo?', 'Notes'],
      ...data.expenses.map((e) => [
        e.expenseCode,
        formatDateDDMMYYYY(e.expenseDate),
        e.scope,
        e.vehicleReg || 'Business',
        e.category,
        e.subCategory,
        e.description || '',
        e.fuelQuantity || 0,
        roundMoney(e.unitPrice || 0),
        roundMoney(e.totalAmount),
        e.paymentMethod,
        e.vendorName || '',
        e.receiptRef || '',
        e.isDemo ? 'Yes' : 'No',
        e.notes || '',
      ]),
    ],

    'Monthly Summary': [
      [`YEARLY FINANCIAL TREND — ${dateFilter.year}`, '', '', '', '', ''],
      ['Month', 'Trips', 'Revenue (₹)', 'Collected (₹)', 'Expenses (₹)', 'Net Profit (₹)'],
      ...yearly.map((m) => [m.month, m.trips, roundMoney(m.revenue), roundMoney(m.collected), roundMoney(m.expenses), roundMoney(m.profit)]),
      ['', '', '', '', '', ''],
      [`VEHICLE-WISE PERFORMANCE (${periodLabel})`, '', '', '', '', '', '', '', '', '', ''],
      ['Vehicle', 'Driver', 'Trips', 'Working Days', 'KM', 'Revenue (₹)', 'CNG (₹)', 'Petrol (₹)', 'Diesel (₹)', 'Maint + Other (₹)', 'Profit (₹)'],
      ...vehicleRows.map((r) => [
        r.vehicleReg,
        r.assignedDriver,
        r.totalTrips,
        r.workingDays,
        roundMoney(r.totalKm),
        roundMoney(r.revenue),
        roundMoney(r.cngExpense),
        roundMoney(r.petrolExpense),
        roundMoney(r.dieselExpense),
        roundMoney(r.servicingExpense + r.repairExpense + r.otherExpense),
        roundMoney(r.operatingProfit),
      ]),
      ['', '', '', '', '', '', '', '', '', '', ''],
      [`DRIVER-WISE PERFORMANCE (${periodLabel})`, '', '', '', '', '', '', ''],
      ['Driver', 'Mobile', 'Vehicle', 'Working Days', 'Trip Days', 'Manual Days', 'Trips / KM', 'Monthly Salary (₹)'],
      ...driverRows.map((d) => [
        d.driverName,
        d.mobile,
        d.assignedVehicle,
        d.workingDays,
        d.tripDays,
        d.manualPresentDays,
        `${d.totalTrips} / ${formatNumberIN(d.totalKm)} km`,
        roundMoney(d.monthlySalary),
      ]),
    ],
  };
}

export async function syncAllDataToGoogleSheets(params: {
  token: string;
  data: AllERPData;
  dateFilter: DateRangeFilter;
  existingSheetId?: string;
  folderId?: string;
}): Promise<{ spreadsheetId: string; spreadsheetUrl: string; tabCount: number; totalRows: number }> {
  const { token, data, dateFilter, existingSheetId, folderId } = params;
  const businessName = data.settings.businessName || 'Tripurari Travels';

  let meta: SheetMeta | null = existingSheetId ? await getSpreadsheetMeta(token, existingSheetId) : null;

  if (!meta) {
    // Create brand-new Master ERP Ledger spreadsheet with all tabs pre-created
    meta = await googleFetch<SheetMeta>(SHEETS_API, token, {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          title: `${businessName} — Master ERP Ledger`,
        },
        sheets: ERP_SHEET_TABS.map((title) => ({
          properties: {
            title,
            gridProperties: { frozenRowCount: 1 },
          },
        })),
      }),
    });
    if (folderId) {
      await moveFileToFolder(token, meta.spreadsheetId, folderId).catch(() => undefined);
    }
  } else {
    // Ensure all expected tabs exist on the linked spreadsheet (never assume "Sheet1"!)
    const existingTitles = new Set((meta.sheets || []).map((s) => s.properties?.title).filter(Boolean) as string[]);
    const missingTabs = ERP_SHEET_TABS.filter((t) => !existingTitles.has(t));
    if (missingTabs.length > 0) {
      await googleFetch(
        `${SHEETS_API}/${encodeURIComponent(meta.spreadsheetId)}:batchUpdate`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: missingTabs.map((title) => ({
              addSheet: {
                properties: {
                  title,
                  gridProperties: { frozenRowCount: 1 },
                },
              },
            })),
          }),
        },
      );
      meta = await getSpreadsheetMeta(token, meta.spreadsheetId);
    }
  }

  const spreadsheetId = meta!.spreadsheetId;
  const spreadsheetUrl = meta!.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

  // Build data for every tab
  const tabData = buildSpreadsheetTabData(data, dateFilter);

  // Clear existing ranges first so deleted ERP records disappear cleanly
  await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: ERP_SHEET_TABS.map((t) => colRange(t, 'Z')),
      }),
    },
  );

  // Write fresh values
  let totalRows = 0;
  const valueData = ERP_SHEET_TABS.map((tab) => {
    const rows = tabData[tab];
    totalRows += rows.length;
    return {
      range: cellRange(tab, 'A1'),
      values: rows,
    };
  });

  await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueData,
      }),
    },
  );

  // Apply crisp corporate navy styling to row 1 on data sheets
  const sheetIdByTitle = new Map<string, number>();
  for (const s of meta?.sheets || []) {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      sheetIdByTitle.set(s.properties.title, s.properties.sheetId);
    }
  }

  const styleRequests: Array<Record<string, unknown>> = [];
  for (const tab of ERP_SHEET_TABS) {
    const sheetId = sheetIdByTitle.get(tab);
    if (typeof sheetId !== 'number') continue;
    const isSummary = tab === 'Dashboard Summary' || tab === 'Monthly Summary';
    const headerRowIndex = tab === 'Dashboard Summary' ? 5 : 0;
    const colCount = Math.max(1, tabData[tab][headerRowIndex]?.length || 1);

    styleRequests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: headerRowIndex,
          endRowIndex: headerRowIndex + 1,
          startColumnIndex: 0,
          endColumnIndex: colCount,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.059, green: 0.161, blue: 0.259 }, // #0F2942
            textFormat: {
              foregroundColor: { red: 1, green: 1, blue: 1 },
              bold: true,
              fontSize: 10,
            },
            horizontalAlignment: 'LEFT',
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
      },
    });

    if (isSummary) {
      styleRequests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 6 },
          cell: {
            userEnteredFormat: {
              textFormat: { bold: true, fontSize: 12, foregroundColor: { red: 0.059, green: 0.161, blue: 0.259 } },
            },
          },
          fields: 'userEnteredFormat(textFormat)',
        },
      });
    }

    styleRequests.push({
      autoResizeDimensions: {
        dimensions: {
          sheetId,
          dimension: 'COLUMNS',
          startIndex: 0,
          endIndex: Math.max(colCount, 1),
        },
      },
    });
  }

  if (styleRequests.length > 0) {
    await googleFetch(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ requests: styleRequests }),
      },
    ).catch((err) => {
      // Non-fatal if styling fails on restricted sheets
      console.warn('Sheet formatting warning:', err);
    });
  }

  return {
    spreadsheetId,
    spreadsheetUrl,
    tabCount: ERP_SHEET_TABS.length,
    totalRows,
  };
}

// ---------- Google Docs Structured Builder ----------
interface DocSpan {
  start: number;
  end: number;
  namedStyleType?: 'TITLE' | 'SUBTITLE' | 'HEADING_1' | 'HEADING_2' | 'NORMAL_TEXT';
  bold?: boolean;
  fontSizePt?: number;
  colorRgb?: { red: number; green: number; blue: number };
}

class DocContentBuilder {
  private parts: string[] = [];
  private cursor = 1; // Google Docs body starts at UTF-16 index 1
  private paragraphStyles: DocSpan[] = [];
  private textStyles: DocSpan[] = [];

  private appendLine(
    text: string,
    opts?: {
      namedStyleType?: DocSpan['namedStyleType'];
      bold?: boolean;
      fontSizePt?: number;
      colorRgb?: DocSpan['colorRgb'];
    },
  ) {
    const line = `${text}\n`;
    const start = this.cursor;
    const end = start + line.length;
    this.parts.push(line);
    this.cursor = end;

    if (opts?.namedStyleType && opts.namedStyleType !== 'NORMAL_TEXT') {
      this.paragraphStyles.push({
        start,
        end,
        namedStyleType: opts.namedStyleType,
      });
    }
    if (opts?.bold || opts?.fontSizePt || opts?.colorRgb) {
      this.textStyles.push({
        start,
        end: end - 1,
        bold: opts.bold,
        fontSizePt: opts.fontSizePt,
        colorRgb: opts.colorRgb,
      });
    }
  }

  addTitle(text: string) {
    this.appendLine(text, {
      namedStyleType: 'HEADING_1',
      bold: true,
      fontSizePt: 18,
      colorRgb: { red: 0.059, green: 0.161, blue: 0.259 },
    });
  }

  addSubtitle(text: string) {
    this.appendLine(text, {
      fontSizePt: 10,
      colorRgb: { red: 0.39, green: 0.45, blue: 0.55 },
    });
  }

  addHeading(text: string) {
    this.appendLine('', {});
    this.appendLine(text, {
      namedStyleType: 'HEADING_2',
      bold: true,
      fontSizePt: 13,
      colorRgb: { red: 0.059, green: 0.161, blue: 0.259 },
    });
  }

  addParagraph(text: string) {
    this.appendLine(text, { fontSizePt: 10 });
  }

  addKeyValue(label: string, value: string) {
    const full = `${label}: ${value}\n`;
    const start = this.cursor;
    const labelEnd = start + label.length + 1;
    const end = start + full.length;
    this.parts.push(full);
    this.cursor = end;
    this.textStyles.push({ start, end: labelEnd, bold: true, fontSizePt: 10 });
    this.textStyles.push({ start: labelEnd, end: end - 1, fontSizePt: 10 });
  }

  addBullet(text: string) {
    this.appendLine(`• ${text}`, { fontSizePt: 10 });
  }

  addDivider() {
    this.appendLine('────────────────────────────────────────────────────────────────', {
      fontSizePt: 9,
      colorRgb: { red: 0.78, green: 0.82, blue: 0.87 },
    });
  }

  buildBatchRequests(): Array<Record<string, unknown>> {
    const fullText = this.parts.join('');
    const requests: Array<Record<string, unknown>> = [
      {
        insertText: {
          location: { index: 1 },
          text: fullText,
        },
      },
    ];

    for (const ps of this.paragraphStyles) {
      if (ps.end <= ps.start) continue;
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: ps.start, endIndex: ps.end },
          paragraphStyle: {
            namedStyleType: ps.namedStyleType,
          },
          fields: 'namedStyleType',
        },
      });
    }

    for (const ts of this.textStyles) {
      if (ts.end <= ts.start) continue;
      const textStyle: Record<string, unknown> = {};
      const fields: string[] = [];
      if (typeof ts.bold === 'boolean') {
        textStyle.bold = ts.bold;
        fields.push('bold');
      }
      if (ts.fontSizePt) {
        textStyle.fontSize = { magnitude: ts.fontSizePt, unit: 'PT' };
        fields.push('fontSize');
      }
      if (ts.colorRgb) {
        textStyle.foregroundColor = { color: { rgbColor: ts.colorRgb } };
        fields.push('foregroundColor');
      }
      if (fields.length > 0) {
        requests.push({
          updateTextStyle: {
            range: { startIndex: ts.start, endIndex: ts.end },
            textStyle,
            fields: fields.join(','),
          },
        });
      }
    }

    return requests;
  }
}

async function writeGoogleDoc(params: {
  token: string;
  title: string;
  builder: DocContentBuilder;
  existingDocId?: string;
  folderId?: string;
}): Promise<{ documentId: string; documentUrl: string; title: string }> {
  const { token, title, builder, existingDocId, folderId } = params;
  let documentId = '';
  let clearEndIndex = 0;

  if (existingDocId) {
    try {
      const existing = await googleFetch<{
        documentId: string;
        body?: { content?: Array<{ endIndex?: number }> };
      }>(`${DOCS_API}/${encodeURIComponent(existingDocId)}?fields=documentId,body.content.endIndex`, token);
      documentId = existing.documentId;
      const elements = existing.body?.content || [];
      const last = elements[elements.length - 1];
      if (last?.endIndex && last.endIndex > 2) {
        clearEndIndex = last.endIndex - 1;
      }
    } catch (err) {
      if (err instanceof GoogleAuthExpiredError) throw err;
      documentId = '';
    }
  }

  if (!documentId) {
    const created = await googleFetch<{ documentId: string; title?: string }>(DOCS_API, token, {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
    documentId = created.documentId;
    if (folderId) {
      await moveFileToFolder(token, documentId, folderId).catch(() => undefined);
    }
  }

  const requests: Array<Record<string, unknown>> = [];
  if (clearEndIndex > 1) {
    requests.push({
      deleteContentRange: {
        range: { startIndex: 1, endIndex: clearEndIndex },
      },
    });
  }
  requests.push(...builder.buildBatchRequests());

  await googleFetch(`${DOCS_API}/${encodeURIComponent(documentId)}:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({ requests }),
  });

  return {
    documentId,
    documentUrl: `https://docs.google.com/document/d/${documentId}/edit`,
    title,
  };
}

// ---------- Document Generators ----------
export async function syncBusinessSummaryDoc(params: {
  token: string;
  data: AllERPData;
  dateFilter: DateRangeFilter;
  existingDocId?: string;
  folderId?: string;
}): Promise<{ documentId: string; documentUrl: string; title: string }> {
  const { token, data, dateFilter, existingDocId, folderId } = params;
  const s = data.settings;
  const { startDate, endDate } = getActiveRangeBounds(dateFilter);
  const periodLabel = formatRangeLabel(dateFilter);
  const summary = buildBusinessSummary(data.trips, data.payments, data.expenses, startDate, endDate);
  const vehicleRows = buildVehicleReportRows(data.vehicles, data.trips, data.expenses, data.payments, startDate, endDate);
  const driverRows = buildDriverReportRows(data.drivers, data.trips, data.dutyRecords, startDate, endDate);

  const b = new DocContentBuilder();
  b.addTitle(`${(s.businessName || 'Tripurari Travels').toUpperCase()} — BUSINESS REGISTER`);
  b.addSubtitle(`${s.tagline || 'Commercial Fleet & Transport ERP'} · Last Synced: ${formatDateDDMMYYYY(new Date().toISOString().slice(0, 10))}`);
  b.addDivider();

  b.addHeading('1. Company Profile & Invoice Details');
  b.addKeyValue('Business Name', s.businessName || 'Tripurari Travels');
  if (s.address) b.addKeyValue('Office / Depot', s.address);
  if (s.phone) b.addKeyValue('Phone', s.phone);
  if (s.email) b.addKeyValue('Email', s.email);
  if (s.gstNumber) b.addKeyValue('GSTIN', s.gstNumber);
  b.addKeyValue('Financial Year', s.financialYear || '2026-27');
  b.addKeyValue('Invoice Prefix', s.invoicePrefix || 'TT-INV');
  if (s.bankDetails) b.addKeyValue('Bank / UPI Details', s.bankDetails);
  if (s.invoiceFooter) b.addKeyValue('Invoice Footer', s.invoiceFooter);

  b.addHeading(`2. Financial Snapshot (${periodLabel})`);
  b.addKeyValue('Active Trips', `${summary.completedTrips + summary.ongoingTrips} (${summary.completedTrips} completed, ${summary.ongoingTrips} ongoing, ${summary.cancelledTrips} cancelled)`);
  b.addKeyValue('Total Distance Travelled', `${formatNumberIN(summary.totalKm)} km`);
  b.addKeyValue('Total Trip Billing', formatINR(summary.billedRevenue));
  b.addKeyValue('Amount Collected (Period)', formatINR(summary.cashCollected));
  b.addKeyValue('Pending Customer Balance', formatINR(summary.outstandingAmount));
  b.addKeyValue('Total Fuel Expense', formatINR(summary.totalFuelExpense));
  b.addKeyValue('Maintenance (Service + Repair)', formatINR(summary.servicingExpense + summary.repairExpense));
  b.addKeyValue('Other Vehicle & Business Expenses', formatINR(summary.otherVehicleExpenses + summary.otherBusinessExpenses));
  b.addKeyValue('Total Operating Expenses', formatINR(summary.totalOperatingExpenses));
  b.addKeyValue('Net Operating Profit', formatINR(summary.netOperatingProfit));

  b.addHeading(`3. Fleet Roster (${data.vehicles.length} Vehicles)`);
  if (vehicleRows.length === 0) {
    b.addParagraph('No vehicles registered yet.');
  } else {
    for (const r of vehicleRows) {
      b.addBullet(
        `${r.vehicleReg} (${r.model}) — Status: ${formatVehicleStatus(r.status)} · Driver: ${r.assignedDriver} · Trips: ${r.totalTrips} · KM: ${formatNumberIN(r.totalKm)} · Rev: ${formatINR(r.revenue)} · Exp: ${formatINR(r.totalExpenses)} · Profit: ${formatINR(r.operatingProfit)}`,
      );
    }
  }

  b.addHeading(`4. Driver Attendance & Payroll Snapshot (${data.drivers.length} Drivers)`);
  if (driverRows.length === 0) {
    b.addParagraph('No drivers registered yet.');
  } else {
    for (const d of driverRows) {
      const estPay = d.monthlySalary > 0 ? roundMoney((d.monthlySalary / 30) * d.workingDays) : 0;
      b.addBullet(
        `${d.driverName} (${d.mobile}) — Vehicle: ${d.assignedVehicle} · Working Days: ${d.workingDays} (${d.tripDays} trip + ${d.manualPresentDays} manual) · Monthly Salary: ${d.monthlySalary > 0 ? formatINR(d.monthlySalary) : 'Not set'}${estPay > 0 ? ` · 30-day Est. Payable: ${formatINR(estPay)}` : ''}`,
      );
    }
  }

  b.addHeading(`5. Customer Pending Dues`);
  const dueMap = new Map<string, { name: string; mobile: string; due: number }>();
  for (const t of data.trips) {
    if (t.status === 'cancelled' || t.remainingBalance <= 0) continue;
    const cur = dueMap.get(t.customerId) || { name: t.customerName, mobile: t.customerMobile || '—', due: 0 };
    cur.due += t.remainingBalance;
    dueMap.set(t.customerId, cur);
  }
  const dueList = Array.from(dueMap.values()).sort((a, b2) => b2.due - a.due);
  if (dueList.length === 0) {
    b.addParagraph('All customer trip accounts are settled.');
  } else {
    for (const c of dueList) {
      b.addBullet(`${c.name} (${c.mobile}) — Pending Balance: ${formatINR(c.due)}`);
    }
  }

  b.addHeading('6. Recent Operational Notes & Audit Log');
  const recentLogs = data.auditLogs.slice(0, 10);
  if (recentLogs.length === 0) {
    b.addParagraph('No recent activity logs recorded.');
  } else {
    for (const log of recentLogs) {
      b.addBullet(`[${log.entityType.toUpperCase()} / ${log.action}] ${log.summary}${log.amount ? ` (${formatINR(log.amount)})` : ''}`);
    }
  }

  return writeGoogleDoc({
    token,
    title: `${s.businessName || 'Tripurari Travels'} — Business Register & Summary`,
    builder: b,
    existingDocId,
    folderId,
  });
}

export async function saveTripInvoiceToGoogleDoc(params: {
  token: string;
  settings: BusinessSettings;
  trip: Trip;
  payments: Payment[];
  folderId?: string;
}): Promise<{ documentId: string; documentUrl: string; title: string }> {
  const { token, settings, trip, payments, folderId } = params;
  const biz = settings.businessName || 'Tripurari Travels';
  const invoiceNo = `${settings.invoicePrefix || 'TT-INV'}-${trip.tripCode}`;

  const b = new DocContentBuilder();
  b.addTitle(`${biz.toUpperCase()} — TRIP INVOICE`);
  b.addSubtitle(
    [settings.address, settings.phone ? `Ph: ${settings.phone}` : '', settings.gstNumber ? `GSTIN: ${settings.gstNumber}` : '']
      .filter(Boolean)
      .join(' · ') || 'Commercial Fleet & Passenger Transport Services',
  );
  b.addDivider();

  b.addHeading('Invoice Details');
  b.addKeyValue('Invoice Number', invoiceNo);
  b.addKeyValue('Trip Code', trip.tripCode);
  b.addKeyValue('Trip Date', formatDateDDMMYYYY(trip.tripDate));
  b.addKeyValue('Trip Status', formatTripStatus(trip.status));
  b.addKeyValue('Payment Status', trip.paymentStatus.toUpperCase());

  b.addHeading('Bill To (Customer)');
  b.addKeyValue('Customer Name', trip.customerName);
  if (trip.customerMobile) b.addKeyValue('Mobile', trip.customerMobile);

  b.addHeading('Journey & Vehicle Details');
  b.addKeyValue('Route', `${trip.pickupLocation} → ${trip.destinationLocation}`);
  b.addKeyValue('Vehicle', trip.vehicleReg);
  b.addKeyValue('Driver', trip.driverName);
  b.addKeyValue('Odometer Reading', `${formatNumberIN(trip.startOdometer)} km → ${formatNumberIN(trip.endOdometer)} km`);
  b.addKeyValue('Total Distance', `${formatNumberIN(trip.totalKm)} km`);

  b.addHeading('Fare Breakdown (INR)');
  b.addKeyValue('Agreed Trip Fare', formatINR(trip.agreedAmount));
  b.addKeyValue('Additional Charges (Toll/Parking/Waiting)', formatINR(trip.additionalCharges));
  b.addKeyValue('Discount', `- ${formatINR(trip.discount)}`);
  b.addDivider();
  b.addKeyValue('Final Bill Amount', formatINR(trip.finalAmount));
  b.addKeyValue('Total Amount Received', formatINR(trip.totalPaid));
  b.addKeyValue('Remaining Balance Due', formatINR(trip.remainingBalance));

  if (payments.length > 0) {
    b.addHeading('Payment History');
    for (const p of payments) {
      b.addBullet(
        `${formatDateDDMMYYYY(p.paymentDate)} · ${p.paymentCode} · ${p.paymentMethod}${p.transactionRef ? ` (Ref: ${p.transactionRef})` : ''} — ${formatINR(p.amount)}`,
      );
    }
  }

  if (trip.notes) {
    b.addHeading('Trip Notes');
    b.addParagraph(trip.notes);
  }

  if (settings.bankDetails || settings.invoiceFooter) {
    b.addDivider();
    if (settings.bankDetails) b.addKeyValue('Payment / Bank Details', settings.bankDetails);
    if (settings.invoiceFooter) b.addParagraph(settings.invoiceFooter);
  }

  return writeGoogleDoc({
    token,
    title: `Invoice ${trip.tripCode} — ${trip.customerName} (${formatDateDDMMYYYY(trip.tripDate)})`,
    builder: b,
    folderId,
  });
}

export async function savePaymentReceiptToGoogleDoc(params: {
  token: string;
  settings: BusinessSettings;
  payment: Payment;
  trip?: Trip;
  folderId?: string;
}): Promise<{ documentId: string; documentUrl: string; title: string }> {
  const { token, settings, payment, trip, folderId } = params;
  const biz = settings.businessName || 'Tripurari Travels';

  const b = new DocContentBuilder();
  b.addTitle(`${biz.toUpperCase()} — PAYMENT RECEIPT`);
  b.addSubtitle(
    [settings.address, settings.phone ? `Ph: ${settings.phone}` : '', settings.gstNumber ? `GSTIN: ${settings.gstNumber}` : '']
      .filter(Boolean)
      .join(' · ') || 'Official Payment Acknowledgement',
  );
  b.addDivider();

  b.addHeading('Receipt Information');
  b.addKeyValue('Receipt Number', payment.paymentCode);
  b.addKeyValue('Payment Date', formatDateDDMMYYYY(payment.paymentDate));
  b.addKeyValue('Received From', payment.customerName);
  b.addKeyValue('Amount Received', formatINR(payment.amount));
  b.addKeyValue('Payment Method', payment.paymentMethod);
  if (payment.transactionRef) b.addKeyValue('Transaction Ref / UTR', payment.transactionRef);
  b.addKeyValue('Against Trip', payment.tripCode);
  if (trip) {
    b.addKeyValue('Trip Route', `${trip.pickupLocation} → ${trip.destinationLocation}`);
    b.addKeyValue('Trip Final Amount', formatINR(trip.finalAmount));
    b.addKeyValue('Total Paid to Date', formatINR(trip.totalPaid));
    b.addKeyValue('Remaining Balance Due', formatINR(trip.remainingBalance));
  }
  if (payment.notes) b.addKeyValue('Notes', payment.notes);
  b.addDivider();
  b.addParagraph(settings.invoiceFooter || `Thank you for your payment to ${biz}.`);

  return writeGoogleDoc({
    token,
    title: `Receipt ${payment.paymentCode} — ${payment.customerName} (${formatDateDDMMYYYY(payment.paymentDate)})`,
    builder: b,
    folderId,
  });
}

export async function saveMonthlyReportToGoogleDoc(params: {
  token: string;
  settings: BusinessSettings;
  periodLabel: string;
  startDate: string;
  endDate: string;
  vehicles: Vehicle[];
  drivers: Driver[];
  trips: Trip[];
  payments: Payment[];
  expenses: Expense[];
  dutyRecords: DutyRecord[];
  folderId?: string;
}): Promise<{ documentId: string; documentUrl: string; title: string }> {
  const { token, settings, periodLabel, startDate, endDate, vehicles, drivers, trips, payments, expenses, dutyRecords, folderId } = params;
  const biz = settings.businessName || 'Tripurari Travels';
  const summary = buildBusinessSummary(trips, payments, expenses, startDate, endDate);
  const vehicleRows = buildVehicleReportRows(vehicles, trips, expenses, payments, startDate, endDate);
  const driverRows = buildDriverReportRows(drivers, trips, dutyRecords, startDate, endDate);

  const s = new Date(`${startDate}T00:00:00`);
  const e = new Date(`${endDate}T00:00:00`);
  const actualDays =
    Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())
      ? 30
      : Math.max(1, Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1);

  const b = new DocContentBuilder();
  b.addTitle(`${biz.toUpperCase()} — MONTHLY REPORT (${periodLabel})`);
  b.addSubtitle(`Period: ${formatDateDDMMYYYY(startDate)} to ${formatDateDDMMYYYY(endDate)} · Currency: INR (₹)`);
  b.addDivider();

  b.addHeading('1. Executive Profit & Loss Summary');
  b.addKeyValue('Active Trips (Excl. Cancelled)', String(summary.completedTrips + summary.ongoingTrips));
  b.addKeyValue('Cancelled Trips', String(summary.cancelledTrips));
  b.addKeyValue('Total Distance Travelled', `${formatNumberIN(summary.totalKm)} km`);
  b.addKeyValue('Total Trip Revenue (Billed)', formatINR(summary.billedRevenue));
  b.addKeyValue('Total Cash Collected', formatINR(summary.cashCollected));
  b.addKeyValue('Outstanding Balance', formatINR(summary.outstandingAmount));
  b.addKeyValue('CNG Expense', formatINR(summary.cngExpense));
  b.addKeyValue('Petrol Expense', formatINR(summary.petrolExpense));
  b.addKeyValue('Diesel Expense', formatINR(summary.dieselExpense));
  b.addKeyValue('Other Fuel Expense', formatINR(summary.otherFuelExpense));
  b.addKeyValue('Servicing & Repairs', formatINR(summary.servicingExpense + summary.repairExpense));
  b.addKeyValue('Other Vehicle Expenses', formatINR(summary.otherVehicleExpenses));
  b.addKeyValue('Other Business Expenses', formatINR(summary.otherBusinessExpenses));
  b.addKeyValue('Total Operating Expenses', formatINR(summary.totalOperatingExpenses));
  b.addKeyValue('NET OPERATING PROFIT', formatINR(summary.netOperatingProfit));

  b.addHeading('2. Vehicle-Wise Performance');
  if (vehicleRows.length === 0) {
    b.addParagraph('No vehicles registered.');
  } else {
    for (const r of vehicleRows) {
      b.addBullet(
        `${r.vehicleReg} (${r.assignedDriver}) — ${r.totalTrips} trips · ${formatNumberIN(r.totalKm)} km · Rev: ${formatINR(r.revenue)} · Exp: ${formatINR(r.totalExpenses)} (CNG ${formatINR(r.cngExpense)}, Petrol ${formatINR(r.petrolExpense)}, Diesel ${formatINR(r.dieselExpense)}, Maint ${formatINR(r.servicingExpense + r.repairExpense)}) · Profit: ${formatINR(r.operatingProfit)}`,
      );
    }
  }

  b.addHeading('3. Driver Working Days & Salary Summary');
  if (driverRows.length === 0) {
    b.addParagraph('No drivers registered.');
  } else {
    for (const d of driverRows) {
      const estPay = d.monthlySalary > 0 ? roundMoney((d.monthlySalary / actualDays) * d.workingDays) : 0;
      b.addBullet(
        `${d.driverName} (${d.assignedVehicle}) — ${d.workingDays} working day(s) [${d.tripDays} trip + ${d.manualPresentDays} manual] · ${d.totalTrips} trips · ${formatNumberIN(d.totalKm)} km · Salary: ${formatINR(d.monthlySalary)} · Prorated (${actualDays}d basis): ${formatINR(estPay)}`,
      );
    }
  }

  b.addHeading('4. Customer Pending Balances');
  const dueTrips = trips.filter((t) => t.status !== 'cancelled' && t.remainingBalance > 0 && t.tripDate >= startDate && t.tripDate <= endDate);
  if (dueTrips.length === 0) {
    b.addParagraph('No pending balances for trips in this period.');
  } else {
    for (const t of dueTrips) {
      b.addBullet(
        `${formatDateDDMMYYYY(t.tripDate)} · ${t.customerName} (${t.tripCode}: ${t.pickupLocation} → ${t.destinationLocation}) — Billed ${formatINR(t.finalAmount)} · Paid ${formatINR(t.totalPaid)} · Balance Due: ${formatINR(t.remainingBalance)}`,
      );
    }
  }

  b.addDivider();
  b.addParagraph(`Generated by ${biz} ERP on ${formatDateDDMMYYYY(new Date().toISOString().slice(0, 10))}.`);

  return writeGoogleDoc({
    token,
    title: `Monthly Report — ${periodLabel} — ${biz}`,
    builder: b,
    folderId,
  });
}
