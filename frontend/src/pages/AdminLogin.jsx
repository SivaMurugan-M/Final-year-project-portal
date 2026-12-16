import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { GraduationCap, Lock, ArrowLeft, AlertCircle } from 'lucide-react';
import { adminApi, setCsrfToken } from '../services/api';
import { clearAdminTabMarker } from '../utils/adminSessionSync';

export default function AdminLogin() {
  const navigate = useNavigate();
  const location = useLocation();
  const sessionExpiredMessage = location.state?.sessionExpiredMessage || '';
  const alreadyInvalidated = Boolean(location.state?.alreadyInvalidated);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPreparing, setIsPreparing] = useState(!alreadyInvalidated);

  useEffect(() => {
    let active = true;
    clearAdminTabMarker();

    if (alreadyInvalidated) {
      setCsrfToken(null);
      setIsPreparing(false);
      return undefined;
    }

    // Never auto-redirect to dashboard from an old session; invalidate any leftover session
    adminApi
      .invalidateSession()
      .catch(() => {})
      .finally(() => {
        if (active) {
          setIsPreparing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [alreadyInvalidated]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await adminApi.login(username.trim(), password);
      navigate('/admin/dashboard', {
        replace: true,
        state: {
          sessionMeta: {
            idleTimeoutMs: res.idleTimeoutMs,
            lastActivityAt: res.lastActivityAt
          }
        }
      });
    } catch (err) {
      setError(err.message || 'Sign-in failed. Please verify your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isPreparing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-sm font-medium text-slate-500">Preparing administrator sign in...</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-12">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-800 text-white shadow-md">
            <GraduationCap className="h-8 w-8" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">Administrator Sign In</h1>
          <p className="mt-1 text-sm text-slate-600">
            Final Year Project Selection Portal
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
          {sessionExpiredMessage && !error && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{sessionExpiredMessage}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="admin-username"
                className="mb-1.5 block text-sm font-semibold text-slate-700"
              >
                Username
              </label>
              <input
                id="admin-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isSubmitting}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100 disabled:bg-slate-100"
                placeholder="Enter admin username"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-sm font-semibold text-slate-700"
              >
                Password
              </label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100 disabled:bg-slate-100"
                placeholder="Enter password"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-600 focus:ring-offset-2 disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {isSubmitting ? 'Signing In...' : 'Sign In'}
            </button>
          </form>
        </div>

        <div className="text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-700 hover:text-navy-900 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Student Portal
          </Link>
        </div>
      </div>
    </div>
  );
}
