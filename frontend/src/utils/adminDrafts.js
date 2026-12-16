const DRAFT_PREFIX = 'fyp_admin_draft:v1:';
const ACTIVE_EDIT_PREFIX = 'fyp_admin_active_edit:v1:';

/**
 * Build a stable administrator scope identifier for draft isolation.
 */
export function getAdminDraftScope(admin) {
  if (!admin || !admin.id || !admin.username) {
    return null;
  }
  return `admin_${admin.id}_${String(admin.username).trim().toLowerCase()}`;
}

export function buildDraftStorageKey(admin, formType, entityKey = 'new') {
  const scope = getAdminDraftScope(admin);
  if (!scope) return null;
  return `${DRAFT_PREFIX}${scope}:${formType}:${entityKey}`;
}

export function buildActiveEditKey(admin, formType) {
  const scope = getAdminDraftScope(admin);
  if (!scope) return null;
  return `${ACTIVE_EDIT_PREFIX}${scope}:${formType}`;
}

/**
 * Safely read a scoped draft from sessionStorage.
 */
export function readAdminDraft(admin, formType, entityKey = 'new') {
  const key = buildDraftStorageKey(admin, formType, entityKey);
  if (!key) return null;

  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Safely write a scoped draft to sessionStorage.
 */
export function writeAdminDraft(admin, formType, entityKey = 'new', data = {}) {
  const key = buildDraftStorageKey(admin, formType, entityKey);
  if (!key) return false;

  try {
    sessionStorage.setItem(
      key,
      JSON.stringify({
        ...data,
        updatedAt: Date.now()
      })
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove a specific scoped draft from sessionStorage.
 */
export function removeAdminDraft(admin, formType, entityKey = 'new') {
  const key = buildDraftStorageKey(admin, formType, entityKey);
  if (!key) return;

  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

export function readActiveEditEntity(admin, formType) {
  const key = buildActiveEditKey(admin, formType);
  if (!key) return null;
  try {
    return sessionStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

export function writeActiveEditEntity(admin, formType, entityId) {
  const key = buildActiveEditKey(admin, formType);
  if (!key) return;
  try {
    if (entityId) {
      sessionStorage.setItem(key, String(entityId));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Remove drafts belonging to other admin accounts when a different admin logs in.
 */
export function purgeOtherAdminDrafts(currentAdmin) {
  const currentScope = getAdminDraftScope(currentAdmin);
  if (!currentScope) return;

  try {
    const keysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (!key) continue;
      if (
        (key.startsWith(DRAFT_PREFIX) && !key.startsWith(`${DRAFT_PREFIX}${currentScope}:`)) ||
        (key.startsWith(ACTIVE_EDIT_PREFIX) &&
          !key.startsWith(`${ACTIVE_EDIT_PREFIX}${currentScope}:`))
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

/**
 * Clear all admin form drafts in the current tab (used on explicit logout).
 */
export function clearAllAdminDrafts() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && (key.startsWith(DRAFT_PREFIX) || key.startsWith(ACTIVE_EDIT_PREFIX))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}
