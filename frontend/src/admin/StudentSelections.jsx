import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Search, Download, Pencil, Unlock, History, X } from 'lucide-react';
import { adminApi, publicApi } from '../services/api';
import StatusBadge from '../components/StatusBadge';
import ConfirmModal from '../components/ConfirmModal';
import SelectField from '../components/SelectField';
import { formatIstDate, formatIstTime, formatIstDateTime } from '../utils/dateFormat';

export default function StudentSelections() {
  const { addToast } = useOutletContext();
  const [domains, setDomains] = useState([]);
  const [selections, setSelections] = useState([]);
  const [history, setHistory] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterDomainId, setFilterDomainId] = useState('ALL');

  // Edit student details modal
  const [editTarget, setEditTarget] = useState(null);
  const [editName, setEditName] = useState('');
  const [editRollNumber, setEditRollNumber] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [isUpdatingDetails, setIsUpdatingDetails] = useState(false);

  // Unlock modal
  const [unlockTarget, setUnlockTarget] = useState(null);
  const [isUnlocking, setIsUnlocking] = useState(false);

  const loadSelections = useCallback(async () => {
    setIsLoading(true);
    try {
      const [domainsRes, selectionsRes] = await Promise.all([
        publicApi.getDomains(),
        adminApi.getSelections({
          domainId: filterDomainId,
          search: searchQuery
        })
      ]);
      setDomains(domainsRes.domains || []);
      setSelections(selectionsRes.selections || []);
      setHistory(selectionsRes.history || []);
    } catch (err) {
      addToast('error', err.message || 'Failed to load student selections.');
    } finally {
      setIsLoading(false);
    }
  }, [addToast, filterDomainId, searchQuery]);

  useEffect(() => {
    loadSelections();
  }, [loadSelections]);

  function openEditModal(selection) {
    setEditTarget(selection);
    setEditName(selection.selected_by || '');
    setEditRollNumber(selection.selected_roll_number || '');
    setEditDepartment(selection.selected_department || '');
  }

  async function handleSaveStudentDetails(e) {
    e.preventDefault();
    if (!editTarget) return;

    const trimmedName = editName.trim().replace(/\s+/g, ' ');
    const trimmedRoll = editRollNumber.trim().replace(/\s+/g, ' ');
    const trimmedDept = editDepartment.trim().replace(/\s+/g, ' ');
    if (trimmedName.length < 2) {
      addToast('error', 'Student name must be at least 2 characters long.');
      return;
    }

    const payload = { studentName: trimmedName };
    if (trimmedRoll) {
      payload.rollNumber = trimmedRoll;
    } else if (editTarget.selected_roll_number) {
      addToast('error', 'Roll number cannot be left empty.');
      return;
    }

    if (trimmedDept) {
      payload.department = trimmedDept;
    } else if (editTarget.selected_department) {
      addToast('error', 'Department cannot be left empty.');
      return;
    }

    setIsUpdatingDetails(true);
    try {
      await adminApi.updateSelectionName(editTarget.id, payload);
      addToast('success', `Updated selection details for ${editTarget.project_code}.`);
      setEditTarget(null);
      await loadSelections();
    } catch (err) {
      addToast('error', err.message || 'Failed to update selection details.');
    } finally {
      setIsUpdatingDetails(false);
    }
  }

  async function handleConfirmUnlock() {
    if (!unlockTarget) return;
    setIsUnlocking(true);
    try {
      await adminApi.unlockProject(unlockTarget.id);
      addToast('success', `Project ${unlockTarget.project_code} unlocked successfully.`);
      setUnlockTarget(null);
      await loadSelections();
    } catch (err) {
      addToast('error', err.message || 'Failed to unlock project.');
      setUnlockTarget(null);
    } finally {
      setIsUnlocking(false);
    }
  }

  const exportUrl = adminApi.getExportUrl({
    domainId: filterDomainId,
    search: searchQuery
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Student Selections</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            View and manage reserved student project selections.
          </p>
        </div>

        <a
          href={exportUrl}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-navy-700 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-navy-800 sm:self-auto"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </a>
      </div>

      {/* Filters */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by student name, roll number, project ID, or title..."
              aria-label="Search student selections"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
            />
          </div>

          <SelectField
            value={filterDomainId}
            onChange={(e) => setFilterDomainId(e.target.value)}
            aria-label="Filter selections by domain"
            wrapperClassName="w-full sm:w-64 shrink-0"
          >
            <option value="ALL">All Domains</option>
            {domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
        </div>
      </section>

      {/* Active Selections Table */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">
            Reserved Projects ({selections.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">S.No</th>
                <th className="px-4 py-3">Student Name</th>
                <th className="px-4 py-3">Roll Number</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Project ID</th>
                <th className="px-4 py-3">Project Title</th>
                <th className="px-4 py-3">Domain</th>
                <th className="px-4 py-3">Selected Date (IST)</th>
                <th className="px-4 py-3">Selected Time (IST)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Admin Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={11} className="px-5 py-8 text-center text-slate-500">
                    Loading student selections...
                  </td>
                </tr>
              ) : selections.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-5 py-8 text-center text-slate-500">
                    No matching student selections found.
                  </td>
                </tr>
              ) : (
                selections.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3.5 text-slate-500">{idx + 1}</td>
                    <td className="px-4 py-3.5 font-semibold text-slate-900 whitespace-nowrap">
                      {item.selected_by}
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap font-medium">
                      {item.selected_roll_number || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                      {item.selected_department ? (
                        <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                          {item.selected_department}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-navy-700 whitespace-nowrap">
                      {item.project_code}
                    </td>
                    <td className="px-4 py-3.5 text-slate-800 max-w-xs">{item.title}</td>
                    <td className="px-4 py-3.5 text-slate-600">{item.domain_name}</td>
                    <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                      {formatIstDate(item.selected_at)}
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                      {formatIstTime(item.selected_at)}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setUnlockTarget(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          Unlock
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Selection History Audit Log */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
          <History className="h-4 w-4 text-navy-700" />
          <h3 className="text-base font-bold text-slate-900">Selection History Audit Trail</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Timestamp (IST)</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Student Name</th>
                <th className="px-4 py-3">Roll Number</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Performed By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-slate-500">
                    No selection history entries recorded yet.
                  </td>
                </tr>
              ) : (
                history.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {formatIstDateTime(entry.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          entry.action === 'SELECTED'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : entry.action === 'UNLOCKED'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-sky-50 text-sky-700 border border-sky-200'
                        }`}
                      >
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-navy-700">{entry.project_code}</span>{' '}
                      <span className="text-slate-600">— {entry.project_title}</span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{entry.student_name}</td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {entry.roll_number || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {entry.department || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{entry.performed_by}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit Student Details Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-student-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 id="edit-student-modal-title" className="text-lg font-bold text-slate-900">
                Edit Student Details
              </h3>
              <button
                type="button"
                disabled={isUpdatingDetails}
                onClick={() => setEditTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudentDetails}>
              <div className="space-y-4 px-6 py-5">
                <p className="text-sm text-slate-600">
                  Project: <strong className="text-slate-900">{editTarget.project_code}</strong> —{' '}
                  {editTarget.title}
                </p>
                <div>
                  <label
                    htmlFor="corrected-student-name"
                    className="mb-1.5 block text-sm font-semibold text-slate-700"
                  >
                    Student Full Name
                  </label>
                  <input
                    id="corrected-student-name"
                    type="text"
                    maxLength={150}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    disabled={isUpdatingDetails}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="corrected-roll-number"
                      className="mb-1.5 block text-sm font-semibold text-slate-700"
                    >
                      Roll Number
                    </label>
                    <input
                      id="corrected-roll-number"
                      type="text"
                      maxLength={64}
                      value={editRollNumber}
                      onChange={(e) => setEditRollNumber(e.target.value)}
                      disabled={isUpdatingDetails}
                      placeholder="e.g. 22CS045"
                      className="h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="corrected-department"
                      className="mb-1.5 block text-sm font-semibold text-slate-700"
                    >
                      Department
                    </label>
                    <input
                      id="corrected-department"
                      type="text"
                      maxLength={32}
                      value={editDepartment}
                      onChange={(e) => setEditDepartment(e.target.value)}
                      disabled={isUpdatingDetails}
                      placeholder="Enter department"
                      className="h-10 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 rounded-b-xl">
                <button
                  type="button"
                  disabled={isUpdatingDetails}
                  onClick={() => setEditTarget(null)}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingDetails}
                  className="h-10 rounded-lg bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
                >
                  {isUpdatingDetails ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unlock Confirmation Modal */}
      <ConfirmModal
        isOpen={Boolean(unlockTarget)}
        title="Unlock Reserved Project"
        confirmLabel="Unlock Project"
        isLoading={isUnlocking}
        onConfirm={handleConfirmUnlock}
        onCancel={() => {
          if (!isUnlocking) setUnlockTarget(null);
        }}
        message={
          unlockTarget
            ? `Unlocking ${unlockTarget.project_code} will clear the reservation for "${unlockTarget.selected_by}" and make the project available again.`
            : ''
        }
      />
    </div>
  );
}
