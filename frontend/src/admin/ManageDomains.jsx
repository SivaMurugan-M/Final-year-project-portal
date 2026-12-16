import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Plus, Pencil, Trash2, Search, Check, X } from 'lucide-react';
import { adminApi, publicApi } from '../services/api';
import { useAdminDraft } from '../hooks/useAdminDraft';
import { readAdminDraft } from '../utils/adminDrafts';
import ConfirmModal from '../components/ConfirmModal';
import DraftStatusBar from '../components/DraftStatusBar';

export default function ManageDomains() {
  const { admin, addToast } = useOutletContext();
  const [domains, setDomains] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Create form
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [clearDraftOpen, setClearDraftOpen] = useState(false);
  const hasRestoredDraftRef = useRef(false);

  // Edit state
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const isDomainDirty = useCallback(
    (vals) => Boolean((vals.name || '').trim() || (vals.description || '').trim()),
    []
  );

  const { hasDraft, setHasDraft, generationRef, syncDraft, clearDraft } = useAdminDraft({
    admin,
    formType: 'domain',
    entityKey: 'new',
    isDirtyFn: isDomainDirty
  });

  useEffect(() => {
    if (!admin || hasRestoredDraftRef.current) return;
    hasRestoredDraftRef.current = true;
    const saved = readAdminDraft(admin, 'domain', 'new');
    if (saved && (saved.name || saved.description)) {
      setName(saved.name || '');
      setDescription(saved.description || '');
      setHasDraft(true);
    }
  }, [admin, setHasDraft]);

  const loadDomains = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await publicApi.getDomains();
      setDomains(res.domains || []);
    } catch (err) {
      addToast('error', err.message || 'Failed to load domains.');
    } finally {
      setIsLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadDomains();
  }, [loadDomains]);

  const filteredDomains = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return domains;
    return domains.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        (d.description && d.description.toLowerCase().includes(q))
    );
  }, [domains, searchQuery]);

  function handleCreateFieldChange(field, value) {
    const nextValues = {
      name,
      description,
      [field]: value
    };
    if (field === 'name') setName(value);
    if (field === 'description') setDescription(value);

    syncDraft(nextValues, {
      overrideEntityKey: 'new',
      expectedGeneration: generationRef.current
    });
  }

  function handleConfirmClearDraft() {
    clearDraft('new');
    setName('');
    setDescription('');
    setClearDraftOpen(false);
    addToast('success', 'Unsaved domain draft cleared.');
  }

  async function handleCreateDomain(e) {
    e.preventDefault();
    if (!name.trim()) {
      addToast('error', 'Domain name is required.');
      return;
    }

    setIsCreating(true);
    try {
      await adminApi.createDomain({ name: name.trim(), description: description.trim() });
      addToast('success', `Domain "${name.trim()}" created.`);
      clearDraft('new');
      setName('');
      setDescription('');
      await loadDomains();
    } catch (err) {
      addToast('error', err.message || 'Failed to create domain.');
    } finally {
      setIsCreating(false);
    }
  }

  function startEdit(domain) {
    setEditingId(domain.id);
    setEditName(domain.name);
    setEditDescription(domain.description || '');
  }

  async function handleSaveEdit(domainId) {
    if (!editName.trim()) {
      addToast('error', 'Domain name cannot be empty.');
      return;
    }

    setIsSavingEdit(true);
    try {
      await adminApi.updateDomain(domainId, {
        name: editName.trim(),
        description: editDescription.trim()
      });
      addToast('success', 'Domain updated successfully.');
      setEditingId(null);
      await loadDomains();
    } catch (err) {
      addToast('error', err.message || 'Failed to update domain.');
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await adminApi.deleteDomain(deleteTarget.id);
      addToast('success', `Domain "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await loadDomains();
    } catch (err) {
      addToast('error', err.message || 'Failed to delete domain.');
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Manage Domains</h2>
        <p className="text-sm text-slate-600">
          Manually create, edit, and organize academic project domains. Newly added domains appear
          immediately in the student portal.
        </p>
      </div>

      {/* Add Domain Form */}
      <form
        onSubmit={handleCreateDomain}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-base font-bold text-slate-900">Add New Domain</h3>
            <DraftStatusBar
              hasDraft={hasDraft}
              disabled={isCreating}
              onRequestClear={() => setClearDraftOpen(true)}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="domain-name" className="mb-1.5 block text-sm font-semibold text-slate-700">
              Domain Name <span className="text-red-600">*</span>
            </label>
            <input
              id="domain-name"
              type="text"
              maxLength={120}
              value={name}
              onChange={(e) => handleCreateFieldChange('name', e.target.value)}
              disabled={isCreating}
              placeholder="e.g., Artificial Intelligence & Machine Learning"
              className="h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
            />
          </div>
          <div>
            <label
              htmlFor="domain-description"
              className="mb-1.5 block text-sm font-semibold text-slate-700"
            >
              Description (Optional)
            </label>
            <input
              id="domain-description"
              type="text"
              maxLength={1000}
              value={description}
              onChange={(e) => handleCreateFieldChange('description', e.target.value)}
              disabled={isCreating}
              placeholder="Brief overview of this academic domain"
              className="h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isCreating}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {isCreating ? 'Adding Domain...' : 'Add Domain'}
          </button>
        </div>
      </form>

      {/* Domain List */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-base font-bold text-slate-900">
            Existing Domains ({filteredDomains.length})
          </h3>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search domains..."
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Domain Name</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-center">Projects</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                    Loading domains...
                  </td>
                </tr>
              ) : filteredDomains.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                    No domains found.
                  </td>
                </tr>
              ) : (
                filteredDomains.map((domain) => {
                  const isEditing = editingId === domain.id;
                  const hasProjects = domain.total_projects > 0;
                  return (
                    <tr key={domain.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3.5 align-top font-semibold text-slate-900">
                        {isEditing ? (
                          <input
                            type="text"
                            maxLength={120}
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal focus:border-navy-600 focus:outline-none"
                          />
                        ) : (
                          domain.name
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-slate-600">
                        {isEditing ? (
                          <input
                            type="text"
                            maxLength={1000}
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                            placeholder="Optional description"
                            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-navy-600 focus:outline-none"
                          />
                        ) : (
                          domain.description || <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-center">
                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                          {domain.total_projects}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 align-top text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingEdit}
                              onClick={() => handleSaveEdit(domain.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              disabled={isSavingEdit}
                              onClick={() => setEditingId(null)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <X className="h-3.5 w-3.5" />
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => startEdit(domain)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={hasProjects}
                              onClick={() => setDeleteTarget(domain)}
                              title={
                                hasProjects
                                  ? 'Cannot delete a domain that contains projects'
                                  : 'Delete empty domain'
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmModal
        isOpen={clearDraftOpen}
        title="Clear Unsaved Domain Draft"
        variant="danger"
        confirmLabel="Clear Draft"
        onConfirm={handleConfirmClearDraft}
        onCancel={() => setClearDraftOpen(false)}
        message="Are you sure you want to clear the unsaved domain name and description draft?"
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Domain"
        variant="danger"
        confirmLabel="Delete Domain"
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete the domain "${deleteTarget.name}"?`
            : ''
        }
      />
    </div>
  );
}
