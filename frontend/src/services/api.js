const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export const SESSION_EXPIRED_MESSAGE =
  'Your session has expired due to inactivity. Please log in again.';

let cachedCsrfToken = null;
let unauthorizedHandler = null;

export function onAdminUnauthorized(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null;
    }
  };
}

export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function setCsrfToken(token) {
  cachedCsrfToken = token || null;
}

export async function ensureCsrfToken(forceRefresh = false) {
  if (cachedCsrfToken && !forceRefresh) {
    return cachedCsrfToken;
  }
  const response = await fetch(`${API_BASE}/api/csrf-token`, {
    method: 'GET',
    credentials: 'include'
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(payload.error || 'Failed to obtain security token.', response.status, payload);
  }
  cachedCsrfToken = payload.csrfToken;
  return cachedCsrfToken;
}

async function request(path, options = {}, { requiresCsrf = false, _retried = false } = {}) {
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };

  if (requiresCsrf && options.method && !['GET', 'HEAD', 'OPTIONS'].includes(options.method)) {
    const token = await ensureCsrfToken();
    headers['X-CSRF-Token'] = token;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      ...options,
      headers
    });
  } catch {
    throw new ApiError(
      'Unable to reach the server. Please verify the backend service and local MySQL database are running.',
      0
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : await response.text().catch(() => '');

  // Retry once if CSRF token expired or session rotated
  if (response.status === 403 && requiresCsrf && !_retried && data?.error?.includes('CSRF')) {
    await ensureCsrfToken(true);
    return request(path, options, { requiresCsrf, _retried: true });
  }

  if (!response.ok) {
    const isProtectedAdminRequest =
      path.startsWith('/api/admin') &&
      path !== '/api/admin/login' &&
      path !== '/api/admin/logout';

    if (response.status === 401 && isProtectedAdminRequest && unauthorizedHandler) {
      unauthorizedHandler({
        status: response.status,
        code: typeof data === 'object' ? data?.code : null,
        message: typeof data === 'object' ? data?.error : null
      });
    }

    throw new ApiError(
      (typeof data === 'object' && data?.error) || `Request failed with status ${response.status}.`,
      response.status,
      data
    );
  }

  return data;
}

export const publicApi = {
  getStats: () => request('/api/stats'),
  getDomains: () => request('/api/domains'),
  getProjects: (params = {}) => {
    const query = new URLSearchParams();
    if (params.domainId && params.domainId !== 'ALL') query.set('domainId', params.domainId);
    if (params.status && params.status !== 'ALL') query.set('status', params.status);
    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    const qs = query.toString();
    return request(`/api/projects${qs ? `?${qs}` : ''}`);
  },
  getProjectById: (id) => request(`/api/projects/${id}`),
  selectProject: (id, { studentName, rollNumber, department }) =>
    request(`/api/projects/${id}/select`, {
      method: 'POST',
      body: JSON.stringify({ studentName, rollNumber, department })
    })
};

export const adminApi = {
  login: async (username, password) => {
    setCsrfToken(null);
    const data = await request(
      '/api/admin/login',
      {
        method: 'POST',
        body: JSON.stringify({ username, password })
      },
      { requiresCsrf: true }
    );
    if (data?.csrfToken) {
      setCsrfToken(data.csrfToken);
    }
    return data;
  },
  logout: async () => {
    try {
      return await request('/api/admin/logout', { method: 'POST' }, { requiresCsrf: true });
    } finally {
      setCsrfToken(null);
    }
  },
  invalidateSession: async () => {
    try {
      await request('/api/admin/logout', { method: 'POST' }, { requiresCsrf: true });
    } catch {
      // Lock client state even if server/network logout fails
    } finally {
      setCsrfToken(null);
    }
  },
  recordActivity: () =>
    request('/api/admin/activity', { method: 'POST' }, { requiresCsrf: true }),
  getMe: async () => {
    const data = await request('/api/admin/me');
    if (data?.csrfToken) {
      setCsrfToken(data.csrfToken);
    }
    return data;
  },
  getDashboard: () => request('/api/admin/dashboard'),
  createDomain: (payload) =>
    request(
      '/api/admin/domains',
      { method: 'POST', body: JSON.stringify(payload) },
      { requiresCsrf: true }
    ),
  updateDomain: (id, payload) =>
    request(
      `/api/admin/domains/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      { requiresCsrf: true }
    ),
  deleteDomain: (id) =>
    request(`/api/admin/domains/${id}`, { method: 'DELETE' }, { requiresCsrf: true }),
  createProject: (payload) =>
    request(
      '/api/admin/projects',
      { method: 'POST', body: JSON.stringify(payload) },
      { requiresCsrf: true }
    ),
  updateProject: (id, payload) =>
    request(
      `/api/admin/projects/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      { requiresCsrf: true }
    ),
  deleteProject: (id) =>
    request(`/api/admin/projects/${id}`, { method: 'DELETE' }, { requiresCsrf: true }),
  getSelections: (params = {}) => {
    const query = new URLSearchParams();
    if (params.domainId && params.domainId !== 'ALL') query.set('domainId', params.domainId);
    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    const qs = query.toString();
    return request(`/api/admin/selections${qs ? `?${qs}` : ''}`);
  },
  updateSelectionName: (id, payload) => {
    const body = typeof payload === 'string' ? { studentName: payload } : payload;
    return request(
      `/api/admin/projects/${id}/selection`,
      { method: 'PATCH', body: JSON.stringify(body) },
      { requiresCsrf: true }
    );
  },
  unlockProject: (id) =>
    request(`/api/admin/projects/${id}/unlock`, { method: 'PATCH' }, { requiresCsrf: true }),
  getExportUrl: (params = {}) => {
    const query = new URLSearchParams();
    if (params.domainId && params.domainId !== 'ALL') query.set('domainId', params.domainId);
    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    const qs = query.toString();
    return `${API_BASE}/api/admin/export${qs ? `?${qs}` : ''}`;
  }
};
