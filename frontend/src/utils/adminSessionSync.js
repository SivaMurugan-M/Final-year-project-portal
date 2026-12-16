const CHANNEL_NAME = 'fyp_admin_session_channel';
const STORAGE_EVENT_KEY = 'fyp_admin_session_event';
const ADMIN_TAB_MARKER_KEY = 'fyp_admin_tab_active';

/**
 * Mark the current browser tab as having entered the authenticated admin area.
 * Kept strictly in per-tab sessionStorage (no credentials or tokens stored).
 */
export function markAdminTabActive() {
  try {
    sessionStorage.setItem(ADMIN_TAB_MARKER_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

/**
 * Clear the per-tab admin marker.
 */
export function clearAdminTabMarker() {
  try {
    sessionStorage.removeItem(ADMIN_TAB_MARKER_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Check and consume the per-tab admin marker when entering the public portal.
 */
export function consumeAdminTabMarker() {
  try {
    const active = sessionStorage.getItem(ADMIN_TAB_MARKER_KEY) === '1';
    if (active) {
      sessionStorage.removeItem(ADMIN_TAB_MARKER_KEY);
    }
    return active;
  } catch {
    return false;
  }
}

/**
 * Notify other open admin tabs about logout or session expiration.
 */
export function broadcastAdminSessionEvent(type) {
  const payload = { type, at: Date.now() };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    // ignore BroadcastChannel failures
  }

  try {
    localStorage.setItem(STORAGE_EVENT_KEY, JSON.stringify(payload));
    localStorage.removeItem(STORAGE_EVENT_KEY);
  } catch {
    // ignore localStorage failures
  }
}

/**
 * Subscribe to cross-tab admin logout/session-expiration events.
 */
export function subscribeAdminSessionSync(onEvent) {
  let channel = null;

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event?.data?.type) {
          onEvent(event.data);
        }
      };
    }
  } catch {
    channel = null;
  }

  const handleStorage = (event) => {
    if (event.key !== STORAGE_EVENT_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue);
      if (parsed?.type) {
        onEvent(parsed);
      }
    } catch {
      // ignore malformed event
    }
  };

  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // ignore close error
      }
    }
  };
}
