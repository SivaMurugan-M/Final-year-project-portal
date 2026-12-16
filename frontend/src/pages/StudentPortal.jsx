import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GraduationCap,
  Layers,
  FolderKanban,
  CheckCircle2,
  Lock,
  Search,
  RefreshCw,
  AlertTriangle,
  Inbox
} from 'lucide-react';
import { publicApi, adminApi } from '../services/api';
import {
  broadcastAdminSessionEvent,
  consumeAdminTabMarker
} from '../utils/adminSessionSync';
import { clearAllAdminDrafts } from '../utils/adminDrafts';
import StatCard from '../components/StatCard';
import ProjectCard from '../components/ProjectCard';
import AbstractModal from '../components/AbstractModal';
import ConfirmModal from '../components/ConfirmModal';
import SelectField from '../components/SelectField';
import ToastContainer from '../components/ToastContainer';

const AUTO_REFRESH_MS = 12000;

function normalizeText(value) {
  return (value || '').trim().replace(/\s+/g, ' ');
}

function validateStudentFormClient(form) {
  const errors = {};
  const cleanName = normalizeText(form?.studentName);
  const cleanRoll = normalizeText(form?.rollNumber);
  const cleanDept = normalizeText(form?.department);

  if (!cleanName) {
    errors.studentName = 'Student name is required.';
  } else if (cleanName.length < 2) {
    errors.studentName = 'Student name must be at least 2 characters.';
  } else if (cleanName.length > 150) {
    errors.studentName = 'Student name must not exceed 150 characters.';
  } else if (!/^[\p{L}][\p{L}\s.'-]*$/u.test(cleanName)) {
    errors.studentName = 'Use letters, spaces, periods, hyphens, or apostrophes only.';
  }

  if (!cleanRoll) {
    errors.rollNumber = 'Roll number is required.';
  } else if (cleanRoll.length < 2) {
    errors.rollNumber = 'Roll number must be at least 2 characters.';
  } else if (cleanRoll.length > 64) {
    errors.rollNumber = 'Roll number must not exceed 64 characters.';
  } else if (!/^[a-zA-Z0-9][a-zA-Z0-9\s/_.-]*$/.test(cleanRoll)) {
    errors.rollNumber = 'Enter a valid alphanumeric roll number.';
  }

  if (!cleanDept) {
    errors.department = 'Department is required.';
  } else if (cleanDept.length < 2) {
    errors.department = 'Department must be at least 2 characters.';
  } else if (cleanDept.length > 32) {
    errors.department = 'Department must not exceed 32 characters.';
  } else if (!/^(?=.*\p{L})[\p{L}0-9][\p{L}0-9\s.&/()-]*$/u.test(cleanDept)) {
    errors.department = 'Enter a valid department name.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    cleanValues: {
      studentName: cleanName,
      rollNumber: cleanRoll,
      department: cleanDept
    }
  };
}

export default function StudentPortal() {
  const [stats, setStats] = useState({
    totalDomains: 0,
    totalProjects: 0,
    availableProjects: 0,
    selectedProjects: 0
  });
  const [domains, setDomains] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selectedDomainId, setSelectedDomainId] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [connectionError, setConnectionError] = useState('');

  const [studentForms, setStudentForms] = useState({});
  const [formErrors, setFormErrors] = useState({});
  const [abstractModalProject, setAbstractModalProject] = useState(null);
  const [pendingSelection, setPendingSelection] = useState(null);
  const [submittingProjectId, setSubmittingProjectId] = useState(null);
  const [toasts, setToasts] = useState([]);

  const isFetchingRef = useRef(false);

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

  const fetchPortalData = useCallback(async ({ silent = false } = {}) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      const [statsRes, domainsRes, projectsRes] = await Promise.all([
        publicApi.getStats(),
        publicApi.getDomains(),
        publicApi.getProjects()
      ]);
      setStats(statsRes);
      setDomains(domainsRes.domains || []);
      setProjects(projectsRes.projects || []);
      setConnectionError('');
    } catch (err) {
      setConnectionError(
        err.message ||
          'Failed to load project portal data. Please verify the backend server and MySQL database are running.'
      );
    } finally {
      isFetchingRef.current = false;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // If returning to public portal from an admin tab, invalidate that admin session
  useEffect(() => {
    if (consumeAdminTabMarker()) {
      clearAllAdminDrafts();
      adminApi.invalidateSession();
      broadcastAdminSessionEvent('LOGOUT');
    }
  }, []);

  // Initial load + 12-second periodic refresh + focus/visibility refresh
  useEffect(() => {
    fetchPortalData({ silent: false });

    const intervalId = setInterval(() => {
      fetchPortalData({ silent: true });
    }, AUTO_REFRESH_MS);

    const handleFocus = () => {
      fetchPortalData({ silent: true });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchPortalData({ silent: true });
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchPortalData]);

  // Keep selectedDomainId valid if admin deletes an empty domain
  useEffect(() => {
    if (
      selectedDomainId !== 'ALL' &&
      domains.length > 0 &&
      !domains.some((d) => String(d.id) === String(selectedDomainId))
    ) {
      setSelectedDomainId('ALL');
    }
  }, [domains, selectedDomainId]);

  const filteredProjects = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return projects.filter((project) => {
      if (selectedDomainId !== 'ALL' && String(project.domain_id) !== String(selectedDomainId)) {
        return false;
      }
      if (statusFilter !== 'ALL' && project.status !== statusFilter) {
        return false;
      }
      if (query) {
        const matchesTitle = project.title.toLowerCase().includes(query);
        const matchesCode = project.project_code.toLowerCase().includes(query);
        const matchesDomain = project.domain_name.toLowerCase().includes(query);
        if (!matchesTitle && !matchesCode && !matchesDomain) {
          return false;
        }
      }
      return true;
    });
  }, [projects, selectedDomainId, statusFilter, searchQuery]);

  // Group projects separately by domain for clear academic organization
  const groupedProjects = useMemo(() => {
    const groupsMap = new Map();
    filteredProjects.forEach((project) => {
      if (!groupsMap.has(project.domain_id)) {
        groupsMap.set(project.domain_id, {
          domainId: project.domain_id,
          domainName: project.domain_name,
          items: []
        });
      }
      groupsMap.get(project.domain_id).items.push(project);
    });
    return Array.from(groupsMap.values());
  }, [filteredProjects]);

  function handleFieldChange(projectId, field, value) {
    setStudentForms((prev) => ({
      ...prev,
      [projectId]: {
        ...(prev[projectId] || {}),
        [field]: value
      }
    }));

    if (formErrors[projectId]?.[field]) {
      setFormErrors((prev) => ({
        ...prev,
        [projectId]: {
          ...(prev[projectId] || {}),
          [field]: ''
        }
      }));
    }
  }

  function handleRequestSelect(project) {
    const currentForm = studentForms[project.id] || {};
    const { isValid, errors, cleanValues } = validateStudentFormClient(currentForm);

    if (!isValid) {
      setFormErrors((prev) => ({ ...prev, [project.id]: errors }));
      return;
    }

    setPendingSelection({
      project,
      ...cleanValues
    });
  }

  async function handleConfirmSelection() {
    if (!pendingSelection || submittingProjectId) return;

    const { project, studentName, rollNumber, department } = pendingSelection;
    setSubmittingProjectId(project.id);

    try {
      await publicApi.selectProject(project.id, { studentName, rollNumber, department });
      addToast(
        'success',
        `Project ${project.project_code} has been reserved for ${studentName} (${rollNumber}, ${department}).`
      );
      setStudentForms((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[project.id];
        return next;
      });
      setPendingSelection(null);
      await fetchPortalData({ silent: true });
    } catch (err) {
      addToast('error', err.message || 'Could not complete project reservation.');
      setPendingSelection(null);
      await fetchPortalData({ silent: true });
    } finally {
      setSubmittingProjectId(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Header */}
      <header className="bg-navy-800 text-white shadow-md">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
              <GraduationCap className="h-7 w-7 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                Final Year Project Selection Portal
              </h1>
              <p className="text-sm text-navy-100">
                Explore, Choose and Build Your Future
              </p>
            </div>
          </div>

          <div className="flex items-center self-start sm:self-auto">
            <button
              type="button"
              onClick={() => fetchPortalData({ silent: true })}
              disabled={isRefreshing}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-sm font-medium text-white transition-colors hover:bg-white/20 disabled:opacity-60"
              title="Refresh project availability"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8 space-y-8">
        {connectionError && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-900 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <h2 className="text-sm font-bold">Database Connection Error</h2>
                <p className="text-sm text-red-800">{connectionError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => fetchPortalData({ silent: false })}
              className="self-start rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 sm:self-auto"
            >
              Retry Connection
            </button>
          </div>
        )}

        {/* Real-Time Statistics */}
        <section aria-label="Portal Statistics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Total Domains" value={stats.totalDomains} icon={Layers} accent="navy" />
          <StatCard label="Total Projects" value={stats.totalProjects} icon={FolderKanban} accent="blue" />
          <StatCard label="Available Projects" value={stats.availableProjects} icon={CheckCircle2} accent="green" />
          <StatCard label="Selected Projects" value={stats.selectedProjects} icon={Lock} accent="red" />
        </section>

        {/* Project Domains & Filters Bar */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Project Domains
            </h2>
            <span className="text-xs font-medium text-slate-500">
              Showing {filteredProjects.length} of {projects.length} projects
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-center">
            {/* 1. Domain Selector */}
            <div className="flex items-center gap-2.5 md:col-span-5 lg:col-span-4">
              <label
                htmlFor="student-domain-filter"
                className="shrink-0 text-sm font-semibold text-slate-700"
              >
                Domain
              </label>
              <SelectField
                id="student-domain-filter"
                value={selectedDomainId}
                onChange={(e) => setSelectedDomainId(e.target.value)}
                wrapperClassName="flex-1 min-w-0"
                aria-label="Domain"
              >
                <option value="ALL">All Domains ({stats.totalProjects})</option>
                {domains.map((domain) => (
                  <option key={domain.id} value={String(domain.id)}>
                    {domain.name} ({domain.total_projects})
                  </option>
                ))}
              </SelectField>
            </div>

            {/* 2. Search Box */}
            <div className="relative md:col-span-7 lg:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by project title or ID (e.g. PRJ-001)..."
                aria-label="Search projects"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              />
            </div>

            {/* 3. Status Filter Buttons */}
            <div
              className="inline-grid h-10 grid-cols-3 items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 md:col-span-12 lg:col-span-3"
              role="group"
              aria-label="Availability filter"
            >
              {[
                { key: 'ALL', label: 'All' },
                { key: 'AVAILABLE', label: 'Available' },
                { key: 'LOCKED', label: 'Selected' }
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`h-8 rounded-md px-3 text-sm font-medium transition-colors ${
                    statusFilter === tab.key
                      ? 'bg-navy-700 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-white/80 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Project Listings */}
        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={idx}
                className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="h-4 w-24 rounded bg-slate-200" />
                <div className="mt-4 h-5 w-3/4 rounded bg-slate-200" />
                <div className="mt-3 space-y-2">
                  <div className="h-3 w-full rounded bg-slate-100" />
                  <div className="h-3 w-5/6 rounded bg-slate-100" />
                  <div className="h-3 w-2/3 rounded bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
        ) : groupedProjects.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <Inbox className="h-12 w-12 text-slate-400" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              No projects match your current filters
            </h3>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              {projects.length === 0
                ? 'Projects have not been added by the administrator yet. Please check back shortly.'
                : 'Try selecting All Domains, changing the availability filter, or clearing your search query.'}
            </p>
          </div>
        ) : (
          <div className="space-y-10">
            {groupedProjects.map((group) => (
              <section key={group.domainId} className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h2 className="text-lg font-bold text-navy-800">{group.domainName}</h2>
                  <span className="rounded-full bg-navy-50 px-3 py-0.5 text-xs font-semibold text-navy-700 border border-navy-200">
                    {group.items.length} {group.items.length === 1 ? 'Project' : 'Projects'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {group.items.map((project) => (
                    <ProjectCard
                      key={project.id}
                      project={project}
                      studentForm={studentForms[project.id]}
                      validationErrors={formErrors[project.id]}
                      isSubmitting={submittingProjectId === project.id}
                      onFieldChange={handleFieldChange}
                      onViewAbstract={setAbstractModalProject}
                      onRequestSelect={handleRequestSelect}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-5 text-center text-xs text-slate-500">
        Final Year Project Selection Portal &bull; Auto-refreshes every 12 seconds
      </footer>

      {/* Full Abstract Modal */}
      <AbstractModal
        project={abstractModalProject}
        onClose={() => setAbstractModalProject(null)}
      />

      {/* Selection Confirmation Modal */}
      <ConfirmModal
        isOpen={Boolean(pendingSelection)}
        title="Confirm Project Reservation"
        confirmLabel="Confirm & Reserve Project"
        isLoading={Boolean(submittingProjectId)}
        onConfirm={handleConfirmSelection}
        onCancel={() => {
          if (!submittingProjectId) setPendingSelection(null);
        }}
        details={
          pendingSelection && (
            <div className="space-y-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Reservation Summary
                </p>
                <p className="text-sm text-slate-800">
                  <span className="font-semibold">Student Name:</span>{' '}
                  {pendingSelection.studentName}
                </p>
                <p className="text-sm text-slate-800">
                  <span className="font-semibold">Roll Number:</span>{' '}
                  {pendingSelection.rollNumber}
                </p>
                <p className="text-sm text-slate-800">
                  <span className="font-semibold">Department:</span>{' '}
                  {pendingSelection.department}
                </p>
                <p className="text-sm text-slate-800">
                  <span className="font-semibold">Project Title:</span>{' '}
                  {pendingSelection.project.project_code} — {pendingSelection.project.title}
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                <p className="font-semibold">Please read carefully before confirming:</p>
                <ul className="mt-1 list-disc pl-4 space-y-1">
                  <li>
                    Once selected, this project will be <strong>locked until an administrator unlocks it</strong>.
                  </li>
                  <li>
                    Your student details will be <strong>visible beside this reserved project</strong>.
                  </li>
                </ul>
              </div>
            </div>
          )
        }
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
