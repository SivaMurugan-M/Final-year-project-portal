import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  GraduationCap,
  LayoutDashboard,
  Layers,
  FolderKanban,
  Users,
  FileSpreadsheet,
  LogOut,
  Menu,
  X,
  ExternalLink
} from 'lucide-react';
import {
  adminApi,
  onAdminUnauthorized,
  SESSION_EXPIRED_MESSAGE,
  setCsrfToken
} from '../services/api';
import {
  broadcastAdminSessionEvent,
  clearAdminTabMarker,
  markAdminTabActive,
  subscribeAdminSessionSync
} from '../utils/adminSessionSync';
import { clearAllAdminDrafts, purgeOtherAdminDrafts } from '../utils/adminDrafts';
import ToastContainer from '../components/ToastContainer';

const DEFAULT_IDLE_TIMEOUT_MS = 30000;

const NAV_ITEMS = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/domains', label: 'Manage Domains', icon: Layers, end: false },
  { to: '/admin/projects', label: 'Manage Projects', icon: FolderKanban, end: false },
  { to: '/admin/selections', label: 'Student Selections', icon: Users, end: false },
  { to: '/admin/export', label: 'Export Reports', icon: FileSpreadsheet, end: false }
];

export default function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();

  const [admin, setAdmin] = useState(null);
  const [authStatus, setAuthStatus] = useState('checking'); // 'checking' | 'authenticated' | 'unauthenticated'
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [toasts, setToasts] = useState([]);

  const idleTimeoutMsRef = useRef(DEFAULT_IDLE_TIMEOUT_MS);
  const lastActivityRef = useRef(Date.now());
  const lastSyncAtRef = useRef(0);
  const hasUnsyncedActivityRef = useRef(false);
  const wasInactiveWindowRef = useRef(false);
  const isTerminatingRef = useRef(false);
  const prevPathRef = useRef(location.pathname);

  const expiryTimerRef = useRef(null);
  const heartbeatIntervalRef = useRef(null);
  const trailingSyncTimerRef = useRef(null);

  const addToast = useCallback((type, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearAllTimers = useCallback(() => {
    if (expiryTimerRef.current) {
      clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }
    if (heartbeatIntervalRef.current) {
      clearInterval(heartbeatIntervalRef.current);
      heartbeatIntervalRef.current = null;
    }
    if (trailingSyncTimerRef.current) {
      clearTimeout(trailingSyncTimerRef.current);
      trailingSyncTimerRef.current = null;
    }
  }, []);

  const terminateAdminSession = useCallback(
    async ({
      reason = 'manual',
      targetPath = '/admin/login',
      skipServerRequest = false,
      broadcast = true
    } = {}) => {
      if (isTerminatingRef.current) return;
      isTerminatingRef.current = true;

      clearAllTimers();
      clearAdminTabMarker();
      if (reason !== 'expired') {
        clearAllAdminDrafts();
      }
      setAdmin(null);
      setToasts([]);
      setCsrfToken(null);
      setAuthStatus('unauthenticated');

      if (broadcast) {
        broadcastAdminSessionEvent(reason === 'expired' ? 'SESSION_EXPIRED' : 'LOGOUT');
      }

      if (!skipServerRequest) {
        await adminApi.invalidateSession();
      }

      navigate(targetPath, {
        replace: true,
        state:
          targetPath === '/admin/login'
            ? {
                alreadyInvalidated: true,
                ...(reason === 'expired' ? { sessionExpiredMessage: SESSION_EXPIRED_MESSAGE } : {})
              }
            : undefined
      });
    },
    [clearAllTimers, navigate]
  );

  const isDeadlineExceeded = useCallback(() => {
    return Date.now() - lastActivityRef.current >= idleTimeoutMsRef.current;
  }, []);

  const scheduleExpiryCheck = useCallback(() => {
    if (expiryTimerRef.current) {
      clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }

    const elapsed = Date.now() - lastActivityRef.current;
    const remaining = Math.max(0, idleTimeoutMsRef.current - elapsed);

    expiryTimerRef.current = setTimeout(() => {
      if (isTerminatingRef.current) return;
      if (isDeadlineExceeded()) {
        terminateAdminSession({ reason: 'expired' });
      } else {
        scheduleExpiryCheck();
      }
    }, remaining);
  }, [isDeadlineExceeded, terminateAdminSession]);

  const flushActivityToServer = useCallback(() => {
    if (isTerminatingRef.current || !hasUnsyncedActivityRef.current) return;
    if (isDeadlineExceeded()) {
      terminateAdminSession({ reason: 'expired' });
      return;
    }

    hasUnsyncedActivityRef.current = false;
    lastSyncAtRef.current = Date.now();

    adminApi
      .recordActivity()
      .then((res) => {
        if (res?.idleTimeoutMs) {
          idleTimeoutMsRef.current = res.idleTimeoutMs;
        }
      })
      .catch((err) => {
        if (err?.status === 401) {
          terminateAdminSession({
            reason: err?.data?.code === 'SESSION_EXPIRED' ? 'expired' : 'manual',
            skipServerRequest: true
          });
        }
      });
  }, [isDeadlineExceeded, terminateAdminSession]);

  const recordUserActivity = useCallback(() => {
    if (authStatus !== 'authenticated' || isTerminatingRef.current) return;
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return;

    if (isDeadlineExceeded()) {
      terminateAdminSession({ reason: 'expired' });
      return;
    }

    const now = Date.now();
    lastActivityRef.current = now;
    hasUnsyncedActivityRef.current = true;
    scheduleExpiryCheck();

    const syncThrottleMs = Math.min(5000, Math.max(1000, Math.floor(idleTimeoutMsRef.current / 6)));
    const sinceLastSync = now - lastSyncAtRef.current;

    if (sinceLastSync >= syncThrottleMs) {
      if (trailingSyncTimerRef.current) {
        clearTimeout(trailingSyncTimerRef.current);
        trailingSyncTimerRef.current = null;
      }
      flushActivityToServer();
    } else if (!trailingSyncTimerRef.current) {
      trailingSyncTimerRef.current = setTimeout(() => {
        trailingSyncTimerRef.current = null;
        flushActivityToServer();
      }, syncThrottleMs - sinceLastSync);
    }
  }, [
    authStatus,
    flushActivityToServer,
    isDeadlineExceeded,
    scheduleExpiryCheck,
    terminateAdminSession
  ]);

  // Initial server session verification before rendering any protected content
  useEffect(() => {
    let active = true;
    isTerminatingRef.current = false;

    adminApi
      .getMe()
      .then((res) => {
        if (!active) return;

        const serverTimeout = res?.idleTimeoutMs || DEFAULT_IDLE_TIMEOUT_MS;
        const serverElapsed = typeof res?.elapsedMs === 'number' ? res.elapsedMs : 0;

        if (serverElapsed >= serverTimeout) {
          terminateAdminSession({ reason: 'expired' });
          return;
        }

        const effectiveLastActivity = Date.now() - serverElapsed;
        idleTimeoutMsRef.current = serverTimeout;
        lastActivityRef.current = effectiveLastActivity;
        lastSyncAtRef.current = effectiveLastActivity;
        hasUnsyncedActivityRef.current = false;
        purgeOtherAdminDrafts(res.admin);
        markAdminTabActive();
        setAdmin(res.admin);
        setAuthStatus('authenticated');
      })
      .catch((err) => {
        if (!active) return;
        const expired = err?.data?.code === 'SESSION_EXPIRED';
        terminateAdminSession({
          reason: expired ? 'expired' : 'manual',
          skipServerRequest: true,
          broadcast: false
        });
      });

    return () => {
      active = false;
    };
  }, [terminateAdminSession]);

  // Subscribe to 401 responses from any admin API request and cross-tab session invalidation
  useEffect(() => {
    if (authStatus !== 'authenticated') return undefined;

    const unsubscribeUnauthorized = onAdminUnauthorized((info) => {
      terminateAdminSession({
        reason: info?.code === 'SESSION_EXPIRED' ? 'expired' : 'manual',
        skipServerRequest: true
      });
    });

    const unsubscribeSync = subscribeAdminSessionSync((event) => {
      if (event.type === 'SESSION_EXPIRED' || event.type === 'LOGOUT') {
        terminateAdminSession({
          reason: event.type === 'SESSION_EXPIRED' ? 'expired' : 'manual',
          skipServerRequest: true,
          broadcast: false
        });
      }
    });

    return () => {
      unsubscribeUnauthorized();
      unsubscribeSync();
    };
  }, [authStatus, terminateAdminSession]);

  // Attach genuine user activity listeners, real-timestamp heartbeat, and visibility/focus/pageshow checks
  useEffect(() => {
    if (authStatus !== 'authenticated') return undefined;

    scheduleExpiryCheck();
    heartbeatIntervalRef.current = setInterval(() => {
      if (isDeadlineExceeded()) {
        terminateAdminSession({ reason: 'expired' });
      }
    }, 1000);

    const handleUserActivity = () => {
      recordUserActivity();
    };

    const handleInactiveWindow = () => {
      wasInactiveWindowRef.current = true;
    };

    const verifySessionOnReturn = async () => {
      if (isTerminatingRef.current) return;

      if (isDeadlineExceeded()) {
        terminateAdminSession({ reason: 'expired' });
        return;
      }

      if (!wasInactiveWindowRef.current) return;
      wasInactiveWindowRef.current = false;

      // Revalidate session in the background without unmounting active form Outlet
      try {
        const res = await adminApi.getMe();
        if (isTerminatingRef.current) return;

        const serverTimeout = res?.idleTimeoutMs || idleTimeoutMsRef.current;
        const serverElapsed = typeof res?.elapsedMs === 'number' ? res.elapsedMs : 0;
        idleTimeoutMsRef.current = serverTimeout;

        if (serverElapsed >= serverTimeout || Date.now() - lastActivityRef.current >= serverTimeout) {
          terminateAdminSession({ reason: 'expired' });
          return;
        }

        scheduleExpiryCheck();
      } catch (err) {
        terminateAdminSession({
          reason: err?.data?.code === 'SESSION_EXPIRED' ? 'expired' : 'manual',
          skipServerRequest: true
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleInactiveWindow();
      } else if (document.visibilityState === 'visible') {
        verifySessionOnReturn();
      }
    };

    const handlePageShow = () => {
      wasInactiveWindowRef.current = true;
      verifySessionOnReturn();
    };

    const activityEvents = ['mousemove', 'mousedown', 'click', 'keydown', 'touchstart', 'input', 'change'];
    activityEvents.forEach((evt) => {
      window.addEventListener(evt, handleUserActivity, { passive: true });
    });
    window.addEventListener('scroll', handleUserActivity, { passive: true, capture: true });
    window.addEventListener('blur', handleInactiveWindow);
    window.addEventListener('focus', verifySessionOnReturn);
    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearAllTimers();
      activityEvents.forEach((evt) => {
        window.removeEventListener(evt, handleUserActivity);
      });
      window.removeEventListener('scroll', handleUserActivity, { capture: true });
      window.removeEventListener('blur', handleInactiveWindow);
      window.removeEventListener('focus', verifySessionOnReturn);
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    authStatus,
    clearAllTimers,
    isDeadlineExceeded,
    recordUserActivity,
    scheduleExpiryCheck,
    terminateAdminSession
  ]);

  // Count internal admin route transitions as activity (after verifying not expired)
  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      prevPathRef.current = location.pathname;
      if (authStatus === 'authenticated') {
        if (isDeadlineExceeded()) {
          terminateAdminSession({ reason: 'expired' });
        } else {
          recordUserActivity();
        }
      }
    }
  }, [authStatus, isDeadlineExceeded, location.pathname, recordUserActivity, terminateAdminSession]);

  async function handleLogout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    await terminateAdminSession({ reason: 'manual', targetPath: '/admin/login' });
  }

  async function handleLeaveToStudentPortal() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    await terminateAdminSession({ reason: 'manual', targetPath: '/' });
  }

  if (authStatus === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-sm font-medium text-slate-600">Verifying administrator session...</p>
      </div>
    );
  }

  if (authStatus === 'unauthenticated' || !admin) {
    return <Navigate to="/admin/login" replace />;
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-navy-900 text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
            <GraduationCap className="h-6 w-6 text-white" />
          </div>
          <div>
            <p className="text-sm font-bold leading-tight">Project Portal</p>
            <p className="text-xs text-navy-200">Admin Console</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="rounded-lg p-1 text-navy-200 hover:bg-white/10 lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Admin Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-white text-navy-900 shadow-sm'
                    : 'text-navy-100 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3 space-y-2">
        <button
          type="button"
          onClick={handleLeaveToStudentPortal}
          disabled={isLoggingOut}
          className="flex w-full items-center gap-2.5 rounded-lg px-3.5 py-2 text-xs font-medium text-navy-200 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-60"
        >
          <ExternalLink className="h-4 w-4" />
          <span>View Student Portal</span>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          className="flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/20 hover:text-white disabled:opacity-60"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>{isLoggingOut ? 'Logging out...' : 'Logout'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw]">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Panel */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-base font-bold text-slate-900 sm:text-lg">
              Administrator Dashboard
            </h1>
          </div>

          <div className="flex items-center gap-3 text-sm text-slate-600">
            <span className="hidden sm:inline">Signed in as</span>
            <span className="rounded-full bg-navy-50 px-3 py-1 text-xs font-semibold text-navy-800 border border-navy-200">
              {admin?.username}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet context={{ admin, addToast }} />
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
