import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Car,
  Cloud,
  Fuel,
  IndianRupee,
  LayoutDashboard,
  Moon,
  Route,
  Search,
  Settings,
  Sun,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { AllERPData } from '@/src/lib/dataService';
import {
  DateRangeFilter,
  NavSection,
} from '@/src/types/erp';
import { calculateDriverWorkingDays } from '@/src/lib/accounting';
import {
  formatDateDDMMYYYY,
  formatINR,
  getActiveRangeBounds,
} from '@/src/lib/format';

export interface SearchSelection {
  section: NavSection;
  entityId?: string;
}

interface SearchItem {
  id: string;
  group: 'Navigation' | 'Vehicles' | 'Drivers' | 'Customers' | 'Trips' | 'Payments' | 'Expenses';
  title: string;
  subtitle: string;
  meta?: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

const NAV_KEYWORDS: Array<{
  section: NavSection;
  title: string;
  subtitle: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    section: 'dashboard',
    title: 'Dashboard',
    subtitle: 'Overview, KPIs, profit & charts',
    keywords: 'dashboard home overview summary kpi profit munafa hisab charts graph',
    icon: LayoutDashboard,
  },
  {
    section: 'vehicles',
    title: 'Vehicles / वाहन',
    subtitle: 'Fleet inventory, driver assignments & expiry dates',
    keywords: 'vehicles gadi car fleet suv sedan ertiga innova insurance fitness permit',
    icon: Car,
  },
  {
    section: 'drivers',
    title: 'Drivers / ड्राइवर',
    subtitle: 'Working days, salary calculation & duty records',
    keywords: 'drivers driver chalak salary tankhwa duty attendance din working days licence',
    icon: UserCircle2,
  },
  {
    section: 'customers',
    title: 'Customers / ग्राहक',
    subtitle: 'Customer directory, trip history & pending balances',
    keywords: 'customers grahak client party mobile phone balance pending udhar bakaya',
    icon: Users,
  },
  {
    section: 'trips',
    title: 'Trips / Bookings · यात्राएं',
    subtitle: 'Trip entries, odometer KM, billing & invoices',
    keywords: 'trips booking yatra safari safar invoice bill odometer km route pickup drop',
    icon: Route,
  },
  {
    section: 'payments',
    title: 'Payments / भुगतान',
    subtitle: 'Received payments, UPI/cash ledger & receipts',
    keywords: 'payments paisa payment received vasuli receipt rasid upi cash bank card',
    icon: IndianRupee,
  },
  {
    section: 'expenses',
    title: 'Vehicle Expenses / खर्च',
    subtitle: 'CNG, petrol, diesel, servicing, repairs & office costs',
    keywords: 'expenses kharcha fuel cng petrol diesel servicing repair tyre battery brake toll parking challan',
    icon: Fuel,
  },
  {
    section: 'reports',
    title: 'Monthly Reports / मासिक रिपोर्ट',
    subtitle: 'Business P&L, vehicle/driver/customer PDF & Excel',
    keywords: 'reports report mahina monthly yearly pdf excel export download profit loss',
    icon: BarChart3,
  },
  {
    section: 'workspace',
    title: 'Google Docs & Sheets Sync',
    subtitle: 'Auto-sync tables to Sheets and save invoices/reports to Docs',
    keywords: 'google docs doc sheets sheet drive sync cloud backup export excel ledger register',
    icon: Cloud,
  },
  {
    section: 'settings',
    title: 'Business Settings & Security',
    subtitle: 'Company profile, logo, GST, backup/restore & demo data',
    keywords: 'settings setting business profile logo gst backup restore demo data audit security password theme',
    icon: Settings,
  },
];

export function GlobalSearch({
  open,
  onClose,
  data,
  dateFilter,
  darkMode,
  onToggleDarkMode,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  data: AllERPData;
  dateFilter: DateRangeFilter;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSelect: (target: SearchSelection) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const { startDate, endDate } = getActiveRangeBounds(dateFilter);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo<SearchItem[]>(() => {
    const items: SearchItem[] = [];

    // Navigation & Tabs
    for (const nav of NAV_KEYWORDS) {
      items.push({
        id: `nav_${nav.section}`,
        group: 'Navigation',
        title: nav.title,
        subtitle: nav.subtitle,
        keywords: `${nav.title} ${nav.subtitle} ${nav.keywords}`.toLowerCase(),
        icon: nav.icon,
        onSelect: () => {
          onSelect({ section: nav.section });
          onClose();
        },
      });
    }

    // Quick Theme Toggle action
    items.push({
      id: 'action_theme',
      group: 'Navigation',
      title: darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode',
      subtitle: 'Display & appearance preference',
      keywords: 'theme dark light mode appearance setting display color',
      icon: darkMode ? Sun : Moon,
      onSelect: () => {
        onToggleDarkMode();
        onClose();
      },
    });

    // Vehicles
    for (const v of data.vehicles) {
      items.push({
        id: `veh_${v.id}`,
        group: 'Vehicles',
        title: `${v.regNumber} · ${v.model}`,
        subtitle: `${v.category} · ${v.fuelType} · Driver: ${v.currentDriverName || 'Unassigned'}`,
        meta: v.status,
        keywords: `${v.regNumber} ${v.model} ${v.vehicleCode} ${v.category} ${v.fuelType} ${v.currentDriverName || ''} gadi vehicle car`.toLowerCase(),
        icon: Car,
        onSelect: () => {
          onSelect({ section: 'vehicles', entityId: v.id });
          onClose();
        },
      });
    }

    // Drivers
    for (const d of data.drivers) {
      const work = calculateDriverWorkingDays(d.id, data.trips, data.dutyRecords, startDate, endDate);
      const salary = d.monthlySalary || 0;
      items.push({
        id: `drv_${d.id}`,
        group: 'Drivers',
        title: d.fullName,
        subtitle: `${d.mobile} · ${d.assignedVehicleReg || 'Unassigned'} · ${work.workingDays} working day(s) in period`,
        meta: salary > 0 ? `${formatINR(salary)}/mo` : undefined,
        keywords: `${d.fullName} ${d.mobile} ${d.driverCode} ${d.licenseNumber || ''} ${d.assignedVehicleReg || ''} driver chalak salary`.toLowerCase(),
        icon: UserCircle2,
        onSelect: () => {
          onSelect({ section: 'drivers', entityId: d.id });
          onClose();
        },
      });
    }

    // Customers (with quick balance computation)
    const custBalance = new Map<string, { billed: number; paid: number; bal: number }>();
    for (const t of data.trips) {
      if (t.status === 'cancelled') continue;
      const cur = custBalance.get(t.customerId) || { billed: 0, paid: 0, bal: 0 };
      cur.billed += t.finalAmount;
      cur.paid += t.totalPaid;
      cur.bal += t.remainingBalance;
      custBalance.set(t.customerId, cur);
    }

    for (const c of data.customers) {
      const cb = custBalance.get(c.id) || { billed: 0, paid: 0, bal: 0 };
      items.push({
        id: `cust_${c.id}`,
        group: 'Customers',
        title: c.name,
        subtitle: `${c.mobile}${c.businessName ? ` · ${c.businessName}` : ''} · Recd ${formatINR(cb.paid)}`,
        meta: cb.bal > 0 ? `Due ${formatINR(cb.bal)}` : 'Settled',
        keywords: `${c.name} ${c.mobile} ${c.customerCode} ${c.businessName || ''} ${c.address || ''} customer grahak client balance due`.toLowerCase(),
        icon: Users,
        onSelect: () => {
          onSelect({ section: 'customers', entityId: c.id });
          onClose();
        },
      });
    }

    // Trips
    for (const t of data.trips) {
      items.push({
        id: `trp_${t.id}`,
        group: 'Trips',
        title: `${t.tripCode} · ${t.customerName}`,
        subtitle: `${formatDateDDMMYYYY(t.tripDate)} · ${t.pickupLocation} → ${t.destinationLocation} · ${t.vehicleReg} (${t.driverName})`,
        meta: t.status === 'cancelled' ? 'Cancelled' : formatINR(t.finalAmount),
        keywords: `${t.tripCode} ${t.tripDate} ${formatDateDDMMYYYY(t.tripDate)} ${t.customerName} ${t.customerMobile || ''} ${t.vehicleReg} ${t.driverName} ${t.pickupLocation} ${t.destinationLocation} ${t.status} ${t.paymentStatus} trip yatra`.toLowerCase(),
        icon: Route,
        onSelect: () => {
          onSelect({ section: 'trips', entityId: t.id });
          onClose();
        },
      });
    }

    // Payments
    for (const p of data.payments) {
      items.push({
        id: `pay_${p.id}`,
        group: 'Payments',
        title: `${p.paymentCode} · ${p.customerName}`,
        subtitle: `${formatDateDDMMYYYY(p.paymentDate)} · ${p.paymentMethod} · Trip ${p.tripCode}${p.transactionRef ? ` · Ref ${p.transactionRef}` : ''}`,
        meta: formatINR(p.amount),
        keywords: `${p.paymentCode} ${p.tripCode} ${p.customerName} ${p.paymentMethod} ${p.transactionRef || ''} ${formatDateDDMMYYYY(p.paymentDate)} ${p.amount} payment paisa receipt`.toLowerCase(),
        icon: IndianRupee,
        onSelect: () => {
          onSelect({ section: 'payments', entityId: p.id });
          onClose();
        },
      });
    }

    // Expenses
    for (const e of data.expenses) {
      items.push({
        id: `exp_${e.id}`,
        group: 'Expenses',
        title: `${e.subCategory}${e.vehicleReg ? ` · ${e.vehicleReg}` : ' · Business'}`,
        subtitle: `${formatDateDDMMYYYY(e.expenseDate)} · ${e.vendorName || e.description || e.expenseCode} · ${e.paymentMethod}`,
        meta: formatINR(e.totalAmount),
        keywords: `${e.expenseCode} ${e.subCategory} ${e.category} ${e.vehicleReg || ''} ${e.vendorName || ''} ${e.description || ''} ${formatDateDDMMYYYY(e.expenseDate)} ${e.totalAmount} expense kharcha`.toLowerCase(),
        icon: Fuel,
        onSelect: () => {
          onSelect({ section: 'expenses', entityId: e.id });
          onClose();
        },
      });
    }

    return items;
  }, [data, startDate, endDate, darkMode, onSelect, onClose, onToggleDarkMode]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show all navigation tabs + a couple of recent items
      return allItems.filter((i) => i.group === 'Navigation').concat(
        allItems.filter((i) => i.group !== 'Navigation').slice(0, 6),
      );
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    return allItems
      .filter((item) => tokens.every((tok) => item.keywords.includes(tok)))
      .slice(0, 30);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => Math.min(filtered.length - 1, idx + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  // Group results preserving order
  const groups: Array<{ label: string; items: Array<{ item: SearchItem; flatIndex: number }> }> = [];
  filtered.forEach((item, flatIndex) => {
    let grp = groups.find((g) => g.label === item.group);
    if (!grp) {
      grp = { label: item.group, items: [] };
      groups.push(grp);
    }
    grp.items.push({ item, flatIndex });
  });

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center pt-[10vh] px-4 bg-slate-950/55 backdrop-blur-[1px] no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Global search"
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search anything: customer, driver, vehicle, trip, date, expense, tab, settings..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={onClose}
            className="text-[11px] font-mono text-slate-400 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            ESC
          </button>
        </div>

        {/* Results List */}
        <div className="overflow-y-auto flex-1 py-2">
          {filtered.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No matching records for &ldquo;{query}&rdquo;
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Try searching by customer name, driver name, vehicle reg no., trip code, date (DD-MM-YYYY), or keywords like &ldquo;settings&rdquo;, &ldquo;fuel&rdquo;, &ldquo;diesel&rdquo;, &ldquo;salary&rdquo;, &ldquo;reports&rdquo;.
              </p>
            </div>
          ) : (
            groups.map((grp) => (
              <div key={grp.label} className="mb-2 last:mb-0">
                <p className="px-4 py-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  {grp.label}
                </p>
                {grp.items.map(({ item, flatIndex }) => {
                  const Icon = item.icon;
                  const active = flatIndex === activeIndex;
                  return (
                    <button
                      key={item.id}
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={item.onSelect}
                      className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0F2942]/8 dark:bg-amber-500/12 text-slate-900 dark:text-slate-100'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-[#0F2942] text-white dark:bg-amber-500 dark:text-slate-950'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{item.title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.subtitle}</p>
                      </div>
                      {item.meta && (
                        <span className="font-mono text-xs tabular-nums font-medium text-slate-600 dark:text-slate-300 shrink-0">
                          {item.meta}
                        </span>
                      )}
                      <ArrowRight className={`w-3.5 h-3.5 shrink-0 transition-opacity ${active ? 'opacity-70' : 'opacity-0'}`} />
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center justify-between text-[11px] text-slate-500">
          <span>Use ↑ ↓ to navigate · Enter to open · Esc to close</span>
          <button
            onClick={() => {
              onSelect({ section: 'settings' });
              onClose();
            }}
            className="inline-flex items-center gap-1 font-medium text-[#0F2942] dark:text-amber-400 hover:underline cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            Business Settings
          </button>
        </div>
      </div>
    </div>
  );
}
