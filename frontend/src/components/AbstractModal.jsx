import { useEffect } from 'react';
import { X, Lock, CheckCircle2, FolderOpen } from 'lucide-react';
import { formatIstDateTime } from '../utils/dateFormat';

export default function AbstractModal({ project, onClose }) {
  useEffect(() => {
    if (!project) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [project, onClose]);

  if (!project) return null;

  const isLocked = project.status === 'LOCKED';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="abstract-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-navy-50 px-2.5 py-0.5 text-xs font-semibold text-navy-700 border border-navy-200">
                {project.project_code}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                <FolderOpen className="h-3.5 w-3.5" />
                {project.domain_name}
              </span>
              {isLocked ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 border border-red-200">
                  <Lock className="h-3.5 w-3.5" />
                  Locked
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Available
                </span>
              )}
            </div>
            <h3 id="abstract-modal-title" className="text-lg font-bold text-slate-900">
              {project.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close abstract modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5 space-y-4">
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Complete Project Abstract
            </h4>
            <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
              {project.abstract}
            </p>
          </div>

          {isLocked && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 space-y-1">
              <p className="font-semibold flex items-center gap-1.5 text-red-900">
                <Lock className="h-4 w-4" />
                Selected by: {project.selected_by}
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-red-800">
                <span>
                  <span className="font-semibold">Roll Number:</span>{' '}
                  {project.selected_roll_number || '—'}
                </span>
                <span>
                  <span className="font-semibold">Department:</span>{' '}
                  {project.selected_department || '—'}
                </span>
              </div>
              {project.selected_at && (
                <p className="text-xs text-red-700">
                  Reserved on {formatIstDateTime(project.selected_at)}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-6 py-3.5 rounded-b-xl">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-navy-700 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
