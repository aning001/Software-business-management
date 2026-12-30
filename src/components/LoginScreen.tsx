import { ShieldAlert, LogOut, ArrowRight } from 'lucide-react';
import { LOGIN_BANNER_PATH } from '@/src/types/erp';
import { LogoMark } from './ui/SharedUI';

export function LoginScreen({
  loading,
  error,
  unauthorizedEmail,
  onSignIn,
  onSignOut,
}: {
  loading: boolean;
  error: string | null;
  unauthorizedEmail: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F6F8FA] dark:bg-[#0B1120]">
      {/* Left Brand & Fleet Visual Panel */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden bg-[#0F2942]">
        <img
          src={LOGIN_BANNER_PATH}
          alt="Tripurari Travels commercial fleet"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-bottom"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#091A2B]/92 via-[#0F2942]/55 to-[#0F2942]/45" />
        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <div className="flex items-center gap-3">
            <LogoMark size={44} />
            <div>
              <p className="font-display font-bold text-xl tracking-tight text-white">
                TRIPURARI TRAVELS
              </p>
              <p className="text-xs text-slate-300">
                Fleet Operations &amp; Accounting ERP
              </p>
            </div>
          </div>

          <div className="max-w-xl">
            <h1 className="font-display text-4xl font-semibold text-white leading-tight mb-4 text-balance">
              Complete control over your fleet, trips, drivers, and monthly accounts.
            </h1>
            <p className="text-sm text-slate-200 leading-relaxed mb-8">
              Track every kilometre, CNG/petrol/diesel fuel receipt, maintenance bill, driver duty day, customer payment, and operating profit in Indian Rupees (₹).
            </p>
            <div className="grid grid-cols-3 gap-6 pt-6 border-t border-white/15 text-white">
              <div>
                <p className="font-mono text-lg font-semibold tabular-nums">INR (₹)</p>
                <p className="text-xs text-slate-300 mt-0.5">Indian accounting</p>
              </div>
              <div>
                <p className="font-mono text-lg font-semibold tabular-nums">DD-MM-YYYY</p>
                <p className="text-xs text-slate-300 mt-0.5">Standard date format</p>
              </div>
              <div>
                <p className="font-mono text-lg font-semibold">PDF / Excel</p>
                <p className="text-xs text-slate-300 mt-0.5">Invoices &amp; monthly reports</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Form */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-8">
          <div className="flex items-center gap-3 mb-8 lg:hidden">
            <LogoMark size={40} />
            <div>
              <p className="font-display font-bold text-lg text-[#0F2942] dark:text-white">
                TRIPURARI TRAVELS
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fleet &amp; Accounting ERP
              </p>
            </div>
          </div>

          {unauthorizedEmail ? (
            <div>
              <div className="w-11 h-11 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mb-4">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 mb-2">
                {error ? 'Sign-In Verification Issue' : 'Admin Access Required'}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
                {error ? (
                  <>Signed in as <span className="font-medium text-slate-900 dark:text-slate-100">{unauthorizedEmail}</span>.</>
                ) : (
                  <>The account <span className="font-medium text-slate-900 dark:text-slate-100">{unauthorizedEmail}</span> is not authorized to access Tripurari Travels ERP.</>
                )}
              </p>
              {error ? (
                <div className="mb-6 p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 break-words">
                  {error}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
                  This system is restricted to the single designated business administrator account.
                </p>
              )}
              <button
                onClick={onSignOut}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#0F2942] dark:bg-amber-500 text-white dark:text-slate-950 rounded-lg hover:opacity-90 transition-opacity cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign out &amp; switch account
              </button>
            </div>
          ) : (
            <div>
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400 mb-2">
                Administrator Sign In · व्यवस्थापक लॉगिन
              </p>
              <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Welcome back
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-7">
                Sign in with your authorized Google Admin account to manage Tripurari Travels operations, accounting records, and Google Docs &amp; Sheets sync.
              </p>

              {error && (
                <div className="mb-5 p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              <button
                onClick={onSignIn}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 text-sm font-medium bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer shadow-sm"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
                <span>{loading ? 'Signing in...' : 'Sign in with Google'}</span>
                {!loading && <ArrowRight className="w-4 h-4 text-slate-400" />}
              </button>

              <p className="text-xs text-slate-500 dark:text-slate-400 mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 leading-relaxed">
                Protected by Firebase Authentication and strict administrator-only database security rules. With your permission, invoices and reports sync to Google Docs and tables sync to Google Sheets.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
