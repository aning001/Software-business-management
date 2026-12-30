import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  BRAND_LOGO_PATH,
  BusinessSettings,
  Customer,
  Driver,
  DutyRecord,
  Expense,
  Payment,
  Trip,
  Vehicle,
} from '@/src/types/erp';
import {
  buildBusinessSummary,
  buildDriverReportRows,
  buildVehicleReportRows,
} from './accounting';
import {
  formatDateDDMMYYYY,
  formatINR,
  formatNumberIN,
  isValidPaymentStatusLabel,
  todayISO,
} from './format';

function pdfMoney(val: number): string {
  // jsPDF standard Helvetica font lacks the ₹ glyph, so use "Rs. " for crisp universal PDF rendering
  const num = Number.isFinite(Number(val)) ? Number(val) : 0;
  return `Rs. ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num)}`;
}

async function loadLogoDataUrl(url?: string): Promise<string | null> {
  const src = url || BRAND_LOGO_PATH;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 128;
        canvas.height = img.naturalHeight || 128;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawPdfHeader(
  doc: jsPDF,
  settings: BusinessSettings,
  title: string,
  subtitle: string,
  logoDataUrl: string | null,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  // Deep slate navy top bar
  doc.setFillColor(15, 41, 66);
  doc.rect(0, 0, pageWidth, 24, 'F');
  // Subtle amber hairline accent below bar
  doc.setFillColor(217, 119, 6);
  doc.rect(0, 24, pageWidth, 1.2, 'F');

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', 12, 4, 16, 16);
    } catch {
      // ignore image errors
    }
  }
  const textX = logoDataUrl ? 32 : 14;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text((settings.businessName || 'TRIPURARI TRAVELS').toUpperCase(), textX, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const contactParts = [settings.phone, settings.email, settings.gstNumber ? `GST: ${settings.gstNumber}` : '']
    .filter(Boolean)
    .join('  |  ');
  doc.text(contactParts || settings.tagline || 'Fleet & Transport Management', textX, 17.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(title, pageWidth - 14, 11.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(subtitle, pageWidth - 14, 17.5, { align: 'right' });

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(7.5);
  doc.text(`Generated on: ${formatDateDDMMYYYY(todayISO())}`, 14, 31);
  if (settings.address) {
    doc.text(settings.address, pageWidth - 14, 31, { align: 'right' });
  }
}

function drawPdfPageNumbers(doc: jsPDF, settings: BusinessSettings) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${settings.businessName || 'Tripurari Travels'} — Confidential ERP Report`, 14, pageHeight - 7);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, pageHeight - 7, { align: 'right' });
  }
}

// ---------- Complete Monthly Report PDF ----------
export async function exportCompleteMonthlyPDF(params: {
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
}) {
  const { settings, periodLabel, startDate, endDate, vehicles, drivers, trips, payments, expenses, dutyRecords } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logo = await loadLogoDataUrl(settings.logoUrl);

  const summary = buildBusinessSummary(trips, payments, expenses, startDate, endDate);
  const vRows = buildVehicleReportRows(vehicles, trips, expenses, payments, startDate, endDate);
  const dRows = buildDriverReportRows(drivers, trips, dutyRecords, startDate, endDate);

  drawPdfHeader(doc, settings, 'MONTHLY ERP REPORT', periodLabel, logo);

  // Executive Financial Summary Table
  autoTable(doc, {
    startY: 36,
    head: [['Metric', 'Amount / Count', 'Expense Breakdown', 'Amount']],
    body: [
      ['Total Trips (Non-Cancelled / Cancelled)', `${summary.completedTrips + summary.ongoingTrips} / ${summary.cancelledTrips}`, 'CNG Expense', pdfMoney(summary.cngExpense)],
      ['Total Distance Travelled', `${formatNumberIN(summary.totalKm)} km`, 'Petrol Expense', pdfMoney(summary.petrolExpense)],
      ['Recognized Trip Revenue (Billed)', pdfMoney(summary.billedRevenue), 'Diesel Expense', pdfMoney(summary.dieselExpense)],
      ['Cash Collected (Payments Received)', pdfMoney(summary.cashCollected), 'Servicing Expense', pdfMoney(summary.servicingExpense)],
      ['Outstanding Customer Balance', pdfMoney(summary.outstandingAmount), 'Repair & Maintenance', pdfMoney(summary.repairExpense)],
      ['Total Vehicle Expenses', pdfMoney(summary.totalVehicleExpenses), 'Other Vehicle Expenses', pdfMoney(summary.otherVehicleExpenses)],
      ['Other Business Expenses', pdfMoney(summary.otherBusinessExpenses), 'Total Operating Expenses', pdfMoney(summary.totalOperatingExpenses)],
      ['NET OPERATING PROFIT', pdfMoney(summary.netOperatingProfit), 'Profit Margin', summary.billedRevenue > 0 ? `${((summary.netOperatingProfit / summary.billedRevenue) * 100).toFixed(1)}%` : '0%'],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 41, 66], fontSize: 8.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8.5, textColor: [15, 23, 42] },
    columnStyles: {
      1: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.row.index === 7 && data.section === 'body') {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  // Vehicle-Wise Table
  const afterSummaryY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 41, 66);
  doc.text('Vehicle-Wise Performance', 14, afterSummaryY);

  autoTable(doc, {
    startY: afterSummaryY + 3,
    head: [['Vehicle', 'Driver', 'Trips', 'Days', 'KM', 'Revenue', 'Received', 'Pending', 'CNG', 'Petrol', 'Diesel', 'Service', 'Repair', 'Other', 'Total Exp', 'Profit']],
    body: vRows.map((r) => [
      r.vehicleReg,
      r.assignedDriver,
      String(r.totalTrips),
      String(r.workingDays),
      formatNumberIN(r.totalKm),
      pdfMoney(r.revenue),
      pdfMoney(r.received),
      pdfMoney(r.pending),
      pdfMoney(r.cngExpense),
      pdfMoney(r.petrolExpense),
      pdfMoney(r.dieselExpense),
      pdfMoney(r.servicingExpense),
      pdfMoney(r.repairExpense),
      pdfMoney(r.otherExpense),
      pdfMoney(r.totalExpenses),
      pdfMoney(r.operatingProfit),
    ]),
    foot: [[
      'TOTAL',
      '',
      String(vRows.reduce((s, r) => s + r.totalTrips, 0)),
      '',
      formatNumberIN(vRows.reduce((s, r) => s + r.totalKm, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.revenue, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.received, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.pending, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.cngExpense, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.petrolExpense, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.dieselExpense, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.servicingExpense, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.repairExpense, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.otherExpense, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.totalExpenses, 0)),
      pdfMoney(vRows.reduce((s, r) => s + r.operatingProfit, 0)),
    ]],
    theme: 'striped',
    headStyles: { fillColor: [15, 41, 66], fontSize: 6.8 },
    bodyStyles: { fontSize: 6.8 },
    footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 6.8 },
    margin: { left: 10, right: 10 },
  });

  // Driver-Wise Page
  doc.addPage();
  drawPdfHeader(doc, settings, 'DRIVER-WISE SUMMARY', periodLabel, logo);
  autoTable(doc, {
    startY: 36,
    head: [['Code', 'Driver Name', 'Mobile', 'Assigned Vehicle', 'Working Days', 'Trips', 'Total KM', 'Revenue Generated', 'Monthly Salary']],
    body: dRows.map((d) => [
      d.driverCode,
      d.driverName,
      d.mobile,
      d.assignedVehicle,
      String(d.workingDays),
      String(d.totalTrips),
      formatNumberIN(d.totalKm),
      pdfMoney(d.revenueGenerated),
      pdfMoney(d.monthlySalary),
    ]),
    foot: [[
      'TOTAL',
      '',
      '',
      '',
      String(dRows.reduce((s, d) => s + d.workingDays, 0)),
      String(dRows.reduce((s, d) => s + d.totalTrips, 0)),
      formatNumberIN(dRows.reduce((s, d) => s + d.totalKm, 0)),
      pdfMoney(dRows.reduce((s, d) => s + d.revenueGenerated, 0)),
      pdfMoney(dRows.reduce((s, d) => s + d.monthlySalary, 0)),
    ]],
    theme: 'striped',
    headStyles: { fillColor: [15, 41, 66], fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8 },
  });

  drawPdfPageNumbers(doc, settings);
  doc.save(`Tripurari-Travels-Monthly-Report-${periodLabel.replace(/\s+/g, '-')}.pdf`);
}

// ---------- Vehicle-Wise PDF ----------
export async function exportVehicleWisePDF(params: {
  settings: BusinessSettings;
  periodLabel: string;
  startDate: string;
  endDate: string;
  vehicles: Vehicle[];
  trips: Trip[];
  expenses: Expense[];
  payments: Payment[];
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logo = await loadLogoDataUrl(params.settings.logoUrl);
  const rows = buildVehicleReportRows(params.vehicles, params.trips, params.expenses, params.payments, params.startDate, params.endDate);
  drawPdfHeader(doc, params.settings, 'VEHICLE-WISE REPORT', params.periodLabel, logo);
  autoTable(doc, {
    startY: 36,
    head: [['Vehicle No.', 'Model', 'Driver', 'Trips', 'Days', 'KM', 'Revenue', 'Received', 'Pending', 'CNG', 'Petrol', 'Diesel', 'Service', 'Repair', 'Other', 'Total Exp', 'Profit']],
    body: rows.map((r) => [
      r.vehicleReg, r.model, r.assignedDriver, String(r.totalTrips), String(r.workingDays),
      formatNumberIN(r.totalKm), pdfMoney(r.revenue), pdfMoney(r.received), pdfMoney(r.pending),
      pdfMoney(r.cngExpense), pdfMoney(r.petrolExpense), pdfMoney(r.dieselExpense),
      pdfMoney(r.servicingExpense), pdfMoney(r.repairExpense), pdfMoney(r.otherExpense),
      pdfMoney(r.totalExpenses), pdfMoney(r.operatingProfit),
    ]),
    foot: [[
      'TOTAL', '', '', String(rows.reduce((s, r) => s + r.totalTrips, 0)), '',
      formatNumberIN(rows.reduce((s, r) => s + r.totalKm, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.revenue, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.received, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.pending, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.cngExpense, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.petrolExpense, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.dieselExpense, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.servicingExpense, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.repairExpense, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.otherExpense, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.totalExpenses, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.operatingProfit, 0)),
    ]],
    theme: 'striped',
    headStyles: { fillColor: [15, 41, 66], fontSize: 6.5 },
    bodyStyles: { fontSize: 6.5 },
    footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 6.5 },
    margin: { left: 8, right: 8 },
  });
  drawPdfPageNumbers(doc, params.settings);
  doc.save(`Tripurari-Travels-Vehicle-Report-${params.periodLabel.replace(/\s+/g, '-')}.pdf`);
}

// ---------- Driver-Wise PDF ----------
export async function exportDriverWisePDF(params: {
  settings: BusinessSettings;
  periodLabel: string;
  startDate: string;
  endDate: string;
  drivers: Driver[];
  trips: Trip[];
  dutyRecords: DutyRecord[];
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logo = await loadLogoDataUrl(params.settings.logoUrl);
  const rows = buildDriverReportRows(params.drivers, params.trips, params.dutyRecords, params.startDate, params.endDate);
  drawPdfHeader(doc, params.settings, 'DRIVER-WISE REPORT', params.periodLabel, logo);
  autoTable(doc, {
    startY: 36,
    head: [['Driver', 'Vehicle', 'Days', 'Trips', 'KM', 'Revenue', 'Salary']],
    body: rows.map((r) => [
      `${r.driverName}\n${r.mobile}`, r.assignedVehicle, String(r.workingDays),
      String(r.totalTrips), formatNumberIN(r.totalKm), pdfMoney(r.revenueGenerated), pdfMoney(r.monthlySalary),
    ]),
    foot: [[
      'TOTAL', '', String(rows.reduce((s, r) => s + r.workingDays, 0)),
      String(rows.reduce((s, r) => s + r.totalTrips, 0)),
      formatNumberIN(rows.reduce((s, r) => s + r.totalKm, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.revenueGenerated, 0)),
      pdfMoney(rows.reduce((s, r) => s + r.monthlySalary, 0)),
    ]],
    theme: 'striped',
    headStyles: { fillColor: [15, 41, 66], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8.5 },
  });
  drawPdfPageNumbers(doc, params.settings);
  doc.save(`Tripurari-Travels-Driver-Report-${params.periodLabel.replace(/\s+/g, '-')}.pdf`);
}

// ---------- Generic Statements PDF ----------
export async function exportCustomerStatementPDF(params: {
  settings: BusinessSettings;
  periodLabel: string;
  trips: Trip[];
  customer?: Customer;
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logo = await loadLogoDataUrl(params.settings.logoUrl);
  const title = params.customer ? `CUSTOMER STATEMENT: ${params.customer.name}` : 'CUSTOMER-WISE STATEMENT';
  drawPdfHeader(doc, params.settings, title, params.periodLabel, logo);
  const active = params.trips.filter((t) => t.status !== 'cancelled');
  autoTable(doc, {
    startY: 36,
    head: [['Date', 'Trip ID', 'Customer', 'Mobile', 'Route', 'Vehicle', 'Driver', 'KM', 'Amount', 'Received', 'Balance']],
    body: active.map((t) => [
      formatDateDDMMYYYY(t.tripDate), t.tripCode, t.customerName, t.customerMobile || '—',
      `${t.pickupLocation} -> ${t.destinationLocation}`, t.vehicleReg, t.driverName,
      formatNumberIN(t.totalKm), pdfMoney(t.finalAmount), pdfMoney(t.totalPaid), pdfMoney(t.remainingBalance),
    ]),
    foot: [[
      'TOTAL', `${active.length} trips`, '', '', '', '', '',
      formatNumberIN(active.reduce((s, t) => s + t.totalKm, 0)),
      pdfMoney(active.reduce((s, t) => s + t.finalAmount, 0)),
      pdfMoney(active.reduce((s, t) => s + t.totalPaid, 0)),
      pdfMoney(active.reduce((s, t) => s + t.remainingBalance, 0)),
    ]],
    theme: 'striped',
    headStyles: { fillColor: [15, 41, 66], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5 },
    footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 7.5 },
  });
  drawPdfPageNumbers(doc, params.settings);
  doc.save(`Tripurari-Travels-Customer-Statement-${params.periodLabel.replace(/\s+/g, '-')}.pdf`);
}

export async function exportTripStatementPDF(params: {
  settings: BusinessSettings;
  periodLabel: string;
  trips: Trip[];
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logo = await loadLogoDataUrl(params.settings.logoUrl);
  drawPdfHeader(doc, params.settings, 'TRIP STATEMENT', params.periodLabel, logo);
  const nonCancelled = params.trips.filter((t) => t.status !== 'cancelled');
  autoTable(doc, {
    startY: 36,
    head: [['Trip ID', 'Date', 'Customer', 'Vehicle', 'Driver', 'Route', 'KM', 'Amount', 'Paid', 'Balance', 'Status']],
    body: params.trips.map((t) => [
      t.tripCode, formatDateDDMMYYYY(t.tripDate), t.customerName, t.vehicleReg, t.driverName,
      `${t.pickupLocation} -> ${t.destinationLocation}`, formatNumberIN(t.totalKm),
      pdfMoney(t.finalAmount), pdfMoney(t.totalPaid), pdfMoney(t.remainingBalance),
      t.status === 'cancelled' ? 'CANCELLED' : isValidPaymentStatusLabel(t.paymentStatus),
    ]),
    foot: [[
      'TOTAL (Active)', `${nonCancelled.length}`, '', '', '', '',
      formatNumberIN(nonCancelled.reduce((s, t) => s + t.totalKm, 0)),
      pdfMoney(nonCancelled.reduce((s, t) => s + t.finalAmount, 0)),
      pdfMoney(nonCancelled.reduce((s, t) => s + t.totalPaid, 0)),
      pdfMoney(nonCancelled.reduce((s, t) => s + t.remainingBalance, 0)),
      '',
    ]],
    theme: 'striped',
    headStyles: { fillColor: [15, 41, 66], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5 },
    footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 7.5 },
  });
  drawPdfPageNumbers(doc, params.settings);
  doc.save(`Tripurari-Travels-Trips-${params.periodLabel.replace(/\s+/g, '-')}.pdf`);
}

export async function exportExpenseStatementPDF(params: {
  settings: BusinessSettings;
  periodLabel: string;
  expenses: Expense[];
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logo = await loadLogoDataUrl(params.settings.logoUrl);
  drawPdfHeader(doc, params.settings, 'EXPENSE STATEMENT', params.periodLabel, logo);
  autoTable(doc, {
    startY: 36,
    head: [['ID', 'Date', 'Scope / Vehicle', 'Category', 'Sub-Category', 'Description', 'Qty x Rate', 'Method', 'Vendor', 'Amount']],
    body: params.expenses.map((e) => [
      e.expenseCode, formatDateDDMMYYYY(e.expenseDate), e.scope === 'business' ? 'Business' : (e.vehicleReg || '—'),
      e.category, e.subCategory, e.description || '—',
      e.fuelQuantity && e.unitPrice ? `${e.fuelQuantity} x ${e.unitPrice}` : '—',
      e.paymentMethod, e.vendorName || '—', pdfMoney(e.totalAmount),
    ]),
    foot: [[
      'TOTAL', `${params.expenses.length} entries`, '', '', '', '', '', '', '',
      pdfMoney(params.expenses.reduce((s, e) => s + e.totalAmount, 0)),
    ]],
    theme: 'striped',
    headStyles: { fillColor: [15, 41, 66], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5 },
    footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 7.5 },
  });
  drawPdfPageNumbers(doc, params.settings);
  doc.save(`Tripurari-Travels-Expenses-${params.periodLabel.replace(/\s+/g, '-')}.pdf`);
}

export async function exportPaymentStatementPDF(params: {
  settings: BusinessSettings;
  periodLabel: string;
  payments: Payment[];
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logo = await loadLogoDataUrl(params.settings.logoUrl);
  drawPdfHeader(doc, params.settings, 'PAYMENT STATEMENT', params.periodLabel, logo);
  autoTable(doc, {
    startY: 36,
    head: [['Receipt ID', 'Date', 'Trip ID', 'Customer', 'Method', 'Reference', 'Amount']],
    body: params.payments.map((p) => [
      p.paymentCode, formatDateDDMMYYYY(p.paymentDate), p.tripCode, p.customerName,
      p.paymentMethod, p.transactionRef || '—', pdfMoney(p.amount),
    ]),
    foot: [[
      'TOTAL', `${params.payments.length}`, '', '', '', '',
      pdfMoney(params.payments.reduce((s, p) => s + p.amount, 0)),
    ]],
    theme: 'striped',
    headStyles: { fillColor: [15, 41, 66], fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8 },
  });
  drawPdfPageNumbers(doc, params.settings);
  doc.save(`Tripurari-Travels-Payments-${params.periodLabel.replace(/\s+/g, '-')}.pdf`);
}

// ---------- Printable Trip Invoice PDF ----------
export async function exportTripInvoicePDF(params: {
  settings: BusinessSettings;
  trip: Trip;
  payments: Payment[];
}) {
  const { settings, trip, payments } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logo = await loadLogoDataUrl(settings.logoUrl);
  const invNum = `${settings.invoicePrefix || 'TT-INV'}-${trip.tripCode}`;

  drawPdfHeader(doc, settings, 'TRIP INVOICE', invNum, logo);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text('BILL TO', 14, 42);
  doc.text('TRIP DETAILS', 115, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(trip.customerName, 14, 48);
  if (trip.customerMobile) doc.text(`Mobile: ${trip.customerMobile}`, 14, 53.5);
  doc.text(`Trip Date: ${formatDateDDMMYYYY(trip.tripDate)}`, 115, 48);
  doc.text(`Vehicle: ${trip.vehicleReg}`, 115, 53.5);
  doc.text(`Driver: ${trip.driverName}`, 115, 59);
  doc.text(`Status: ${trip.status.toUpperCase()}`, 115, 64.5);

  autoTable(doc, {
    startY: 72,
    head: [['Description', 'Odometer / Qty', 'Amount']],
    body: [
      [`Journey: ${trip.pickupLocation} to ${trip.destinationLocation}`, `${formatNumberIN(trip.startOdometer)} -> ${formatNumberIN(trip.endOdometer)} (${formatNumberIN(trip.totalKm)} km)`, pdfMoney(trip.agreedAmount)],
      ['Additional Charges (Toll / Waiting / Extra KM)', '—', pdfMoney(trip.additionalCharges)],
      ['Discount', '—', `- ${pdfMoney(trip.discount)}`],
    ],
    foot: [
      ['Final Trip Amount', '', pdfMoney(trip.finalAmount)],
      ['Total Payments Received', '', pdfMoney(trip.totalPaid)],
      ['Balance Due', '', pdfMoney(trip.remainingBalance)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 41, 66] },
    columnStyles: { 2: { halign: 'right' } },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
  });

  if (payments.length > 0) {
    const y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('Payment History', 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [['Receipt ID', 'Date', 'Method', 'Reference', 'Amount']],
      body: payments.map((p) => [
        p.paymentCode, formatDateDDMMYYYY(p.paymentDate), p.paymentMethod, p.transactionRef || '—', pdfMoney(p.amount),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [71, 85, 105], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      columnStyles: { 4: { halign: 'right' } },
    });
  }

  const endY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  if (settings.bankDetails) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('Bank / UPI Details:', 14, endY);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.bankDetails, 14, endY + 5);
  }
  if (settings.invoiceFooter) {
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(8);
    doc.text(settings.invoiceFooter, 14, 275);
  }

  drawPdfPageNumbers(doc, settings);
  doc.save(`Invoice-${invNum}.pdf`);
}

// ---------- Printable Payment Receipt PDF ----------
export async function exportPaymentReceiptPDF(params: {
  settings: BusinessSettings;
  payment: Payment;
  trip?: Trip;
}) {
  const { settings, payment, trip } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
  const logo = await loadLogoDataUrl(settings.logoUrl);
  drawPdfHeader(doc, settings, 'PAYMENT RECEIPT', payment.paymentCode, logo);

  autoTable(doc, {
    startY: 38,
    body: [
      ['Receipt Number', payment.paymentCode],
      ['Payment Date', formatDateDDMMYYYY(payment.paymentDate)],
      ['Received From', payment.customerName],
      ['Trip ID', payment.tripCode],
      ['Route', trip ? `${trip.pickupLocation} -> ${trip.destinationLocation}` : '—'],
      ['Payment Method', payment.paymentMethod],
      ['Transaction Reference', payment.transactionRef || '—'],
      ['Amount Received', pdfMoney(payment.amount)],
      ['Remaining Trip Balance', trip ? pdfMoney(trip.remainingBalance) : '—'],
    ],
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: { 0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 52 } },
  });

  const y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Authorized Signatory', doc.internal.pageSize.getWidth() - 14, y, { align: 'right' });
  doc.setTextColor(100, 116, 139);
  doc.text(settings.businessName || 'Tripurari Travels', doc.internal.pageSize.getWidth() - 14, y + 5, { align: 'right' });

  drawPdfPageNumbers(doc, settings);
  doc.save(`Receipt-${payment.paymentCode}.pdf`);
}

// ---------- Multi-Sheet Excel Export ----------
export function exportMonthlyExcel(params: {
  periodLabel: string;
  startDate: string;
  endDate: string;
  vehicles: Vehicle[];
  drivers: Driver[];
  trips: Trip[];
  payments: Payment[];
  expenses: Expense[];
  dutyRecords: DutyRecord[];
}) {
  const { periodLabel, startDate, endDate, vehicles, drivers, trips, payments, expenses, dutyRecords } = params;
  const wb = XLSX.utils.book_new();

  const summary = buildBusinessSummary(trips, payments, expenses, startDate, endDate);
  const summarySheet = XLSX.utils.json_to_sheet([
    { Metric: 'Report Period', Value: periodLabel },
    { Metric: 'Total Trips (Active)', Value: summary.completedTrips + summary.ongoingTrips },
    { Metric: 'Cancelled Trips', Value: summary.cancelledTrips },
    { Metric: 'Total Kilometres', Value: summary.totalKm },
    { Metric: 'Recognized Trip Revenue (INR)', Value: summary.billedRevenue },
    { Metric: 'Cash Collected (INR)', Value: summary.cashCollected },
    { Metric: 'Outstanding Customer Balance (INR)', Value: summary.outstandingAmount },
    { Metric: 'CNG Expense (INR)', Value: summary.cngExpense },
    { Metric: 'Petrol Expense (INR)', Value: summary.petrolExpense },
    { Metric: 'Diesel Expense (INR)', Value: summary.dieselExpense },
    { Metric: 'Servicing Expense (INR)', Value: summary.servicingExpense },
    { Metric: 'Repair Expense (INR)', Value: summary.repairExpense },
    { Metric: 'Other Vehicle Expenses (INR)', Value: summary.otherVehicleExpenses },
    { Metric: 'Total Vehicle Expenses (INR)', Value: summary.totalVehicleExpenses },
    { Metric: 'Other Business Expenses (INR)', Value: summary.otherBusinessExpenses },
    { Metric: 'Total Operating Expenses (INR)', Value: summary.totalOperatingExpenses },
    { Metric: 'Net Operating Profit (INR)', Value: summary.netOperatingProfit },
  ]);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

  const vRows = buildVehicleReportRows(vehicles, trips, expenses, payments, startDate, endDate);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      vRows.map((r) => ({
        'Vehicle No': r.vehicleReg,
        Model: r.model,
        'Assigned Driver': r.assignedDriver,
        Trips: r.totalTrips,
        'Working Days': r.workingDays,
        KM: r.totalKm,
        Revenue: r.revenue,
        Received: r.received,
        Pending: r.pending,
        CNG: r.cngExpense,
        Petrol: r.petrolExpense,
        Diesel: r.dieselExpense,
        Servicing: r.servicingExpense,
        Repair: r.repairExpense,
        Other: r.otherExpense,
        'Total Expenses': r.totalExpenses,
        'Operating Profit': r.operatingProfit,
      })),
    ),
    'Vehicle Report',
  );

  const dRows = buildDriverReportRows(drivers, trips, dutyRecords, startDate, endDate);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      dRows.map((d) => ({
        'Driver ID': d.driverCode,
        'Driver Name': d.driverName,
        Mobile: d.mobile,
        'Assigned Vehicle': d.assignedVehicle,
        'Working Days': d.workingDays,
        'Half Days': d.halfDays,
        Trips: d.totalTrips,
        KM: d.totalKm,
        'Revenue Generated': d.revenueGenerated,
        'Monthly Salary': d.monthlySalary,
      })),
    ),
    'Driver Report',
  );

  const periodTrips = trips.filter((t) => t.tripDate >= startDate && t.tripDate <= endDate);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      periodTrips.map((t) => ({
        'Trip ID': t.tripCode,
        Date: formatDateDDMMYYYY(t.tripDate),
        Customer: t.customerName,
        Mobile: t.customerMobile || '',
        Vehicle: t.vehicleReg,
        Driver: t.driverName,
        Pickup: t.pickupLocation,
        Destination: t.destinationLocation,
        'Start Odo': t.startOdometer,
        'End Odo': t.endOdometer,
        'Total KM': t.totalKm,
        Agreed: t.agreedAmount,
        'Add Charges': t.additionalCharges,
        Discount: t.discount,
        'Final Amount': t.finalAmount,
        Paid: t.totalPaid,
        Balance: t.remainingBalance,
        'Payment Status': isValidPaymentStatusLabel(t.paymentStatus),
        'Trip Status': t.status,
      })),
    ),
    'Trips',
  );

  const periodExpenses = expenses.filter((e) => e.expenseDate >= startDate && e.expenseDate <= endDate);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      periodExpenses.map((e) => ({
        'Expense ID': e.expenseCode,
        Date: formatDateDDMMYYYY(e.expenseDate),
        Scope: e.scope,
        Vehicle: e.vehicleReg || '',
        Category: e.category,
        'Sub-Category': e.subCategory,
        Description: e.description || '',
        'Fuel Qty': e.fuelQuantity || 0,
        'Unit Price': e.unitPrice || 0,
        'Total Amount': e.totalAmount,
        'Payment Method': e.paymentMethod,
        Vendor: e.vendorName || '',
      })),
    ),
    'Expenses',
  );

  const periodPayments = payments.filter((p) => p.paymentDate >= startDate && p.paymentDate <= endDate);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      periodPayments.map((p) => ({
        'Receipt ID': p.paymentCode,
        Date: formatDateDDMMYYYY(p.paymentDate),
        'Trip ID': p.tripCode,
        Customer: p.customerName,
        Amount: p.amount,
        Method: p.paymentMethod,
        Reference: p.transactionRef || '',
        Notes: p.notes || '',
      })),
    ),
    'Payments',
  );

  XLSX.writeFile(wb, `Tripurari-Travels-Report-${periodLabel.replace(/\s+/g, '-')}.xlsx`);
}

// Keep unused import check clean
export { formatINR };
