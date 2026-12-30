import React, { useCallback, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  Car,
  Cloud,
  ExternalLink,
  Fuel,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Route,
  Search,
  Settings,
  Sun,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import {
  AUTHORIZED_ADMIN_EMAILS,
  DateRangeFilter,
  NavSection,
} from '@/src/types/erp';
import {
  AllERPData,
  DEFAULT_BUSINESS_SETTINGS,
  ensureAdminDoc,
  fetchAllERPData,
  loadDemoData,
  saveGoogleWorkspaceSettings,
} from '@/src/lib/dataService';
import {
  auth,
  clearGoogleAccessToken,
  getGoogleAccessToken,
  googleProvider,
  setGoogleAccessToken,
  subscribeGoogleAccessToken,
  testConnection,
} from '@/src/lib/firebase';
import {
  ensureErpFolders,
  saveMonthlyReportToGoogleDoc,
  savePaymentReceiptToGoogleDoc,
  saveTripInvoiceToGoogleDoc,
  syncAllDataToGoogleSheets,
} from '@/src/lib/googleWorkspace';
import { getMonthBounds } from '@/src/lib/format';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { DashboardView } from './components/DashboardView';
import { VehiclesView } from './components/VehiclesView';
import { DriversView } from './components/DriversView';
import { CustomersView } from './components/CustomersView';
import { TripsView } from './components/TripsView';
import { PaymentsView } from './components/PaymentsView';
import { ExpensesView } from './components/ExpensesView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { GoogleWorkspaceView } from './components/GoogleWorkspaceView';
import { LogoMark } from './components/ui/SharedUI';
import { GlobalSearch, SearchSelection } from './components/GlobalSearch';
import { AIAssistantBot } from './components/AIAssistantBot';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'vehicles', label: 'Vehicles', icon: Car },
  { id: 'drivers', label: 'Drivers', icon: UserCircle2 },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'trips', label: 'Trips / Bookings', icon: Route },
  { id: 'payments', label: 'Payments', icon: IndianRupee },
  { id: 'expenses', label: 'Vehicle Expenses', icon: Fuel },
  { id: 'reports', label: 'Monthly Reports', icon: BarChart3 },
  { id: 'workspace', label: 'Google Docs & Sheets', icon: Cloud },
  { id: 'settings', label: 'Business Settings', icon: Settings },
];

const EMPTY_DATA: AllERPData = {
  settings: DEFAULT_BUSINESS_SETTINGS,
  vehicles: [],
  drivers: [],
  assignments: [],
  customers: [],
  trips: [],
  payments: [],
  expenses: [],
  dutyRecords: [],
  auditLogs: [],
};

function AppContent() {
  const now = new Date();
  const initialBounds = getMonthBounds(now.getFullYear(), now.getMonth() + 1);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [resolvedEmail, setResolvedEmail] = useState<string>('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [googleToken, setGoogleToken] = useState<string | null>(() => getGoogleAccessToken());
  const [googleConnecting, setGoogleConnecting] = useState(false);

  const [data, setData] = useState<AllERPData>(EMPTY_DATA);
  const [dataLoading, setDataLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [navHistory, setNavHistory] = useState<NavSection[]>([]);
  const [pendingEntityId, setPendingEntityId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tt_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>({
    mode: 'month',
    month: now.getMonth() + 1,
    year: now.getFullYear(),
    startDate: initialBounds.startDate,
    endDate: initialBounds.endDate,
  });
  const [toast, setToast] = useState<{
    msg: string;
    tone: 'success' | 'error';
    linkUrl?: string;
    linkLabel?: string;
  } | null>(null);

  const notify = useCallback(
    (msg: string, tone: 'success' | 'error' = 'success', linkUrl?: string, linkLabel?: string) => {
      setToast({ msg, tone, linkUrl, linkLabel });
      window.setTimeout(() => {
        setToast((prev) => (prev?.msg === msg ? null : prev));
      }, linkUrl ? 6500 : 3500);
    },
    [],
  );

  // Keep React state synced with strictly in-memory Google access token
  useEffect(() => {
    return subscribeGoogleAccessToken((tok) => setGoogleToken(tok));
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('tt_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Connectivity check on startup
  useEffect(() => {
    testConnection();
  }, []);

  // Global Search keyboard shortcut (Ctrl+K / Cmd+K)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sectionRef = React.useRef<NavSection>(section);
  sectionRef.current = section;
  const navHistoryRef = React.useRef<NavSection[]>(navHistory);
  navHistoryRef.current = navHistory;

  const navigateTo = useCallback((nextSection: NavSection, entityId?: string) => {
    const curr = sectionRef.current;
    if (curr !== nextSection) {
      const hist = navHistoryRef.current;
      const nextHist = (hist[hist.length - 1] === curr ? hist : [...hist, curr]).slice(-25);
      navHistoryRef.current = nextHist;
      setNavHistory(nextHist);
      sectionRef.current = nextSection;
      setSection(nextSection);
    }
    setPendingEntityId(entityId || null);
  }, []);

  const goBack = useCallback(() => {
    setPendingEntityId(null);
    const hist = navHistoryRef.current;
    if (hist.length === 0) {
      sectionRef.current = 'dashboard';
      setSection('dashboard');
      return;
    }
    const prev = hist[hist.length - 1];
    const nextHist = hist.slice(0, -1);
    navHistoryRef.current = nextHist;
    setNavHistory(nextHist);
    sectionRef.current = prev;
    setSection(prev);
  }, []);

  const handleOpenEntity = useCallback(
    (targetSection: NavSection, entityId: string) => {
      navigateTo(targetSection, entityId);
    },
    [navigateTo],
  );

  const handleSearchSelect = useCallback(
    (sel: SearchSelection) => {
      navigateTo(sel.section, sel.entityId);
    },
    [navigateTo],
  );

  const clearPendingEntity = useCallback(() => {
    setPendingEntityId(null);
  }, []);

  // Auth listener (resolves email from user.email, providerData, or ID token claims)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthError(null);
      if (!u) {
        setResolvedEmail('');
        clearGoogleAccessToken();
        setIsAuthorizedAdmin(false);
        setAuthReady(true);
        return;
      }

      let email = u.email || '';
      let verified = u.emailVerified;
      let isGoogleSignIn = u.providerData.some((p) => p.providerId === 'google.com');

      if (!email) {
        const googleProfile =
          u.providerData.find((p) => p.providerId === 'google.com') || u.providerData[0];
        if (googleProfile?.email) {
          email = googleProfile.email;
        }
      }

      let tokenDiag = '';
      try {
        const tokenRes = await u.getIdTokenResult(true);
        if (tokenRes.signInProvider === 'google.com') {
          isGoogleSignIn = true;
        }
        if (!email && typeof tokenRes.claims.email === 'string') {
          email = tokenRes.claims.email;
        }
        const fbClaim = tokenRes.claims.firebase as
          | { identities?: { email?: string[] }; sign_in_provider?: string }
          | undefined;
        if (fbClaim?.sign_in_provider === 'google.com') {
          isGoogleSignIn = true;
        }
        if (!email && Array.isArray(fbClaim?.identities?.email) && fbClaim.identities.email[0]) {
          email = fbClaim.identities.email[0];
        }
        if (tokenRes.claims.email_verified === true || isGoogleSignIn) {
          verified = true;
        }
        tokenDiag = `provider=${fbClaim?.sign_in_provider || tokenRes.signInProvider || 'none'}, tokenEmail=${Boolean(tokenRes.claims.email)}, idEmail=${Array.isArray(fbClaim?.identities?.email)}, verified=${Boolean(tokenRes.claims.email_verified)}`;
      } catch (tokErr) {
        console.warn('Could not read ID token claims:', tokErr);
        if (isGoogleSignIn) {
          verified = true;
        }
      }

      setResolvedEmail(email);
      const emailLower = email.toLowerCase();
      const isAllowedEmail = AUTHORIZED_ADMIN_EMAILS.some(
        (allowed) => allowed.toLowerCase() === emailLower,
      );

      if (email && isAllowedEmail) {
        if (!verified) {
          clearGoogleAccessToken();
          setIsAuthorizedAdmin(false);
          setAuthError('Your Google email is not marked as verified by Firebase Auth.');
        } else {
          try {
            await ensureAdminDoc(u.uid, email, u.displayName || 'Administrator');
            setIsAuthorizedAdmin(true);
          } catch (err) {
            console.error('Admin verification failed:', err);
            clearGoogleAccessToken();
            setIsAuthorizedAdmin(false);
            const raw = err instanceof Error ? err.message : 'Unknown Firestore error';
            let detail = raw;
            try {
              const parsed = JSON.parse(raw) as { error?: string };
              if (parsed.error) detail = parsed.error;
            } catch {
              // keep raw
            }
            setAuthError(
              `Firestore check failed (${detail}). [${tokenDiag}] Please sign out and sign in again with enterprisessaradha779@gmail.com.`,
            );
          }
        }
      } else {
        clearGoogleAccessToken();
        setIsAuthorizedAdmin(false);
        if (!email) {
          setAuthError(
            'Google did not return an email address to Firebase. Please enable "Link accounts that use the same email" in Firebase Auth → Settings → User account linking, then sign out and sign in again.',
          );
        }
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshData = useCallback(
    async (triggerAutoSync = false) => {
      if (!isAuthorizedAdmin) return;
      setDataLoading(true);
      try {
        const next = await fetchAllERPData();
        setData(next);

        const activeTok = getGoogleAccessToken();
        if (
          triggerAutoSync &&
          activeTok &&
          next.settings.googleAutoSync &&
          next.settings.googleSheetId
        ) {
          syncAllDataToGoogleSheets({
            token: activeTok,
            data: next,
            dateFilter,
            existingSheetId: next.settings.googleSheetId,
            folderId: next.settings.googleFolderId || undefined,
          })
            .then((res) => {
              const ts = new Date().toISOString();
              setData((prev) => ({
                ...prev,
                settings: { ...prev.settings, googleLastSyncedAt: ts },
              }));
              return saveGoogleWorkspaceSettings(next.settings, {
                googleSheetId: res.spreadsheetId,
                googleSheetUrl: res.spreadsheetUrl,
                googleLastSyncedAt: ts,
              });
            })
            .catch((err) => {
              console.warn('Background Google Sheets auto-sync warning:', err);
              notify(
                err instanceof Error
                  ? `Auto-sync paused: ${err.message}`
                  : 'Google Sheets auto-sync could not complete.',
                'error',
              );
            });
        }
      } finally {
        setDataLoading(false);
      }
    },
    [isAuthorizedAdmin, dateFilter, notify],
  );

  useEffect(() => {
    if (authReady && isAuthorizedAdmin) {
      refreshData(false);
    }
  }, [authReady, isAuthorizedAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
    if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
      return `Domain "${host}" is not authorized in Firebase Authentication. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains, then retry.`;
    }
    return msg;
  };

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      if (cred?.accessToken) {
        setGoogleAccessToken(cred.accessToken);
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const connectGoogleWorkspace = useCallback(async (): Promise<string | null> => {
    setGoogleConnecting(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const token = cred?.accessToken || null;
      if (!token) {
        throw new Error('Could not obtain Google Drive permission token. Please try again.');
      }
      setGoogleAccessToken(token);
      notify('Google Drive, Docs & Sheets connected.');
      return token;
    } catch (err) {
      notify(formatAuthError(err), 'error');
      return null;
    } finally {
      setGoogleConnecting(false);
    }
  }, [notify]);

  const disconnectGoogleWorkspace = useCallback(() => {
    clearGoogleAccessToken();
    notify('Disconnected Google Drive session.');
  }, [notify]);

  const handleSignOut = async () => {
    clearGoogleAccessToken();
    await signOut(auth);
    setData(EMPTY_DATA);
    setSection('dashboard');
    setNavHistory([]);
    setPendingEntityId(null);
    setIsAuthorizedAdmin(false);
  };

  // Helper wrappers for saving individual Docs/Sheets from any ERP module
  const ensureTokenForAction = useCallback(async (): Promise<string | null> => {
    const existing = getGoogleAccessToken();
    if (existing) return existing;
    return connectGoogleWorkspace();
  }, [connectGoogleWorkspace]);

  const handleSaveInvoiceDoc = useCallback(
    async (trip: AllERPData['trips'][number], tripPayments: AllERPData['payments']) => {
      try {
        const token = await ensureTokenForAction();
        if (!token) return;
        const folders = await ensureErpFolders(
          token,
          data.settings.businessName || 'Tripurari Travels',
          data.settings.googleFolderId,
        );
        const docRes = await saveTripInvoiceToGoogleDoc({
          token,
          settings: data.settings,
          trip,
          payments: tripPayments,
          folderId: folders.invoicesFolderId,
        });
        await saveGoogleWorkspaceSettings(
          data.settings,
          { googleFolderId: folders.rootId, googleFolderUrl: folders.rootUrl },
          `Saved invoice ${trip.tripCode} to Google Docs`,
        );
        notify(`Invoice ${trip.tripCode} saved to Google Docs.`, 'success', docRes.documentUrl, 'Open Doc');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not save invoice to Google Docs.', 'error');
      }
    },
    [data.settings, ensureTokenForAction, notify],
  );

  const handleSaveReceiptDoc = useCallback(
    async (payment: AllERPData['payments'][number], trip?: AllERPData['trips'][number]) => {
      try {
        const token = await ensureTokenForAction();
        if (!token) return;
        const folders = await ensureErpFolders(
          token,
          data.settings.businessName || 'Tripurari Travels',
          data.settings.googleFolderId,
        );
        const docRes = await savePaymentReceiptToGoogleDoc({
          token,
          settings: data.settings,
          payment,
          trip,
          folderId: folders.invoicesFolderId,
        });
        await saveGoogleWorkspaceSettings(
          data.settings,
          { googleFolderId: folders.rootId, googleFolderUrl: folders.rootUrl },
          `Saved receipt ${payment.paymentCode} to Google Docs`,
        );
        notify(`Receipt ${payment.paymentCode} saved to Google Docs.`, 'success', docRes.documentUrl, 'Open Doc');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not save receipt to Google Docs.', 'error');
      }
    },
    [data.settings, ensureTokenForAction, notify],
  );

  const handleSaveMonthlyDoc = useCallback(
    async (params: { periodLabel: string; startDate: string; endDate: string }) => {
      try {
        const token = await ensureTokenForAction();
        if (!token) return;
        const folders = await ensureErpFolders(
          token,
          data.settings.businessName || 'Tripurari Travels',
          data.settings.googleFolderId,
        );
        const docRes = await saveMonthlyReportToGoogleDoc({
          token,
          settings: data.settings,
          periodLabel: params.periodLabel,
          startDate: params.startDate,
          endDate: params.endDate,
          vehicles: data.vehicles,
          drivers: data.drivers,
          trips: data.trips,
          payments: data.payments,
          expenses: data.expenses,
          dutyRecords: data.dutyRecords,
          folderId: folders.reportsFolderId,
        });
        await saveGoogleWorkspaceSettings(
          data.settings,
          {
            googleFolderId: folders.rootId,
            googleFolderUrl: folders.rootUrl,
            googleLastSyncedAt: new Date().toISOString(),
          },
          `Saved Monthly Report (${params.periodLabel}) to Google Docs`,
        );
        notify(`Monthly report (${params.periodLabel}) saved to Google Docs.`, 'success', docRes.documentUrl, 'Open Doc');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to save monthly report to Google Docs.', 'error');
      }
    },
    [data, ensureTokenForAction, notify],
  );

  const handleSyncSheets = useCallback(async () => {
    try {
      const token = await ensureTokenForAction();
      if (!token) return;
      const folders = await ensureErpFolders(
        token,
        data.settings.businessName || 'Tripurari Travels',
        data.settings.googleFolderId,
      );
      const res = await syncAllDataToGoogleSheets({
        token,
        data,
        dateFilter,
        existingSheetId: data.settings.googleSheetId || undefined,
        folderId: folders.rootId,
      });
      await saveGoogleWorkspaceSettings(
        data.settings,
        {
          googleFolderId: folders.rootId,
          googleFolderUrl: folders.rootUrl,
          googleSheetId: res.spreadsheetId,
          googleSheetUrl: res.spreadsheetUrl,
          googleLastSyncedAt: new Date().toISOString(),
        },
        `Synced ${res.totalRows} rows across ${res.tabCount} tabs to Google Sheets`,
      );
      await refreshData(false);
      notify(`Synced ${res.tabCount} tabs to Google Sheets.`, 'success', res.spreadsheetUrl, 'Open Sheet');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google Sheets sync failed.', 'error');
    }
  }, [data, dateFilter, ensureTokenForAction, notify, refreshData]);

  const handleLoadDemo = async () => {
    setDemoLoading(true);
    try {
      await loadDemoData();
      await refreshData();
      notify('Sample DEMO DATA loaded. You can remove it anytime from Business Settings.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load demo data.', 'error');
    } finally {
      setDemoLoading(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA] dark:bg-[#0B1120]">
        <div className="flex flex-col items-center gap-3">
          <LogoMark size={48} />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Loading Tripurari Travels ERP...
          </p>
        </div>
      </div>
    );
  }

  if (!user || !isAuthorizedAdmin) {
    return (
      <LoginScreen
        loading={authLoading}
        error={authError}
        unauthorizedEmail={
          user && !isAuthorizedAdmin ? (resolvedEmail || user.email || 'Unknown Account') : null
        }
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />
    );
  }

  const businessName = data.settings.businessName || 'Tripurari Travels';
  const currentNav = NAV_ITEMS.find((n) => n.id === section) || NAV_ITEMS[0];

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <LogoMark size={34} url={data.settings.logoUrl} />
        <div className="min-w-0">
          <p className="font-display text-sm font-bold tracking-tight text-[#0F2942] dark:text-white truncate">
            {businessName.toUpperCase()}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Transport ERP
          </p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                navigateTo(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0F2942] text-white dark:bg-amber-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2">
        <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
            {user.displayName || 'Administrator'}
          </p>
          <p className="text-[11px] text-slate-500 truncate">{resolvedEmail || user.email}</p>
        </div>
        <button
          onClick={handleSignOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FA] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[252px] shrink-0 bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen no-print">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-[264px] max-w-[82vw] bg-white dark:bg-[#111827] h-full shadow-2xl">
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-3 p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close menu"
            >
              <X className="w-5 h-5" />
            </button>
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar with Global Search & Settings */}
        <header className="h-16 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {section !== 'dashboard' && (
              <button
                type="button"
                onClick={goBack}
                title={`Back to ${(NAV_ITEMS.find((n) => n.id === (navHistory[navHistory.length - 1] || 'dashboard'))?.label) || 'Dashboard'}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden md:inline text-slate-400 truncate">{businessName}</span>
              <span className="hidden md:inline text-slate-300 dark:text-slate-700">/</span>
              <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {currentNav.label}
              </span>
            </div>
          </div>

          {/* Global Search Trigger */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden sm:flex items-center justify-between gap-3 flex-1 max-w-md px-3.5 py-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-[#0F2942]/40 dark:hover:border-amber-500/40 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="w-4 h-4 shrink-0 text-slate-400" />
              <span className="truncate">Search customer, driver, vehicle, trip, tab...</span>
            </span>
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 shrink-0">
              Ctrl K
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              title="Search ERP"
              onClick={() => setSearchOpen(true)}
              className="sm:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              title="Google Docs & Sheets Sync"
              onClick={() => navigateTo('workspace')}
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                section === 'workspace'
                  ? 'border-[#0F2942] bg-[#0F2942] text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  googleToken ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              <span>Google Sync</span>
            </button>
            <button
              title="Business Settings"
              onClick={() => navigateTo('settings')}
              className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                section === 'settings'
                  ? 'border-[#0F2942] bg-[#0F2942] text-white dark:border-amber-500 dark:bg-amber-500 dark:text-slate-950'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              title="Refresh data from database"
              onClick={() => refreshData(false)}
              disabled={dataLoading}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${dataLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {section === 'dashboard' && (
            <DashboardView
              vehicles={data.vehicles}
              drivers={data.drivers}
              trips={data.trips}
              payments={data.payments}
              expenses={data.expenses}
              dutyRecords={data.dutyRecords}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              onNavigate={(target) => navigateTo(target)}
              onOpenEntity={handleOpenEntity}
              onLoadDemo={handleLoadDemo}
              demoLoading={demoLoading}
              darkMode={darkMode}
            />
          )}

          {section === 'vehicles' && (
            <VehiclesView
              vehicles={data.vehicles}
              drivers={data.drivers}
              assignments={data.assignments}
              trips={data.trips}
              expenses={data.expenses}
              payments={data.payments}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              onRefresh={() => refreshData(true)}
              notify={notify}
              initialSelectedId={pendingEntityId}
              onClearInitialSelection={clearPendingEntity}
            />
          )}

          {section === 'drivers' && (
            <DriversView
              drivers={data.drivers}
              vehicles={data.vehicles}
              trips={data.trips}
              dutyRecords={data.dutyRecords}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              onRefresh={() => refreshData(true)}
              notify={notify}
              initialSelectedId={pendingEntityId}
              onClearInitialSelection={clearPendingEntity}
            />
          )}

          {section === 'customers' && (
            <CustomersView
              customers={data.customers}
              trips={data.trips}
              payments={data.payments}
              settings={data.settings}
              onRefresh={() => refreshData(true)}
              notify={notify}
              initialSelectedId={pendingEntityId}
              onClearInitialSelection={clearPendingEntity}
            />
          )}

          {section === 'trips' && (
            <TripsView
              trips={data.trips}
              vehicles={data.vehicles}
              drivers={data.drivers}
              customers={data.customers}
              payments={data.payments}
              settings={data.settings}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              onRefresh={() => refreshData(true)}
              notify={notify}
              onSaveInvoiceDoc={handleSaveInvoiceDoc}
            />
          )}

          {section === 'payments' && (
            <PaymentsView
              payments={data.payments}
              trips={data.trips}
              settings={data.settings}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              onRefresh={() => refreshData(true)}
              notify={notify}
              onSaveReceiptDoc={handleSaveReceiptDoc}
            />
          )}

          {section === 'expenses' && (
            <ExpensesView
              expenses={data.expenses}
              vehicles={data.vehicles}
              settings={data.settings}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              onRefresh={() => refreshData(true)}
              notify={notify}
            />
          )}

          {section === 'reports' && (
            <ReportsView
              settings={data.settings}
              vehicles={data.vehicles}
              drivers={data.drivers}
              trips={data.trips}
              payments={data.payments}
              expenses={data.expenses}
              dutyRecords={data.dutyRecords}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              notify={notify}
              onSaveMonthlyDoc={handleSaveMonthlyDoc}
              onSyncSheets={handleSyncSheets}
            />
          )}

          {section === 'workspace' && (
            <GoogleWorkspaceView
              data={data}
              dateFilter={dateFilter}
              onDateFilterChange={setDateFilter}
              googleToken={googleToken}
              onConnectGoogle={connectGoogleWorkspace}
              onDisconnectGoogle={disconnectGoogleWorkspace}
              isConnecting={googleConnecting}
              onRefresh={() => refreshData(false)}
              onNavigate={(target) => navigateTo(target)}
              notify={notify}
            />
          )}

          {section === 'settings' && (
            <SettingsView
              data={data}
              adminEmail={resolvedEmail || user.email || ''}
              adminName={user.displayName || 'Administrator'}
              onRefresh={() => refreshData(false)}
              notify={notify}
              onOpenWorkspace={() => navigateTo('workspace')}
            />
          )}
        </main>
      </div>

      {/* Global Search Command Palette */}
      <GlobalSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        data={data}
        dateFilter={dateFilter}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onSelect={handleSearchSelect}
      />

      {/* AI Navigation & Help Assistant */}
      <AIAssistantBot
        data={data}
        currentSection={section}
        dateFilter={dateFilter}
        businessName={businessName}
        onNavigate={navigateTo}
      />

      {/* Toast notification */}
      {toast && (
        <div className="fixed bottom-20 right-5 z-50 no-print">
          <div
            className={`px-4 py-3 rounded-lg text-sm font-medium shadow-lg border flex items-center gap-3 ${
              toast.tone === 'error'
                ? 'bg-red-600 text-white border-red-700'
                : 'bg-[#0F2942] dark:bg-amber-500 text-white dark:text-slate-950 border-transparent'
            }`}
          >
            <span>{toast.msg}</span>
            {toast.linkUrl && (
              <a
                href={toast.linkUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline font-semibold whitespace-nowrap shrink-0"
              >
                {toast.linkLabel || 'Open'}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
