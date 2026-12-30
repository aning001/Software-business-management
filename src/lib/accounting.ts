import {
  Driver,
  DutyRecord,
  Expense,
  Payment,
  Trip,
  Vehicle,
} from '@/src/types/erp';
import { MONTH_SHORT_NAMES, isDateInRange, roundMoney } from './format';

export interface VehicleReportRow {
  vehicleId: string;
  vehicleReg: string;
  model: string;
  status: string;
  assignedDriver: string;
  totalTrips: number;
  workingDays: number;
  totalKm: number;
  revenue: number;
  received: number;
  pending: number;
  cngExpense: number;
  petrolExpense: number;
  dieselExpense: number;
  otherFuelExpense: number;
  servicingExpense: number;
  repairExpense: number;
  otherExpense: number;
  totalExpenses: number;
  operatingProfit: number;
}

export interface DriverReportRow {
  driverId: string;
  driverCode: string;
  driverName: string;
  mobile: string;
  assignedVehicle: string;
  workingDays: number;
  halfDays: number;
  tripDays: number;
  manualPresentDays: number;
  totalTrips: number;
  totalKm: number;
  revenueGenerated: number;
  monthlySalary: number;
}

export interface BusinessSummary {
  totalTrips: number;
  completedTrips: number;
  ongoingTrips: number;
  cancelledTrips: number;
  totalKm: number;
  billedRevenue: number;
  cashCollected: number;
  outstandingAmount: number;
  cngExpense: number;
  petrolExpense: number;
  dieselExpense: number;
  otherFuelExpense: number;
  totalFuelExpense: number;
  servicingExpense: number;
  repairExpense: number;
  otherVehicleExpenses: number;
  totalVehicleExpenses: number;
  otherBusinessExpenses: number;
  totalOperatingExpenses: number;
  netOperatingProfit: number;
}

const REPAIR_SUBCATS = new Set([
  'Engine Repair',
  'Tyre Replacement',
  'Battery',
  'Brake Repair',
  'Mechanical Repair',
]);

const SERVICING_SUBCATS = new Set(['Regular Servicing', 'Engine Oil', 'Washing']);

export function classifyExpenseBucket(exp: Expense):
  | 'cng'
  | 'petrol'
  | 'diesel'
  | 'otherFuel'
  | 'servicing'
  | 'repair'
  | 'otherVehicle'
  | 'business' {
  if (exp.scope === 'business' || exp.category === 'business') return 'business';
  if (exp.category === 'fuel') {
    if (exp.subCategory === 'CNG') return 'cng';
    if (exp.subCategory === 'Petrol') return 'petrol';
    if (exp.subCategory === 'Diesel') return 'diesel';
    return 'otherFuel';
  }
  if (exp.category === 'maintenance') {
    if (SERVICING_SUBCATS.has(exp.subCategory)) return 'servicing';
    if (REPAIR_SUBCATS.has(exp.subCategory)) return 'repair';
    return 'repair';
  }
  return 'otherVehicle';
}

/**
 * Counts unique working days for a driver within [startDate, endDate]:
 * - Unique dates of non-cancelled trips performed by the driver
 * - Plus manual duty records marked 'present'
 * - Half-days tracked separately (0.5 each)
 * - Manual 'absent' overrides remove that date from the working count
 */
export function calculateDriverWorkingDays(
  driverId: string,
  trips: Trip[],
  dutyRecords: DutyRecord[],
  startDate: string,
  endDate: string,
): { workingDays: number; halfDays: number; tripDays: number; manualPresentDays: number; dates: string[] } {
  const tripDateSet = new Set<string>();
  for (const t of trips) {
    if (t.driverId !== driverId || t.status === 'cancelled') continue;
    if (!isDateInRange(t.tripDate, startDate, endDate)) continue;
    tripDateSet.add(t.tripDate.slice(0, 10));
  }

  const absentSet = new Set<string>();
  const manualPresentSet = new Set<string>();
  const halfDaySet = new Set<string>();

  for (const d of dutyRecords) {
    if (d.driverId !== driverId) continue;
    if (!isDateInRange(d.dutyDate, startDate, endDate)) continue;
    const key = d.dutyDate.slice(0, 10);
    if (d.status === 'absent') {
      absentSet.add(key);
    } else if (d.status === 'half_day') {
      halfDaySet.add(key);
    } else {
      manualPresentSet.add(key);
    }
  }

  const combinedFull = new Set<string>();
  for (const d of tripDateSet) {
    if (!absentSet.has(d)) combinedFull.add(d);
  }
  for (const d of manualPresentSet) {
    if (!absentSet.has(d)) combinedFull.add(d);
  }

  // Only count half_day if not already counted as a full trip/present day or absent
  const effectiveHalfDays = Array.from(halfDaySet).filter(
    (d) => !absentSet.has(d) && !combinedFull.has(d),
  ).length;

  const extraManual = Array.from(manualPresentSet).filter(
    (d) => !absentSet.has(d) && !tripDateSet.has(d),
  ).length;

  return {
    workingDays: combinedFull.size + effectiveHalfDays * 0.5,
    halfDays: effectiveHalfDays,
    tripDays: tripDateSet.size,
    manualPresentDays: extraManual,
    dates: Array.from(combinedFull).sort(),
  };
}

export function buildVehicleReportRows(
  vehicles: Vehicle[],
  trips: Trip[],
  expenses: Expense[],
  payments: Payment[],
  startDate: string,
  endDate: string,
): VehicleReportRow[] {
  const tripIdToVehicle = new Map<string, string>();
  for (const t of trips) {
    tripIdToVehicle.set(t.id, t.vehicleId);
  }

  return vehicles.map((v) => {
    const vTrips = trips.filter(
      (t) => t.vehicleId === v.id && t.status !== 'cancelled' && isDateInRange(t.tripDate, startDate, endDate),
    );
    const vExpenses = expenses.filter(
      (e) => e.scope === 'vehicle' && e.vehicleId === v.id && isDateInRange(e.expenseDate, startDate, endDate),
    );
    const vTripIds = new Set(vTrips.map((t) => t.id));
    const receivedFromTrips = vTrips.reduce((s, t) => s + (t.totalPaid || 0), 0);
    // Cash collected in range specifically linked to this vehicle's trips (regardless of trip date)
    const periodPayments = payments
      .filter((p) => tripIdToVehicle.get(p.tripId) === v.id && isDateInRange(p.paymentDate, startDate, endDate))
      .reduce((s, p) => s + p.amount, 0);

    const uniqueDays = new Set(vTrips.map((t) => t.tripDate.slice(0, 10))).size;
    const totalKm = roundMoney(vTrips.reduce((s, t) => s + (t.totalKm || 0), 0));
    const revenue = roundMoney(vTrips.reduce((s, t) => s + (t.finalAmount || 0), 0));
    const pending = roundMoney(vTrips.reduce((s, t) => s + (t.remainingBalance || 0), 0));
    const received = roundMoney(periodPayments > 0 || vTripIds.size === 0 ? periodPayments : receivedFromTrips);

    let cngExpense = 0;
    let petrolExpense = 0;
    let dieselExpense = 0;
    let otherFuelExpense = 0;
    let servicingExpense = 0;
    let repairExpense = 0;
    let otherExpense = 0;

    for (const e of vExpenses) {
      const bucket = classifyExpenseBucket(e);
      if (bucket === 'cng') cngExpense += e.totalAmount;
      else if (bucket === 'petrol') petrolExpense += e.totalAmount;
      else if (bucket === 'diesel') dieselExpense += e.totalAmount;
      else if (bucket === 'otherFuel') otherFuelExpense += e.totalAmount;
      else if (bucket === 'servicing') servicingExpense += e.totalAmount;
      else if (bucket === 'repair') repairExpense += e.totalAmount;
      else otherExpense += e.totalAmount;
    }

    const totalExpenses = roundMoney(
      cngExpense + petrolExpense + dieselExpense + otherFuelExpense + servicingExpense + repairExpense + otherExpense,
    );

    return {
      vehicleId: v.id,
      vehicleReg: v.regNumber,
      model: v.model,
      status: v.status,
      assignedDriver: v.currentDriverName || 'Unassigned',
      totalTrips: vTrips.length,
      workingDays: uniqueDays,
      totalKm,
      revenue,
      received: roundMoney(receivedFromTrips),
      pending,
      cngExpense: roundMoney(cngExpense),
      petrolExpense: roundMoney(petrolExpense),
      dieselExpense: roundMoney(dieselExpense),
      otherFuelExpense: roundMoney(otherFuelExpense),
      servicingExpense: roundMoney(servicingExpense),
      repairExpense: roundMoney(repairExpense),
      otherExpense: roundMoney(otherExpense),
      totalExpenses,
      operatingProfit: roundMoney(revenue - totalExpenses),
    };
  });
}

export function buildDriverReportRows(
  drivers: Driver[],
  trips: Trip[],
  dutyRecords: DutyRecord[],
  startDate: string,
  endDate: string,
): DriverReportRow[] {
  return drivers.map((d) => {
    const dTrips = trips.filter(
      (t) => t.driverId === d.id && t.status !== 'cancelled' && isDateInRange(t.tripDate, startDate, endDate),
    );
    const work = calculateDriverWorkingDays(d.id, trips, dutyRecords, startDate, endDate);
    return {
      driverId: d.id,
      driverCode: d.driverCode,
      driverName: d.fullName,
      mobile: d.mobile,
      assignedVehicle: d.assignedVehicleReg || 'Unassigned',
      workingDays: work.workingDays,
      halfDays: work.halfDays,
      tripDays: work.tripDays,
      manualPresentDays: work.manualPresentDays,
      totalTrips: dTrips.length,
      totalKm: roundMoney(dTrips.reduce((s, t) => s + (t.totalKm || 0), 0)),
      revenueGenerated: roundMoney(dTrips.reduce((s, t) => s + (t.finalAmount || 0), 0)),
      monthlySalary: roundMoney(d.monthlySalary || 0),
    };
  });
}

export function buildBusinessSummary(
  trips: Trip[],
  payments: Payment[],
  expenses: Expense[],
  startDate: string,
  endDate: string,
): BusinessSummary {
  const periodTrips = trips.filter((t) => isDateInRange(t.tripDate, startDate, endDate));
  const activeTrips = periodTrips.filter((t) => t.status !== 'cancelled');
  const completedTrips = periodTrips.filter((t) => t.status === 'completed').length;
  const ongoingTrips = periodTrips.filter((t) => t.status === 'ongoing').length;
  const cancelledTrips = periodTrips.filter((t) => t.status === 'cancelled').length;

  const cancelledTripIds = new Set(periodTrips.filter((t) => t.status === 'cancelled').map((t) => t.id));
  const periodPayments = payments.filter(
    (p) => !cancelledTripIds.has(p.tripId) && isDateInRange(p.paymentDate, startDate, endDate),
  );
  const periodExpenses = expenses.filter((e) => isDateInRange(e.expenseDate, startDate, endDate));

  const billedRevenue = roundMoney(activeTrips.reduce((s, t) => s + (t.finalAmount || 0), 0));
  const cashCollected = roundMoney(periodPayments.reduce((s, p) => s + (p.amount || 0), 0));
  const outstandingAmount = roundMoney(activeTrips.reduce((s, t) => s + (t.remainingBalance || 0), 0));
  const totalKm = roundMoney(activeTrips.reduce((s, t) => s + (t.totalKm || 0), 0));

  let cngExpense = 0;
  let petrolExpense = 0;
  let dieselExpense = 0;
  let otherFuelExpense = 0;
  let servicingExpense = 0;
  let repairExpense = 0;
  let otherVehicleExpenses = 0;
  let otherBusinessExpenses = 0;

  for (const e of periodExpenses) {
    const bucket = classifyExpenseBucket(e);
    if (bucket === 'cng') cngExpense += e.totalAmount;
    else if (bucket === 'petrol') petrolExpense += e.totalAmount;
    else if (bucket === 'diesel') dieselExpense += e.totalAmount;
    else if (bucket === 'otherFuel') otherFuelExpense += e.totalAmount;
    else if (bucket === 'servicing') servicingExpense += e.totalAmount;
    else if (bucket === 'repair') repairExpense += e.totalAmount;
    else if (bucket === 'otherVehicle') otherVehicleExpenses += e.totalAmount;
    else otherBusinessExpenses += e.totalAmount;
  }

  const totalFuelExpense = roundMoney(cngExpense + petrolExpense + dieselExpense + otherFuelExpense);
  const totalVehicleExpenses = roundMoney(
    totalFuelExpense + servicingExpense + repairExpense + otherVehicleExpenses,
  );
  const totalOperatingExpenses = roundMoney(totalVehicleExpenses + otherBusinessExpenses);
  const netOperatingProfit = roundMoney(billedRevenue - totalOperatingExpenses);

  return {
    totalTrips: periodTrips.length,
    completedTrips,
    ongoingTrips,
    cancelledTrips,
    totalKm,
    billedRevenue,
    cashCollected,
    outstandingAmount,
    cngExpense: roundMoney(cngExpense),
    petrolExpense: roundMoney(petrolExpense),
    dieselExpense: roundMoney(dieselExpense),
    otherFuelExpense: roundMoney(otherFuelExpense),
    totalFuelExpense,
    servicingExpense: roundMoney(servicingExpense),
    repairExpense: roundMoney(repairExpense),
    otherVehicleExpenses: roundMoney(otherVehicleExpenses),
    totalVehicleExpenses,
    otherBusinessExpenses: roundMoney(otherBusinessExpenses),
    totalOperatingExpenses,
    netOperatingProfit,
  };
}

export function buildYearlyMonthlySeries(
  year: number,
  trips: Trip[],
  expenses: Expense[],
): Array<{ month: string; revenue: number; expenses: number; profit: number; trips: number }> {
  return MONTH_SHORT_NAMES.map((label, idx) => {
    const m = String(idx + 1).padStart(2, '0');
    const prefix = `${year}-${m}`;
    const mTrips = trips.filter((t) => t.status !== 'cancelled' && t.tripDate.startsWith(prefix));
    const mExp = expenses.filter((e) => e.expenseDate.startsWith(prefix));
    const revenue = roundMoney(mTrips.reduce((s, t) => s + t.finalAmount, 0));
    const expTotal = roundMoney(mExp.reduce((s, e) => s + e.totalAmount, 0));
    return {
      month: label,
      revenue,
      expenses: expTotal,
      profit: roundMoney(revenue - expTotal),
      trips: mTrips.length,
    };
  });
}

export function computeTripFinancials(params: {
  startOdometer: number;
  endOdometer: number;
  agreedAmount: number;
  additionalCharges: number;
  discount: number;
  totalPaid: number;
}) {
  const totalKm = roundMoney(Math.max(0, params.endOdometer - params.startOdometer));
  const finalAmount = roundMoney(
    Math.max(0, params.agreedAmount + params.additionalCharges - params.discount),
  );
  const clampedPaid = roundMoney(Math.max(0, params.totalPaid));
  const remainingBalance = roundMoney(Math.max(0, finalAmount - clampedPaid));
  const paymentStatus: 'paid' | 'partial' | 'unpaid' =
    finalAmount > 0 && remainingBalance <= 0.01
      ? 'paid'
      : clampedPaid > 0
        ? 'partial'
        : 'unpaid';
  return { totalKm, finalAmount, totalPaid: clampedPaid, remainingBalance, paymentStatus };
}
