import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Plus,
  Search,
  BookOpen,
  Pencil,
  Trash2,
  Unlock,
  X
} from 'lucide-react';
import { adminApi, publicApi } from '../services/api';
import { useAdminDraft } from '../hooks/useAdminDraft';
import {
  readActiveEditEntity,
  readAdminDraft,
  removeAdminDraft,
  writeActiveEditEntity
} from '../utils/adminDrafts';
import StatusBadge from '../components/StatusBadge';
import AbstractModal from '../components/AbstractModal';
import ConfirmModal from '../components/ConfirmModal';
import SelectField from '../components/SelectField';
import DraftStatusBar from '../components/DraftStatusBar';

export default function ManageProjects() {
  const { admin, addToast } = useOutletContext();
  const [domains, setDomains] = useState([]);
  const [projects, setProjects] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Add/Edit form state
  const [editingProject, setEditingProject] = useState(null);
  const [domainId, setDomainId] = useState('');
  const [title, setTitle] = useState('');
  const [abstract, setAbstract] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDomainId, setFilterDomainId] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');

  // Modals
  const [abstractProject, setAbstractProject] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [unlockTarget, setUnlockTarget] = useState(null);
  const [clearDraftOpen, setClearDraftOpen] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);

  const hasInitializedDraftRef = useRef(false);
  const defaultDomainId = domains.length > 0 ? String(domains[0].id) : '';
  const entityKey = editingProject ? String(editingProject.id) : 'new';

  const isProjectDirty = useCallback(
    (vals) => {
      if (editingProject) {
        return (
          String(vals.domainId || '') !== String(editingProject.domain_id) ||
          (vals.title || '') !== editingProject.title ||
          (vals.abstract || '') !== editingProject.abstract
        );
      }
      return (
        Boolean((vals.title || '').trim()) ||
        Boolean((vals.abstract || '').trim()) ||
        (Boolean(vals.domainId) && Boolean(defaultDomainId) && String(vals.domainId) !== defaultDomainId)
      );
    },
    [defaultDomainId, editingProject]
  );

  const { hasDraft, setHasDraft, generationRef, syncDraft, clearDraft } = useAdminDraft({
    admin,
    formType: 'project',
    entityKey,
    isDirtyFn: isProjectDirty
  });

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [domainsRes, projectsRes] = await Promise.all([
        publicApi.getDomains(),
        publicApi.getProjects()
      ]);
      const loadedDomains = domainsRes.domains || [];
      const loadedProjects = projectsRes.projects || [];
      setDomains(loadedDomains);
      setProjects(loadedProjects);

      const fallbackDomainId = loadedDomains.length > 0 ? String(loadedDomains[0].id) : '';

      if (!hasInitializedDraftRef.current) {
        hasInitializedDraftRef.current = true;
        const activeEditId = admin ? readActiveEditEntity(admin, 'project') : null;
        const activeProject = activeEditId
          ? loadedProjects.find((p) => String(p.id) === String(activeEditId) && p.status !== 'LOCKED')
          : null;

        if (activeProject) {
          setEditingProject(activeProject);
          const editDraft = readAdminDraft(admin, 'project', String(activeProject.id));
          if (editDraft) {
            setDomainId(String(editDraft.domainId || activeProject.domain_id));
            setTitle(editDraft.title ?? activeProject.title);
            setAbstract(editDraft.abstract ?? activeProject.abstract);
            setHasDraft(true);
          } else {
            setDomainId(String(activeProject.domain_id));
            setTitle(activeProject.title);
            setAbstract(activeProject.abstract);
            setHasDraft(false);
          }
        } else {
          if (activeEditId && admin) {
            writeActiveEditEntity(admin, 'project', null);
          }
          const newDraft = admin ? readAdminDraft(admin, 'project', 'new') : null;
          if (newDraft) {
            setDomainId(String(newDraft.domainId || fallbackDomainId));
            setTitle(newDraft.title || '');
            setAbstract(newDraft.abstract || '');
            setHasDraft(true);
          } else {
            setDomainId((prev) => prev || fallbackDomainId);
            setHasDraft(false);
          }
        }
      } else {
        setDomainId((prev) => prev || fallbackDomainId);
      }
    } catch (err) {
      addToast('error', err.message || 'Failed to load projects.');
    } finally {
      setIsLoading(false);
    }
  }, [addToast, admin, setHasDraft]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (filterDomainId !== 'ALL' && String(p.domain_id) !== String(filterDomainId)) return false;
      if (filterStatus !== 'ALL' && p.status !== filterStatus) return false;
      if (q) {
        const matchesTitle = p.title.toLowerCase().includes(q);
        const matchesCode = p.project_code.toLowerCase().includes(q);
        const matchesStudent = (p.selected_by || '').toLowerCase().includes(q);
        const matchesRoll = (p.selected_roll_number || '').toLowerCase().includes(q);
        if (!matchesTitle && !matchesCode && !matchesStudent && !matchesRoll) return false;
      }
      return true;
    });
  }, [projects, filterDomainId, filterStatus, searchQuery]);

  function handleFormChange(field, value) {
    const nextValues = {
      domainId,
      title,
      abstract,
      [field]: value
    };

    if (field === 'domainId') setDomainId(value);
    if (field === 'title') setTitle(value);
    if (field === 'abstract') setAbstract(value);

    syncDraft(nextValues, {
      overrideEntityKey: entityKey,
      expectedGeneration: generationRef.current
    });
  }

  function resetFormToNew() {
    setEditingProject(null);
    if (admin) {
      writeActiveEditEntity(admin, 'project', null);
    }
    const newDraft = admin ? readAdminDraft(admin, 'project', 'new') : null;
    if (newDraft) {
      setDomainId(String(newDraft.domainId || defaultDomainId));
      setTitle(newDraft.title || '');
      setAbstract(newDraft.abstract || '');
      setHasDraft(true);
    } else {
      setDomainId(defaultDomainId);
      setTitle('');
      setAbstract('');
      setHasDraft(false);
    }
  }

  function startEdit(project) {
    if (project.status === 'LOCKED') return;
    setEditingProject(project);
    if (admin) {
      writeActiveEditEntity(admin, 'project', project.id);
    }

    const editDraft = admin ? readAdminDraft(admin, 'project', String(project.id)) : null;
    if (editDraft) {
      setDomainId(String(editDraft.domainId || project.domain_id));
      setTitle(editDraft.title ?? project.title);
      setAbstract(editDraft.abstract ?? project.abstract);
      setHasDraft(true);
    } else {
      setDomainId(String(project.domain_id));
      setTitle(project.title);
      setAbstract(project.abstract);
      setHasDraft(false);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleCancelEdit() {
    clearDraft(entityKey);
    resetFormToNew();
  }

  function handleConfirmClearDraft() {
    clearDraft(entityKey);
    if (editingProject) {
      setDomainId(String(editingProject.domain_id));
      setTitle(editingProject.title);
      setAbstract(editingProject.abstract);
    } else {
      setDomainId(defaultDomainId);
      setTitle('');
      setAbstract('');
    }
    setClearDraftOpen(false);
    addToast('success', 'Unsaved project draft cleared.');
  }

  async function handleSaveProject(e) {
    e.preventDefault();
    if (!domainId) {
      addToast('error', 'Please select a domain first.');
      return;
    }
    if (!title.trim()) {
      addToast('error', 'Project title is required.');
      return;
    }
    if (abstract.trim().length < 20) {
      addToast('error', 'Project abstract must be at least 20 characters long.');
      return;
    }

    const activeKey = entityKey;
    const targetProject = editingProject;
    setIsSaving(true);
    try {
      const payload = {
        domainId: Number(domainId),
        title: title.trim(),
        abstract: abstract.trim()
      };

      if (targetProject) {
        await adminApi.updateProject(targetProject.id, payload);
        addToast('success', `Project ${targetProject.project_code} updated successfully.`);
      } else {
        const res = await adminApi.createProject(payload);
        addToast('success', `Project ${res.project.project_code} created successfully.`);
      }

      clearDraft(activeKey);
      if (admin) {
        writeActiveEditEntity(admin, 'project', null);
      }
      setEditingProject(null);
      setDomainId(defaultDomainId);
      setTitle('');
      setAbstract('');
      setHasDraft(false);
      await loadData();
    } catch (err) {
      addToast('error', err.message || 'Failed to save project.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsActionLoading(true);
    try {
      await adminApi.deleteProject(deleteTarget.id);
      addToast('success', `Project ${deleteTarget.project_code} deleted.`);
      if (admin) {
        removeAdminDraft(admin, 'project', String(deleteTarget.id));
      }
      if (editingProject?.id === deleteTarget.id) {
        clearDraft(String(deleteTarget.id));
        resetFormToNew();
      }
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      addToast('error', err.message || 'Failed to delete project.');
      setDeleteTarget(null);
    } finally {
      setIsActionLoading(false);
    }
  }

  async function handleConfirmUnlock() {
    if (!unlockTarget) return;
    setIsActionLoading(true);
    try {
      await adminApi.unlockProject(unlockTarget.id);
      addToast('success', `Project ${unlockTarget.project_code} unlocked and made available.`);
      setUnlockTarget(null);
      await loadData();
    } catch (err) {
      addToast('error', err.message || 'Failed to unlock project.');
      setUnlockTarget(null);
    } finally {
      setIsActionLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Manage Projects</h2>
        <p className="text-sm text-slate-600">
          Manually enter project titles and abstracts. Unique project codes (e.g. PRJ-001) are
          assigned automatically.
        </p>
      </div>

      {/* Project Entry / Edit Form */}
      <form
        onSubmit={handleSaveProject}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-base font-bold text-slate-900">
              {editingProject
                ? `Edit Project (${editingProject.project_code})`
                : 'Add New Project'}
            </h3>
            <DraftStatusBar
              hasDraft={hasDraft}
              disabled={isSaving}
              onRequestClear={() => setClearDraftOpen(true)}
            />
          </div>

          {editingProject && (
            <button
              type="button"
              onClick={handleCancelEdit}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              Cancel Edit
            </button>
          )}
        </div>

        {domains.length === 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            No domains exist yet. Please create at least one domain under{' '}
            <strong>Manage Domains</strong> before adding projects.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="project-domain"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  Select Domain <span className="text-red-600">*</span>
                </label>
                <SelectField
                  id="project-domain"
                  value={domainId}
                  onChange={(e) => handleFormChange('domainId', e.target.value)}
                  disabled={isSaving}
                >
                  <option value="">-- Select a domain --</option>
                  {domains.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </SelectField>
              </div>

              <div>
                <label
                  htmlFor="project-title"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  Project Title <span className="text-red-600">*</span>
                </label>
                <input
                  id="project-title"
                  type="text"
                  maxLength={255}
                  value={title}
                  onChange={(e) => handleFormChange('title', e.target.value)}
                  disabled={isSaving}
                  placeholder="Enter exact project title"
                  className="h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="project-abstract"
                className="mb-1.5 block text-sm font-semibold text-slate-700"
              >
                Project Abstract <span className="text-red-600">*</span>
              </label>
              <textarea
                id="project-abstract"
                rows={4}
                maxLength={10000}
                value={abstract}
                onChange={(e) => handleFormChange('abstract', e.target.value)}
                disabled={isSaving}
                placeholder="Enter the complete project abstract (minimum 20 characters)..."
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-700 px-5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                {isSaving
                  ? 'Saving...'
                  : editingProject
                  ? 'Update Project'
                  : 'Save Project'}
              </button>
            </div>
          </>
        )}
      </form>

      {/* Projects Table & Filters */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <h3 className="text-base font-bold text-slate-900">
            Projects List ({filteredProjects.length})
          </h3>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, ID, student, or roll..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              />
            </div>

            <SelectField
              value={filterDomainId}
              onChange={(e) => setFilterDomainId(e.target.value)}
              aria-label="Filter by domain"
              wrapperClassName="w-full sm:w-52"
            >
              <option value="ALL">All Domains</option>
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </SelectField>

            <SelectField
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              aria-label="Filter by availability"
              wrapperClassName="w-full sm:w-40"
            >
              <option value="ALL">All Statuses</option>
              <option value="AVAILABLE">Available</option>
              <option value="LOCKED">Locked</option>
            </SelectField>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Project ID</th>
                <th className="px-4 py-3">Title & Domain</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Selected By</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    Loading projects...
                  </td>
                </tr>
              ) : filteredProjects.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    No projects match the current filter.
                  </td>
                </tr>
              ) : (
                filteredProjects.map((project) => {
                  const isLocked = project.status === 'LOCKED';
                  return (
                    <tr key={project.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3.5 align-top font-semibold text-navy-700 whitespace-nowrap">
                        {project.project_code}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-semibold text-slate-900">{project.title}</p>
                        <p className="text-xs text-slate-500">{project.domain_name}</p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <StatusBadge status={project.status} />
                      </td>
                      <td className="px-4 py-3.5 align-top text-slate-700">
                        {project.selected_by ? (
                          <div>
                            <p className="font-medium text-slate-900">{project.selected_by}</p>
                            {(project.selected_roll_number || project.selected_department) && (
                              <p className="text-xs text-slate-500">
                                {[project.selected_roll_number, project.selected_department]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 align-top text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAbstractProject(project)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            Abstract
                          </button>
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => startEdit(project)}
                            title={
                              isLocked
                                ? 'Locked projects cannot be edited'
                                : 'Edit project details'
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => setDeleteTarget(project)}
                            title={
                              isLocked
                                ? 'Locked projects cannot be deleted'
                                : 'Delete available project'
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                          {isLocked && (
                            <button
                              type="button"
                              onClick={() => setUnlockTarget(project)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <Unlock className="h-3.5 w-3.5" />
                              Unlock
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AbstractModal project={abstractProject} onClose={() => setAbstractProject(null)} />

      <ConfirmModal
        isOpen={clearDraftOpen}
        title="Clear Unsaved Project Draft"
        variant="danger"
        confirmLabel="Clear Draft"
        onConfirm={handleConfirmClearDraft}
        onCancel={() => setClearDraftOpen(false)}
        message={
          editingProject
            ? `Are you sure you want to discard your unsaved edits for ${editingProject.project_code}?`
            : 'Are you sure you want to clear the unsaved project title and abstract draft?'
        }
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Project"
        variant="danger"
        confirmLabel="Delete Project"
        isLoading={isActionLoading}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isActionLoading) setDeleteTarget(null);
        }}
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete "${deleteTarget.project_code} — ${deleteTarget.title}"?`
            : ''
        }
      />

      <ConfirmModal
        isOpen={Boolean(unlockTarget)}
        title="Unlock Reserved Project"
        confirmLabel="Unlock Project"
        isLoading={isActionLoading}
        onConfirm={handleConfirmUnlock}
        onCancel={() => {
          if (!isActionLoading) setUnlockTarget(null);
        }}
        message={
          unlockTarget
            ? `Unlocking ${unlockTarget.project_code} will clear the reservation for "${unlockTarget.selected_by}" and make the project available to all students again. This action is logged in selection history.`
            : ''
        }
      />
    </div>
  );
}
