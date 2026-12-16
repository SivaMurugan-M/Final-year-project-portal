import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminApi } from '../services/api';
import {
  broadcastAdminSessionEvent,
  clearAdminTabMarker
} from '../utils/adminSessionSync';
import { clearAllAdminDrafts } from '../utils/adminDrafts';

/**
 * Mandatory fresh-login entry point for /admin.
 * Always invalidates any existing administrator session before showing /admin/login.
 */
export default function AdminEntry() {
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;

    async function resetAndRedirect() {
      clearAdminTabMarker();
      clearAllAdminDrafts();
      await adminApi.invalidateSession();
      broadcastAdminSessionEvent('LOGOUT');
      if (active) {
        navigate('/admin/login', {
          replace: true,
          state: { alreadyInvalidated: true }
        });
      }
    }

    resetAndRedirect();

    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <p className="text-sm font-medium text-slate-600">Preparing administrator login...</p>
    </div>
  );
}
