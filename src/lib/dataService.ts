import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AssignmentHistory,
  AuditLog,
  BusinessSettings,
  Customer,
  Driver,
  DutyRecord,
  Expense,
  Payment,
  Trip,
  Vehicle,
} from '@/src/types/erp';
import { computeTripFinancials } from './accounting';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { makeCode, makeId, roundMoney, sanitizeStr, todayISO } from './format';

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  businessName: 'Tripurari Travels',
  tagline: 'Commercial Fleet & Passenger Transport Services',
  logoUrl: '/src/assets/images/tripurari_logo_1798429832437.jpg',
  address: 'Main Depot & Office, India',
  phone: '',
  email: 'enterprisessaradha779@gmail.com',
  gstNumber: '',
  currency: 'INR',
  dateFormat: 'DD-MM-YYYY',
  financialYear: '2026-27',
  invoicePrefix: 'TT-INV',
  invoiceFooter: 'Thank you for travelling with Tripurari Travels. Subject to local jurisdiction.',
  bankDetails: '',
  demoDataLoaded: false,
  googleFolderId: '',
  googleFolderUrl: '',
  googleSheetId: '',
  googleSheetUrl: '',
  googleSummaryDocId: '',
  googleSummaryDocUrl: '',
  googleAutoSync: false,
  googleLastSyncedAt: '',
};

function currentAdminEmail(): string {
  return auth.currentUser?.email || 'admin';
}

export async function logAudit(params: {
  entityType: AuditLog['entityType'];
  entityId: string;
  action: AuditLog['action'];
  summary: string;
  amount?: number;
}) {
  const id = makeId('log');
  const payload: Record<string, unknown> = {
    id,
    entityType: params.entityType,
    entityId: sanitizeStr(params.entityId, 128),
    action: params.action,
    summary: sanitizeStr(params.summary, 300),
    performedBy: sanitizeStr(currentAdminEmail(), 160),
    createdAt: serverTimestamp(),
  };
  if (typeof params.amount === 'number' && Number.isFinite(params.amount) && params.amount >= 0) {
    payload.amount = roundMoney(params.amount);
  }
  try {
    await setDoc(doc(db, 'auditLogs', id), payload);
  } catch (err) {
    console.warn('Audit log write warning:', err);
  }
}

export async function ensureAdminDoc(uid: string, email: string, displayName: string) {
  const ref = doc(db, 'admins', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        email: sanitizeStr(email, 160),
        displayName: sanitizeStr(displayName || 'Administrator', 120),
        role: 'admin',
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: sanitizeStr(displayName || snap.data().displayName || 'Administrator', 120),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${uid}`);
  }
}

export interface AllERPData {
  settings: BusinessSettings;
  vehicles: Vehicle[];
  drivers: Driver[];
  assignments: AssignmentHistory[];
  customers: Customer[];
  trips: Trip[];
  payments: Payment[];
  expenses: Expense[];
  dutyRecords: DutyRecord[];
  auditLogs: AuditLog[];
}

export async function fetchAllERPData(): Promise<AllERPData> {
  const fetchCol = async <T,>(name: string, maxDocs = 1000): Promise<T[]> => {
    try {
      const snap = await getDocs(query(collection(db, name), limit(maxDocs)));
      return snap.docs.map((d) => d.data() as T);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, name);
    }
  };

  let settings: BusinessSettings = { ...DEFAULT_BUSINESS_SETTINGS };
  try {
    const sSnap = await getDoc(doc(db, 'settings', 'business'));
    if (sSnap.exists()) {
      settings = { ...DEFAULT_BUSINESS_SETTINGS, ...(sSnap.data() as BusinessSettings) };
    } else {
      await setDoc(doc(db, 'settings', 'business'), {
        ...DEFAULT_BUSINESS_SETTINGS,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/business');
  }

  const [vehicles, drivers, assignments, customers, trips, payments, expenses, dutyRecords, auditLogs] =
    await Promise.all([
      fetchCol<Vehicle>('vehicles', 500),
      fetchCol<Driver>('drivers', 500),
      fetchCol<AssignmentHistory>('assignments', 1000),
      fetchCol<Customer>('customers', 1000),
      fetchCol<Trip>('trips', 2000),
      fetchCol<Payment>('payments', 2000),
      fetchCol<Expense>('expenses', 2000),
      fetchCol<DutyRecord>('dutyRecords', 2000),
      fetchCol<AuditLog>('auditLogs', 200),
    ]);

  return {
    settings,
    vehicles: vehicles.sort((a, b) => a.regNumber.localeCompare(b.regNumber)),
    drivers: drivers.sort((a, b) => a.fullName.localeCompare(b.fullName)),
    assignments: assignments.sort((a, b) => b.assignedFrom.localeCompare(a.assignedFrom)),
    customers: customers.sort((a, b) => a.name.localeCompare(b.name)),
    trips: trips.sort((a, b) => b.tripDate.localeCompare(a.tripDate) || b.tripCode.localeCompare(a.tripCode)),
    payments: payments.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.paymentCode.localeCompare(a.paymentCode)),
    expenses: expenses.sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.expenseCode.localeCompare(a.expenseCode)),
    dutyRecords: dutyRecords.sort((a, b) => b.dutyDate.localeCompare(a.dutyDate)),
    auditLogs: auditLogs.sort((a, b) => {
      const ta = getTimeMs(a.createdAt);
      const tb = getTimeMs(b.createdAt);
      return tb - ta;
    }),
  };
}

function getTimeMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string' || typeof val === 'number') {
    return new Date(val).getTime() || 0;
  }
  return 0;
}

// ---------- Business Settings ----------
export async function saveBusinessSettings(input: Partial<BusinessSettings>) {
  const payload = {
    businessName: sanitizeStr(input.businessName || 'Tripurari Travels', 120),
    tagline: sanitizeStr(input.tagline, 160),
    logoUrl: sanitizeStr(input.logoUrl, 500),
    address: sanitizeStr(input.address, 400),
    phone: sanitizeStr(input.phone, 40),
    email: sanitizeStr(input.email, 160),
    gstNumber: sanitizeStr(input.gstNumber, 40),
    currency: 'INR' as const,
    dateFormat: 'DD-MM-YYYY' as const,
    financialYear: sanitizeStr(input.financialYear, 20),
    invoicePrefix: sanitizeStr(input.invoicePrefix, 20),
    invoiceFooter: sanitizeStr(input.invoiceFooter, 400),
    bankDetails: sanitizeStr(input.bankDetails, 400),
    demoDataLoaded: Boolean(input.demoDataLoaded),
    googleFolderId: sanitizeStr(input.googleFolderId, 200),
    googleFolderUrl: sanitizeStr(input.googleFolderUrl, 500),
    googleSheetId: sanitizeStr(input.googleSheetId, 200),
    googleSheetUrl: sanitizeStr(input.googleSheetUrl, 500),
    googleSummaryDocId: sanitizeStr(input.googleSummaryDocId, 200),
    googleSummaryDocUrl: sanitizeStr(input.googleSummaryDocUrl, 500),
    googleAutoSync: Boolean(input.googleAutoSync),
    googleLastSyncedAt: sanitizeStr(input.googleLastSyncedAt, 60),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'settings', 'business'), payload);
    await logAudit({
      entityType: 'settings',
      entityId: 'business',
      action: 'update',
      summary: `Updated business settings (${payload.businessName})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/business');
  }
}

export async function saveGoogleWorkspaceSettings(
  current: BusinessSettings,
  patch: Partial<
    Pick<
      BusinessSettings,
      | 'googleFolderId'
      | 'googleFolderUrl'
      | 'googleSheetId'
      | 'googleSheetUrl'
      | 'googleSummaryDocId'
      | 'googleSummaryDocUrl'
      | 'googleAutoSync'
      | 'googleLastSyncedAt'
    >
  >,
  auditSummary?: string,
) {
  const merged: BusinessSettings = { ...DEFAULT_BUSINESS_SETTINGS, ...current, ...patch };
  const payload = {
    businessName: sanitizeStr(merged.businessName || 'Tripurari Travels', 120),
    tagline: sanitizeStr(merged.tagline, 160),
    logoUrl: sanitizeStr(merged.logoUrl, 500),
    address: sanitizeStr(merged.address, 400),
    phone: sanitizeStr(merged.phone, 40),
    email: sanitizeStr(merged.email, 160),
    gstNumber: sanitizeStr(merged.gstNumber, 40),
    currency: 'INR' as const,
    dateFormat: 'DD-MM-YYYY' as const,
    financialYear: sanitizeStr(merged.financialYear, 20),
    invoicePrefix: sanitizeStr(merged.invoicePrefix, 20),
    invoiceFooter: sanitizeStr(merged.invoiceFooter, 400),
    bankDetails: sanitizeStr(merged.bankDetails, 400),
    demoDataLoaded: Boolean(merged.demoDataLoaded),
    googleFolderId: sanitizeStr(merged.googleFolderId, 200),
    googleFolderUrl: sanitizeStr(merged.googleFolderUrl, 500),
    googleSheetId: sanitizeStr(merged.googleSheetId, 200),
    googleSheetUrl: sanitizeStr(merged.googleSheetUrl, 500),
    googleSummaryDocId: sanitizeStr(merged.googleSummaryDocId, 200),
    googleSummaryDocUrl: sanitizeStr(merged.googleSummaryDocUrl, 500),
    googleAutoSync: Boolean(merged.googleAutoSync),
    googleLastSyncedAt: sanitizeStr(merged.googleLastSyncedAt, 60),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'settings', 'business'), payload);
    if (auditSummary) {
      await logAudit({
        entityType: 'settings',
        entityId: 'business',
        action: 'update',
        summary: auditSummary,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/business');
  }
}

// ---------- Vehicles ----------
export async function saveVehicle(
  input: Omit<Vehicle, 'id' | 'vehicleCode' | 'createdAt' | 'updatedAt' | 'isDemo'> & {
    id?: string;
    vehicleCode?: string;
    isDemo?: boolean;
  },
  existingCount: number,
): Promise<string> {
  const isEdit = Boolean(input.id);
  const id = input.id || makeId('veh');
  const vehicleCode = input.vehicleCode || makeCode('VEH', existingCount);

  const fields = {
    vehicleCode: sanitizeStr(vehicleCode, 32),
    regNumber: sanitizeStr(input.regNumber.toUpperCase(), 32),
    model: sanitizeStr(input.model, 100),
    category: input.category,
    fuelType: input.fuelType,
    regDate: sanitizeStr(input.regDate, 20),
    insuranceExpiry: sanitizeStr(input.insuranceExpiry, 20),
    fitnessExpiry: sanitizeStr(input.fitnessExpiry, 20),
    permitExpiry: sanitizeStr(input.permitExpiry, 20),
    currentDriverId: sanitizeStr(input.currentDriverId, 128),
    currentDriverName: sanitizeStr(input.currentDriverName, 120),
    status: input.status,
    notes: sanitizeStr(input.notes, 1000),
    isDemo: Boolean(input.isDemo),
  };

  try {
    if (isEdit) {
      await updateDoc(doc(db, 'vehicles', id), {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'vehicles', id), {
        id,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit({
      entityType: 'vehicle',
      entityId: id,
      action: isEdit ? 'update' : 'create',
      summary: `${isEdit ? 'Updated' : 'Added'} vehicle ${fields.regNumber} (${fields.model})`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `vehicles/${id}`);
  }
}

export async function deleteVehicle(id: string, regNumber: string) {
  try {
    await deleteDoc(doc(db, 'vehicles', id));
    await logAudit({
      entityType: 'vehicle',
      entityId: id,
      action: 'delete',
      summary: `Deleted vehicle ${regNumber}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `vehicles/${id}`);
  }
}

export async function assignDriverToVehicle(params: {
  vehicle: Vehicle;
  newDriver: Driver | null;
  allDrivers: Driver[];
  allAssignments: AssignmentHistory[];
  effectiveDate: string;
  notes?: string;
}) {
  const { vehicle, newDriver, allDrivers, allAssignments, effectiveDate, notes } = params;
  const batch = writeBatch(db);
  const dateStr = effectiveDate || todayISO();

  // Close open assignment records for this vehicle
  for (const a of allAssignments) {
    if (a.vehicleId === vehicle.id && !a.assignedTo) {
      batch.update(doc(db, 'assignments', a.id), {
        assignedTo: dateStr,
        updatedAt: serverTimestamp(),
      });
    }
  }

  // Clear previous driver's assignedVehicleId if they were assigned to this vehicle
  if (vehicle.currentDriverId && vehicle.currentDriverId !== newDriver?.id) {
    const prevDriver = allDrivers.find((d) => d.id === vehicle.currentDriverId);
    if (prevDriver && prevDriver.assignedVehicleId === vehicle.id) {
      batch.update(doc(db, 'drivers', prevDriver.id), {
        assignedVehicleId: '',
        assignedVehicleReg: '',
        updatedAt: serverTimestamp(),
      });
    }
  }

  // Update vehicle document
  batch.update(doc(db, 'vehicles', vehicle.id), {
    currentDriverId: newDriver?.id || '',
    currentDriverName: newDriver?.fullName || '',
    updatedAt: serverTimestamp(),
  });

  if (newDriver) {
    // Also close any open assignment for newDriver on a different vehicle
    for (const a of allAssignments) {
      if (a.driverId === newDriver.id && a.vehicleId !== vehicle.id && !a.assignedTo) {
        batch.update(doc(db, 'assignments', a.id), {
          assignedTo: dateStr,
          updatedAt: serverTimestamp(),
        });
      }
    }
    // Update newDriver's assigned vehicle
    batch.update(doc(db, 'drivers', newDriver.id), {
      assignedVehicleId: vehicle.id,
      assignedVehicleReg: vehicle.regNumber,
      updatedAt: serverTimestamp(),
    });
    // Create new history entry
    const assignId = makeId('asg');
    batch.set(doc(db, 'assignments', assignId), {
      id: assignId,
      vehicleId: vehicle.id,
      vehicleReg: vehicle.regNumber,
      driverId: newDriver.id,
      driverName: newDriver.fullName,
      assignedFrom: dateStr,
      assignedTo: '',
      notes: sanitizeStr(notes, 500),
      isDemo: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    await logAudit({
      entityType: 'vehicle',
      entityId: vehicle.id,
      action: 'update',
      summary: newDriver
        ? `Assigned driver ${newDriver.fullName} to ${vehicle.regNumber}`
        : `Unassigned driver from ${vehicle.regNumber}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `vehicles/${vehicle.id}`);
  }
}

// ---------- Drivers ----------
export async function saveDriver(
  input: Omit<Driver, 'id' | 'driverCode' | 'createdAt' | 'updatedAt' | 'isDemo'> & {
    id?: string;
    driverCode?: string;
    isDemo?: boolean;
  },
  existingCount: number,
): Promise<string> {
  const isEdit = Boolean(input.id);
  const id = input.id || makeId('drv');
  const driverCode = input.driverCode || makeCode('DRV', existingCount);

  const fields = {
    driverCode: sanitizeStr(driverCode, 32),
    fullName: sanitizeStr(input.fullName, 120),
    mobile: sanitizeStr(input.mobile, 20),
    address: sanitizeStr(input.address, 400),
    licenseNumber: sanitizeStr(input.licenseNumber, 40),
    licenseExpiry: sanitizeStr(input.licenseExpiry, 20),
    joiningDate: sanitizeStr(input.joiningDate, 20),
    assignedVehicleId: sanitizeStr(input.assignedVehicleId, 128),
    assignedVehicleReg: sanitizeStr(input.assignedVehicleReg, 32),
    monthlySalary: Math.max(0, roundMoney(Number(input.monthlySalary || 0))),
    status: input.status,
    notes: sanitizeStr(input.notes, 1000),
    isDemo: Boolean(input.isDemo),
  };

  try {
    if (isEdit) {
      await updateDoc(doc(db, 'drivers', id), {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'drivers', id), {
        id,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit({
      entityType: 'driver',
      entityId: id,
      action: isEdit ? 'update' : 'create',
      summary: `${isEdit ? 'Updated' : 'Added'} driver ${fields.fullName}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `drivers/${id}`);
  }
}

export async function deleteDriver(id: string, name: string) {
  try {
    await deleteDoc(doc(db, 'drivers', id));
    await logAudit({
      entityType: 'driver',
      entityId: id,
      action: 'delete',
      summary: `Deleted driver ${name}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `drivers/${id}`);
  }
}

// ---------- Duty Records ----------
export async function saveDutyRecord(input: {
  id?: string;
  driverId: string;
  driverName: string;
  vehicleId?: string;
  vehicleReg?: string;
  dutyDate: string;
  status: DutyRecord['status'];
  notes?: string;
  isDemo?: boolean;
}) {
  const isEdit = Boolean(input.id);
  const id = input.id || makeId('dty');
  const payload = {
    vehicleId: sanitizeStr(input.vehicleId, 128),
    vehicleReg: sanitizeStr(input.vehicleReg, 32),
    dutyDate: sanitizeStr(input.dutyDate, 20),
    status: input.status,
    notes: sanitizeStr(input.notes, 500),
  };
  try {
    if (isEdit) {
      await updateDoc(doc(db, 'dutyRecords', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'dutyRecords', id), {
        id,
        driverId: sanitizeStr(input.driverId, 128),
        driverName: sanitizeStr(input.driverName, 120),
        ...payload,
        isDemo: Boolean(input.isDemo),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit({
      entityType: 'duty',
      entityId: id,
      action: isEdit ? 'update' : 'create',
      summary: `Duty record for ${input.driverName} on ${input.dutyDate} (${input.status})`,
    });
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `dutyRecords/${id}`);
  }
}

export async function deleteDutyRecord(id: string) {
  try {
    await deleteDoc(doc(db, 'dutyRecords', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `dutyRecords/${id}`);
  }
}

// ---------- Customers ----------
export async function saveCustomer(
  input: Omit<Customer, 'id' | 'customerCode' | 'createdAt' | 'updatedAt' | 'isDemo'> & {
    id?: string;
    customerCode?: string;
    isDemo?: boolean;
  },
  existingCount: number,
): Promise<string> {
  const isEdit = Boolean(input.id);
  const id = input.id || makeId('cust');
  const customerCode = input.customerCode || makeCode('CUST', existingCount);

  const fields = {
    customerCode: sanitizeStr(customerCode, 32),
    name: sanitizeStr(input.name, 120),
    mobile: sanitizeStr(input.mobile, 20),
    address: sanitizeStr(input.address, 400),
    businessName: sanitizeStr(input.businessName, 160),
    notes: sanitizeStr(input.notes, 1000),
    isDemo: Boolean(input.isDemo),
  };

  try {
    if (isEdit) {
      await updateDoc(doc(db, 'customers', id), {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'customers', id), {
        id,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit({
      entityType: 'customer',
      entityId: id,
      action: isEdit ? 'update' : 'create',
      summary: `${isEdit ? 'Updated' : 'Added'} customer ${fields.name}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `customers/${id}`);
  }
}

export async function deleteCustomer(id: string, name: string) {
  try {
    await deleteDoc(doc(db, 'customers', id));
    await logAudit({
      entityType: 'customer',
      entityId: id,
      action: 'delete',
      summary: `Deleted customer ${name}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `customers/${id}`);
  }
}

// ---------- Trips ----------
export async function saveTrip(params: {
  id?: string;
  tripCode?: string;
  tripDate: string;
  customerId: string;
  customerName: string;
  customerMobile?: string;
  vehicleId: string;
  vehicleReg: string;
  driverId: string;
  driverName: string;
  pickupLocation: string;
  destinationLocation: string;
  startOdometer: number;
  endOdometer: number;
  agreedAmount: number;
  additionalCharges: number;
  discount: number;
  status: Trip['status'];
  cancelReason?: string;
  notes?: string;
  initialPaymentAmount?: number;
  initialPaymentMethod?: Payment['paymentMethod'];
  initialPaymentRef?: string;
  existingPaymentsTotal?: number;
  existingTripCount: number;
  existingPaymentCount: number;
  isDemo?: boolean;
}): Promise<string> {
  const isEdit = Boolean(params.id);
  const id = params.id || makeId('trp');
  const tripCode = params.tripCode || makeCode('TRP', params.existingTripCount);

  const initialPay = !isEdit ? Math.max(0, roundMoney(params.initialPaymentAmount || 0)) : 0;
  const currentPaid = isEdit ? Math.max(0, roundMoney(params.existingPaymentsTotal || 0)) : initialPay;

  const financials = computeTripFinancials({
    startOdometer: params.startOdometer,
    endOdometer: params.endOdometer,
    agreedAmount: params.agreedAmount,
    additionalCharges: params.additionalCharges,
    discount: params.discount,
    totalPaid: currentPaid,
  });

  const fields = {
    tripDate: sanitizeStr(params.tripDate, 20),
    customerId: sanitizeStr(params.customerId, 128),
    customerName: sanitizeStr(params.customerName, 120),
    customerMobile: sanitizeStr(params.customerMobile, 20),
    vehicleId: sanitizeStr(params.vehicleId, 128),
    vehicleReg: sanitizeStr(params.vehicleReg, 32),
    driverId: sanitizeStr(params.driverId, 128),
    driverName: sanitizeStr(params.driverName, 120),
    pickupLocation: sanitizeStr(params.pickupLocation, 200),
    destinationLocation: sanitizeStr(params.destinationLocation, 200),
    startOdometer: Math.max(0, roundMoney(params.startOdometer)),
    endOdometer: Math.max(0, roundMoney(params.endOdometer)),
    totalKm: financials.totalKm,
    agreedAmount: Math.max(0, roundMoney(params.agreedAmount)),
    additionalCharges: Math.max(0, roundMoney(params.additionalCharges)),
    discount: Math.max(0, roundMoney(params.discount)),
    finalAmount: financials.finalAmount,
    totalPaid: financials.totalPaid,
    remainingBalance: financials.remainingBalance,
    paymentStatus: financials.paymentStatus,
    status: params.status,
    cancelReason: sanitizeStr(params.cancelReason, 400),
    notes: sanitizeStr(params.notes, 1000),
    isDemo: Boolean(params.isDemo),
  };

  try {
    const batch = writeBatch(db);
    if (isEdit) {
      batch.update(doc(db, 'trips', id), {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'trips', id), {
        id,
        tripCode: sanitizeStr(tripCode, 32),
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (initialPay > 0) {
        const payId = makeId('pay');
        const payCode = makeCode('PAY', params.existingPaymentCount);
        batch.set(doc(db, 'payments', payId), {
          id: payId,
          paymentCode: payCode,
          tripId: id,
          tripCode,
          customerId: fields.customerId,
          customerName: fields.customerName,
          paymentDate: fields.tripDate,
          amount: initialPay,
          paymentMethod: params.initialPaymentMethod || 'Cash',
          transactionRef: sanitizeStr(params.initialPaymentRef, 120),
          idempotencyKey: `${id}_initial_${initialPay}`,
          notes: 'Initial payment recorded with trip',
          isDemo: Boolean(params.isDemo),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    await logAudit({
      entityType: 'trip',
      entityId: id,
      action: isEdit ? 'update' : 'create',
      summary: `${isEdit ? 'Updated' : 'Created'} trip ${tripCode} (${fields.customerName}: ${fields.pickupLocation} -> ${fields.destinationLocation})`,
      amount: fields.finalAmount,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `trips/${id}`);
  }
}

export async function cancelTrip(trip: Trip, reason: string) {
  try {
    await updateDoc(doc(db, 'trips', trip.id), {
      status: 'cancelled',
      cancelReason: sanitizeStr(reason, 400),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      entityType: 'trip',
      entityId: trip.id,
      action: 'cancel',
      summary: `Cancelled trip ${trip.tripCode}${reason ? `: ${reason}` : ''}`,
      amount: trip.finalAmount,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `trips/${trip.id}`);
  }
}

export async function deleteTrip(trip: Trip, linkedPayments: Payment[]) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'trips', trip.id));
  for (const p of linkedPayments) {
    batch.delete(doc(db, 'payments', p.id));
  }
  try {
    await batch.commit();
    await logAudit({
      entityType: 'trip',
      entityId: trip.id,
      action: 'delete',
      summary: `Deleted trip ${trip.tripCode} and ${linkedPayments.length} linked payment(s)`,
      amount: trip.finalAmount,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `trips/${trip.id}`);
  }
}

// ---------- Payments ----------
export async function recordPayment(params: {
  trip: Trip;
  paymentDate: string;
  amount: number;
  paymentMethod: Payment['paymentMethod'];
  transactionRef?: string;
  notes?: string;
  existingPayments: Payment[];
  existingPaymentCount: number;
}): Promise<string> {
  const amount = roundMoney(params.amount);
  if (amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  // Prevent duplicate payment submissions (same trip, amount, date, and method or same ref)
  const cleanRef = sanitizeStr(params.transactionRef, 120).toLowerCase();
  const duplicate = params.existingPayments.find((p) => {
    if (p.tripId !== params.trip.id) return false;
    if (cleanRef && (p.transactionRef || '').toLowerCase() === cleanRef) return true;
    return (
      p.paymentDate === params.paymentDate &&
      Math.abs(p.amount - amount) < 0.01 &&
      p.paymentMethod === params.paymentMethod &&
      !cleanRef
    );
  });
  if (duplicate) {
    throw new Error(
      `Possible duplicate payment detected (${duplicate.paymentCode} for ₹${duplicate.amount}). Add a unique transaction reference to confirm.`,
    );
  }

  const payId = makeId('pay');
  const payCode = makeCode('PAY', params.existingPaymentCount);
  const currentTotalPaid = params.existingPayments
    .filter((p) => p.tripId === params.trip.id)
    .reduce((s, p) => s + p.amount, 0);
  const newTotalPaid = roundMoney(currentTotalPaid + amount);
  const financials = computeTripFinancials({
    startOdometer: params.trip.startOdometer,
    endOdometer: params.trip.endOdometer,
    agreedAmount: params.trip.agreedAmount,
    additionalCharges: params.trip.additionalCharges,
    discount: params.trip.discount,
    totalPaid: newTotalPaid,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'payments', payId), {
    id: payId,
    paymentCode: payCode,
    tripId: params.trip.id,
    tripCode: params.trip.tripCode,
    customerId: params.trip.customerId,
    customerName: params.trip.customerName,
    paymentDate: sanitizeStr(params.paymentDate, 20),
    amount,
    paymentMethod: params.paymentMethod,
    transactionRef: sanitizeStr(params.transactionRef, 120),
    idempotencyKey: sanitizeStr(
      cleanRef ? `ref_${params.trip.id}_${cleanRef}` : `${params.trip.id}_${params.paymentDate}_${amount}_${Date.now()}`,
      128,
    ),
    notes: sanitizeStr(params.notes, 500),
    isDemo: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'trips', params.trip.id), {
    totalPaid: financials.totalPaid,
    remainingBalance: financials.remainingBalance,
    paymentStatus: financials.paymentStatus,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await logAudit({
      entityType: 'payment',
      entityId: payId,
      action: 'create',
      summary: `Received ${payCode} from ${params.trip.customerName} for trip ${params.trip.tripCode} (${params.paymentMethod})`,
      amount,
    });
    return payId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payments/${payId}`);
  }
}

export async function deletePaymentAndRecalcTrip(payment: Payment, trip: Trip | undefined, allPayments: Payment[]) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'payments', payment.id));

  if (trip) {
    const remainingTotal = roundMoney(
      allPayments
        .filter((p) => p.tripId === trip.id && p.id !== payment.id)
        .reduce((s, p) => s + p.amount, 0),
    );
    const financials = computeTripFinancials({
      startOdometer: trip.startOdometer,
      endOdometer: trip.endOdometer,
      agreedAmount: trip.agreedAmount,
      additionalCharges: trip.additionalCharges,
      discount: trip.discount,
      totalPaid: remainingTotal,
    });
    batch.update(doc(db, 'trips', trip.id), {
      totalPaid: financials.totalPaid,
      remainingBalance: financials.remainingBalance,
      paymentStatus: financials.paymentStatus,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    await logAudit({
      entityType: 'payment',
      entityId: payment.id,
      action: 'delete',
      summary: `Deleted payment ${payment.paymentCode} (${payment.customerName})`,
      amount: payment.amount,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `payments/${payment.id}`);
  }
}

// ---------- Expenses ----------
export async function saveExpense(
  input: Omit<Expense, 'id' | 'expenseCode' | 'createdAt' | 'updatedAt' | 'isDemo'> & {
    id?: string;
    expenseCode?: string;
    isDemo?: boolean;
  },
  existingCount: number,
): Promise<string> {
  const isEdit = Boolean(input.id);
  const id = input.id || makeId('exp');
  const expenseCode = input.expenseCode || makeCode('EXP', existingCount);

  const fields = {
    expenseDate: sanitizeStr(input.expenseDate, 20),
    scope: input.scope,
    vehicleId: input.scope === 'vehicle' ? sanitizeStr(input.vehicleId, 128) : '',
    vehicleReg: input.scope === 'vehicle' ? sanitizeStr(input.vehicleReg, 32) : '',
    category: input.category,
    subCategory: sanitizeStr(input.subCategory, 80),
    description: sanitizeStr(input.description, 300),
    fuelQuantity: Math.max(0, roundMoney(Number(input.fuelQuantity || 0))),
    unitPrice: Math.max(0, roundMoney(Number(input.unitPrice || 0))),
    totalAmount: Math.max(0, roundMoney(Number(input.totalAmount || 0))),
    paymentMethod: input.paymentMethod,
    vendorName: sanitizeStr(input.vendorName, 120),
    receiptRef: sanitizeStr(input.receiptRef, 120),
    notes: sanitizeStr(input.notes, 1000),
    isDemo: Boolean(input.isDemo),
  };

  try {
    if (isEdit) {
      await updateDoc(doc(db, 'expenses', id), {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'expenses', id), {
        id,
        expenseCode: sanitizeStr(expenseCode, 32),
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit({
      entityType: 'expense',
      entityId: id,
      action: isEdit ? 'update' : 'create',
      summary: `${isEdit ? 'Updated' : 'Recorded'} ${fields.subCategory} expense${fields.vehicleReg ? ` for ${fields.vehicleReg}` : ''}`,
      amount: fields.totalAmount,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `expenses/${id}`);
  }
}

export async function deleteExpense(exp: Expense) {
  try {
    await deleteDoc(doc(db, 'expenses', exp.id));
    await logAudit({
      entityType: 'expense',
      entityId: exp.id,
      action: 'delete',
      summary: `Deleted expense ${exp.expenseCode} (${exp.subCategory})`,
      amount: exp.totalAmount,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `expenses/${exp.id}`);
  }
}

// ---------- Demo Data (Explicit Action Only, Tagged isDemo: true) ----------
export async function loadDemoData() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const prevMonthDate = new Date(y, now.getMonth() - 1, 15);
  const py = prevMonthDate.getFullYear();
  const pm = String(prevMonthDate.getMonth() + 1).padStart(2, '0');

  const batch = writeBatch(db);

  // 3 Vehicles
  const vehicles = [
    { id: 'demo_veh_1', code: 'VEH-D01', reg: 'UP16KT4521', model: 'Maruti Suzuki Ertiga VXi', cat: 'MUV', fuel: 'CNG + Petrol', status: 'active', drvId: 'demo_drv_1', drvName: 'Rajesh Sharma' },
    { id: 'demo_veh_2', code: 'VEH-D02', reg: 'DL1ZC8834', model: 'Toyota Innova Crysta GX', cat: 'SUV', fuel: 'Diesel', status: 'active', drvId: 'demo_drv_2', drvName: 'Manoj Yadav' },
    { id: 'demo_veh_3', code: 'VEH-D03', reg: 'HR55AN2090', model: 'Hyundai Aura SX CNG', cat: 'Sedan', fuel: 'CNG', status: 'maintenance', drvId: 'demo_drv_3', drvName: 'Suresh Verma' },
  ];

  for (const v of vehicles) {
    batch.set(doc(db, 'vehicles', v.id), {
      id: v.id,
      vehicleCode: v.code,
      regNumber: v.reg,
      model: v.model,
      category: v.cat,
      fuelType: v.fuel,
      regDate: '2023-04-12',
      insuranceExpiry: `${y + 1}-03-20`,
      fitnessExpiry: `${y + 2}-04-11`,
      permitExpiry: `${y}-12-31`,
      currentDriverId: v.drvId,
      currentDriverName: v.drvName,
      status: v.status,
      notes: 'DEMO DATA — sample fleet vehicle',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 3 Drivers
  const drivers = [
    { id: 'demo_drv_1', code: 'DRV-D01', name: 'Rajesh Sharma', mobile: '9811023456', lic: 'UP16-2019004512', vehId: 'demo_veh_1', vehReg: 'UP16KT4521', salary: 18000 },
    { id: 'demo_drv_2', code: 'DRV-D02', name: 'Manoj Yadav', mobile: '9871234567', lic: 'DL04-2018009821', vehId: 'demo_veh_2', vehReg: 'DL1ZC8834', salary: 22000 },
    { id: 'demo_drv_3', code: 'DRV-D03', name: 'Suresh Verma', mobile: '9910456789', lic: 'HR26-2020001234', vehId: 'demo_veh_3', vehReg: 'HR55AN2090', salary: 16500 },
  ];
  for (const d of drivers) {
    batch.set(doc(db, 'drivers', d.id), {
      id: d.id,
      driverCode: d.code,
      fullName: d.name,
      mobile: d.mobile,
      address: 'Sector 62, Noida (Demo)',
      licenseNumber: d.lic,
      licenseExpiry: `${y + 2}-08-15`,
      joiningDate: '2024-01-10',
      assignedVehicleId: d.vehId,
      assignedVehicleReg: d.vehReg,
      monthlySalary: d.salary,
      status: 'active',
      notes: 'DEMO DATA — sample driver record',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 3 Customers
  const customers = [
    { id: 'demo_cust_1', code: 'CUST-D01', name: 'Vikram Singh', mobile: '9810998877', biz: 'Aarav Infra Pvt Ltd', addr: 'Connaught Place, New Delhi' },
    { id: 'demo_cust_2', code: 'CUST-D02', name: 'Priya Mehta', mobile: '9820112233', biz: 'Mehta Diagnostics', addr: 'Indirapuram, Ghaziabad' },
    { id: 'demo_cust_3', code: 'CUST-D03', name: 'Anil Kumar Gupta', mobile: '9899445566', biz: '', addr: 'Sector 18, Noida' },
  ];
  for (const c of customers) {
    batch.set(doc(db, 'customers', c.id), {
      id: c.id,
      customerCode: c.code,
      name: c.name,
      mobile: c.mobile,
      businessName: c.biz,
      address: c.addr,
      notes: 'DEMO DATA',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Trips (includes two trips on same day for Rajesh to demonstrate unique working day calculation!)
  const trips = [
    { id: 'demo_trp_1', code: 'TRP-D001', date: `${y}-${m}-05`, cust: customers[0], veh: vehicles[0], drv: drivers[0], from: 'Noida Sector 62', to: 'IGI Airport T3', sOdo: 45120, eOdo: 45168, agreed: 1800, add: 200, disc: 0, paid: 2000, status: 'completed' },
    { id: 'demo_trp_2', code: 'TRP-D002', date: `${y}-${m}-05`, cust: customers[1], veh: vehicles[0], drv: drivers[0], from: 'Indirapuram', to: 'Gurugram CyberHub', sOdo: 45170, eOdo: 45225, agreed: 2400, add: 150, disc: 50, paid: 1500, status: 'completed' },
    { id: 'demo_trp_3', code: 'TRP-D003', date: `${y}-${m}-08`, cust: customers[0], veh: vehicles[1], drv: drivers[1], from: 'New Delhi', to: 'Agra Cantt', sOdo: 62300, eOdo: 62740, agreed: 7500, add: 600, disc: 100, paid: 8000, status: 'completed' },
    { id: 'demo_trp_4', code: 'TRP-D004', date: `${y}-${m}-12`, cust: customers[2], veh: vehicles[1], drv: drivers[1], from: 'Noida Sector 18', to: 'Jaipur Pink City', sOdo: 62745, eOdo: 63310, agreed: 11500, add: 800, disc: 300, paid: 0, status: 'completed' },
    { id: 'demo_trp_5', code: 'TRP-D005', date: `${y}-${m}-14`, cust: customers[1], veh: vehicles[2], drv: drivers[2], from: 'Ghaziabad', to: 'Haridwar', sOdo: 28900, eOdo: 28900, agreed: 6200, add: 0, disc: 0, paid: 0, status: 'cancelled' },
    { id: 'demo_trp_6', code: 'TRP-D006', date: `${py}-${pm}-22`, cust: customers[0], veh: vehicles[1], drv: drivers[1], from: 'Delhi', to: 'Chandigarh', sOdo: 61700, eOdo: 62220, agreed: 9200, add: 400, disc: 0, paid: 9600, status: 'completed' },
  ];

  for (const t of trips) {
    const fin = computeTripFinancials({
      startOdometer: t.sOdo,
      endOdometer: t.eOdo,
      agreedAmount: t.agreed,
      additionalCharges: t.add,
      discount: t.disc,
      totalPaid: t.paid,
    });
    batch.set(doc(db, 'trips', t.id), {
      id: t.id,
      tripCode: t.code,
      tripDate: t.date,
      customerId: t.cust.id,
      customerName: t.cust.name,
      customerMobile: t.cust.mobile,
      vehicleId: t.veh.id,
      vehicleReg: t.veh.reg,
      driverId: t.drv.id,
      driverName: t.drv.name,
      pickupLocation: t.from,
      destinationLocation: t.to,
      startOdometer: t.sOdo,
      endOdometer: t.eOdo,
      totalKm: fin.totalKm,
      agreedAmount: t.agreed,
      additionalCharges: t.add,
      discount: t.disc,
      finalAmount: fin.finalAmount,
      totalPaid: fin.totalPaid,
      remainingBalance: fin.remainingBalance,
      paymentStatus: fin.paymentStatus,
      status: t.status,
      cancelReason: t.status === 'cancelled' ? 'Customer postponed plan (Demo)' : '',
      notes: 'DEMO DATA',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Payments
  const payments = [
    { id: 'demo_pay_1', code: 'PAY-D001', trip: trips[0], date: `${y}-${m}-05`, amount: 2000, method: 'UPI', ref: 'UPI60512901' },
    { id: 'demo_pay_2', code: 'PAY-D002', trip: trips[1], date: `${y}-${m}-06`, amount: 1500, method: 'Cash', ref: '' },
    { id: 'demo_pay_3', code: 'PAY-D003', trip: trips[2], date: `${y}-${m}-08`, amount: 5000, method: 'Bank Transfer', ref: 'NEFT26120801' },
    { id: 'demo_pay_4', code: 'PAY-D004', trip: trips[2], date: `${y}-${m}-10`, amount: 3000, method: 'UPI', ref: 'UPI60598812' },
    { id: 'demo_pay_5', code: 'PAY-D005', trip: trips[5], date: `${py}-${pm}-24`, amount: 9600, method: 'Bank Transfer', ref: 'NEFT26112402' },
  ];
  for (const p of payments) {
    batch.set(doc(db, 'payments', p.id), {
      id: p.id,
      paymentCode: p.code,
      tripId: p.trip.id,
      tripCode: p.trip.code,
      customerId: p.trip.cust.id,
      customerName: p.trip.cust.name,
      paymentDate: p.date,
      amount: p.amount,
      paymentMethod: p.method,
      transactionRef: p.ref,
      idempotencyKey: p.id,
      notes: 'DEMO DATA',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Expenses
  const expenses = [
    { id: 'demo_exp_1', code: 'EXP-D001', date: `${y}-${m}-05`, scope: 'vehicle', vehId: 'demo_veh_1', vehReg: 'UP16KT4521', cat: 'fuel', sub: 'CNG', qty: 18, price: 78.5, total: 1413, method: 'Cash', vendor: 'IGL Station Sec 62' },
    { id: 'demo_exp_2', code: 'EXP-D002', date: `${y}-${m}-08`, scope: 'vehicle', vehId: 'demo_veh_2', vehReg: 'DL1ZC8834', cat: 'fuel', sub: 'Diesel', qty: 48, price: 89.62, total: 4301.76, method: 'UPI', vendor: 'HP Fuel Pump NH-24' },
    { id: 'demo_exp_3', code: 'EXP-D003', date: `${y}-${m}-09`, scope: 'vehicle', vehId: 'demo_veh_3', vehReg: 'HR55AN2090', cat: 'maintenance', sub: 'Brake Repair', qty: 0, price: 0, total: 3450, method: 'UPI', vendor: 'Shree Balaji Motors' },
    { id: 'demo_exp_4', code: 'EXP-D004', date: `${y}-${m}-11`, scope: 'vehicle', vehId: 'demo_veh_1', vehReg: 'UP16KT4521', cat: 'maintenance', sub: 'Regular Servicing', qty: 0, price: 0, total: 2800, method: 'Card', vendor: 'Maruti Care Point' },
    { id: 'demo_exp_5', code: 'EXP-D005', date: `${y}-${m}-07`, scope: 'vehicle', vehId: 'demo_veh_1', vehReg: 'UP16KT4521', cat: 'fuel', sub: 'Petrol', qty: 10, price: 94.72, total: 947.2, method: 'Cash', vendor: 'IOCL Pump' },
    { id: 'demo_exp_6', code: 'EXP-D006', date: `${y}-${m}-10`, scope: 'vehicle', vehId: 'demo_veh_2', vehReg: 'DL1ZC8834', cat: 'other', sub: 'Toll', qty: 0, price: 0, total: 840, method: 'Card', vendor: 'FASTag Recharge' },
    { id: 'demo_exp_7', code: 'EXP-D007', date: `${py}-${pm}-20`, scope: 'vehicle', vehId: 'demo_veh_2', vehReg: 'DL1ZC8834', cat: 'fuel', sub: 'Diesel', qty: 42, price: 89.62, total: 3764.04, method: 'UPI', vendor: 'BPCL Highway' },
  ];
  for (const e of expenses) {
    batch.set(doc(db, 'expenses', e.id), {
      id: e.id,
      expenseCode: e.code,
      expenseDate: e.date,
      scope: e.scope,
      vehicleId: e.vehId,
      vehicleReg: e.vehReg,
      category: e.cat,
      subCategory: e.sub,
      description: `Demo ${e.sub} entry`,
      fuelQuantity: e.qty,
      unitPrice: e.price,
      totalAmount: e.total,
      paymentMethod: e.method,
      vendorName: e.vendor,
      receiptRef: '',
      notes: 'DEMO DATA',
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Mark demo loaded in settings
  batch.set(
    doc(db, 'settings', 'business'),
    {
      ...DEFAULT_BUSINESS_SETTINGS,
      demoDataLoaded: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  try {
    await batch.commit();
    await logAudit({
      entityType: 'demo',
      entityId: 'seed',
      action: 'create',
      summary: 'Loaded sample DEMO DATA records',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'demo_seed');
  }
}

export async function removeAllDemoData() {
  const cols = ['vehicles', 'drivers', 'assignments', 'customers', 'trips', 'payments', 'expenses', 'dutyRecords'];
  const batch = writeBatch(db);
  let removed = 0;

  try {
    for (const colName of cols) {
      const snap = await getDocs(query(collection(db, colName), where('isDemo', '==', true), limit(500)));
      snap.forEach((d) => {
        batch.delete(d.ref);
        removed += 1;
      });
    }
    batch.set(
      doc(db, 'settings', 'business'),
      {
        demoDataLoaded: false,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await batch.commit();
    await logAudit({
      entityType: 'demo',
      entityId: 'cleanup',
      action: 'delete',
      summary: `Removed ${removed} DEMO DATA records`,
    });
    return removed;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'demo_cleanup');
  }
}

// ---------- Backup & Restore ----------
export async function exportDatabaseBackup(data: AllERPData) {
  const clean = {
    app: 'Tripurari Travels ERP',
    exportedAt: new Date().toISOString(),
    version: 1,
    settings: { ...data.settings, updatedAt: undefined },
    vehicles: data.vehicles.map((x) => ({ ...x, createdAt: undefined, updatedAt: undefined })),
    drivers: data.drivers.map((x) => ({ ...x, createdAt: undefined, updatedAt: undefined })),
    assignments: data.assignments.map((x) => ({ ...x, createdAt: undefined, updatedAt: undefined })),
    customers: data.customers.map((x) => ({ ...x, createdAt: undefined, updatedAt: undefined })),
    trips: data.trips.map((x) => ({ ...x, createdAt: undefined, updatedAt: undefined })),
    payments: data.payments.map((x) => ({ ...x, createdAt: undefined, updatedAt: undefined })),
    expenses: data.expenses.map((x) => ({ ...x, createdAt: undefined, updatedAt: undefined })),
    dutyRecords: data.dutyRecords.map((x) => ({ ...x, createdAt: undefined, updatedAt: undefined })),
  };
  const blob = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tripurari-travels-backup-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function restoreDatabaseBackup(jsonText: string): Promise<number> {
  const parsed = JSON.parse(jsonText) as Partial<AllERPData> & { app?: string };
  if (parsed.app !== 'Tripurari Travels ERP') {
    throw new Error('Invalid backup file format.');
  }
  const cols: Array<{ key: keyof AllERPData; name: string }> = [
    { key: 'vehicles', name: 'vehicles' },
    { key: 'drivers', name: 'drivers' },
    { key: 'assignments', name: 'assignments' },
    { key: 'customers', name: 'customers' },
    { key: 'trips', name: 'trips' },
    { key: 'payments', name: 'payments' },
    { key: 'expenses', name: 'expenses' },
    { key: 'dutyRecords', name: 'dutyRecords' },
  ];

  let restored = 0;
  let batch = writeBatch(db);
  let opCount = 0;

  const commitBatch = async () => {
    if (opCount > 0) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
    }
  };

  for (const col of cols) {
    const items = (parsed[col.key] as Array<Record<string, unknown>> | undefined) || [];
    for (const item of items) {
      const id = String(item.id || '');
      if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) continue;
      batch.set(doc(db, col.name, id), {
        ...item,
        id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      restored += 1;
      opCount += 1;
      if (opCount >= 400) {
        await commitBatch();
      }
    }
  }

  if (parsed.settings) {
    batch.set(doc(db, 'settings', 'business'), {
      ...DEFAULT_BUSINESS_SETTINGS,
      ...parsed.settings,
      currency: 'INR',
      dateFormat: 'DD-MM-YYYY',
      updatedAt: serverTimestamp(),
    });
    opCount += 1;
  }

  await commitBatch();
  await logAudit({
    entityType: 'backup',
    entityId: 'restore',
    action: 'restore',
    summary: `Restored ${restored} records from backup file`,
  });
  return restored;
}
