import { useCallback, useEffect, useRef, useState } from 'react';
import { readAdminDraft, removeAdminDraft, writeAdminDraft } from '../utils/adminDrafts';

/**
 * Reusable per-admin, per-form, per-entity sessionStorage draft manager.
 * Guarantees synchronous persistence on input changes and generation-safe clearing
 * after successful backend saves.
 */
export function useAdminDraft({ admin, formType, entityKey = 'new', isDirtyFn }) {
  const [hasDraft, setHasDraft] = useState(false);
  const generationRef = useRef(0);
  const prevKeyRef = useRef(`${formType}:${entityKey}`);

  useEffect(() => {
    prevKeyRef.current = `${formType}:${entityKey}`;
  }, [formType, entityKey]);

  const loadDraft = useCallback(
    (overrideEntityKey = entityKey) => {
      if (!admin) return null;
      const draft = readAdminDraft(admin, formType, overrideEntityKey);
      setHasDraft(Boolean(draft));
      return draft;
    },
    [admin, formType, entityKey]
  );

  const syncDraft = useCallback(
    (values, { overrideEntityKey = entityKey, expectedGeneration = generationRef.current } = {}) => {
      if (!admin) return;
      if (expectedGeneration !== generationRef.current) return;

      if (isDirtyFn(values)) {
        writeAdminDraft(admin, formType, overrideEntityKey, values);
        setHasDraft(true);
      } else {
        removeAdminDraft(admin, formType, overrideEntityKey);
        setHasDraft(false);
      }
    },
    [admin, formType, entityKey, isDirtyFn]
  );

  const clearDraft = useCallback(
    (overrideEntityKey = entityKey) => {
      generationRef.current += 1;
      if (admin) {
        removeAdminDraft(admin, formType, overrideEntityKey);
      }
      setHasDraft(false);
    },
    [admin, formType, entityKey]
  );

  return {
    hasDraft,
    setHasDraft,
    generationRef,
    loadDraft,
    syncDraft,
    clearDraft
  };
}
