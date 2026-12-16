import { Lock, BookOpen, UserCheck } from 'lucide-react';
import StatusBadge from './StatusBadge';

export default function ProjectCard({
  project,
  studentForm,
  validationErrors = {},
  isSubmitting,
  onFieldChange,
  onViewAbstract,
  onRequestSelect
}) {
  const isLocked = project.status === 'LOCKED';
  const studentName = studentForm?.studentName || '';
  const rollNumber = studentForm?.rollNumber || '';
  const department = studentForm?.department || '';

  function handleSubmit(e) {
    e.preventDefault();
    if (!isLocked && !isSubmitting) {
      onRequestSelect(project);
    }
  }

  return (
    <article
      className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-sm transition-colors ${
        isLocked ? 'border-slate-200 bg-slate-50/60' : 'border-slate-200 hover:border-navy-200'
      }`}
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-md border border-navy-200 bg-navy-50 px-2.5 py-0.5 text-xs font-semibold text-navy-700">
              {project.project_code}
            </span>
            <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {project.domain_name}
            </span>
          </div>
          <StatusBadge status={project.status} />
        </div>

        <h3 className="mt-3 text-base font-bold leading-snug text-slate-900">{project.title}</h3>

        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-600">
          {project.abstract}
        </p>

        <button
          type="button"
          onClick={() => onViewAbstract(project)}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-navy-700 hover:text-navy-900 hover:underline"
        >
          <BookOpen className="h-3.5 w-3.5" />
          View Full Abstract
        </button>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        {isLocked ? (
          <div className="space-y-2.5">
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm space-y-1.5">
              <p className="flex items-center gap-1.5 font-semibold text-red-900">
                <UserCheck className="h-4 w-4 shrink-0 text-red-700" />
                <span>Selected by: {project.selected_by}</span>
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs text-red-800">
                <p>
                  <span className="font-semibold">Roll No:</span>{' '}
                  {project.selected_roll_number || '—'}
                </p>
                <p>
                  <span className="font-semibold">Department:</span>{' '}
                  {project.selected_department || '—'}
                </p>
              </div>
              <p className="flex items-center gap-1.5 pt-0.5 text-xs text-red-700">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>This project has already been selected.</span>
              </p>
            </div>
            <button
              type="button"
              disabled
              className="h-10 w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-4 text-sm font-semibold text-slate-400"
            >
              Project Locked
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            <div>
              <label
                htmlFor={`student-name-${project.id}`}
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Student Name <span className="text-red-600">*</span>
              </label>
              <input
                id={`student-name-${project.id}`}
                type="text"
                maxLength={150}
                value={studentName}
                onChange={(e) => onFieldChange(project.id, 'studentName', e.target.value)}
                disabled={isSubmitting}
                placeholder="Enter your full name"
                className={`h-10 w-full rounded-lg border px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                  validationErrors.studentName
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                    : 'border-slate-300 hover:border-slate-400 focus:border-navy-600 focus:ring-navy-100'
                } disabled:bg-slate-100`}
              />
              {validationErrors.studentName && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {validationErrors.studentName}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`student-roll-${project.id}`}
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Roll Number <span className="text-red-600">*</span>
                </label>
                <input
                  id={`student-roll-${project.id}`}
                  type="text"
                  maxLength={64}
                  value={rollNumber}
                  onChange={(e) => onFieldChange(project.id, 'rollNumber', e.target.value)}
                  disabled={isSubmitting}
                  placeholder="e.g. 22CS045"
                  className={`h-10 w-full rounded-lg border px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                    validationErrors.rollNumber
                      ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                      : 'border-slate-300 hover:border-slate-400 focus:border-navy-600 focus:ring-navy-100'
                  } disabled:bg-slate-100`}
                />
                {validationErrors.rollNumber && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {validationErrors.rollNumber}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor={`student-dept-${project.id}`}
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Department <span className="text-red-600">*</span>
                </label>
                <input
                  id={`student-dept-${project.id}`}
                  type="text"
                  maxLength={32}
                  value={department}
                  onChange={(e) => onFieldChange(project.id, 'department', e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Enter department"
                  className={`h-10 w-full rounded-lg border px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                    validationErrors.department
                      ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
                      : 'border-slate-300 hover:border-slate-400 focus:border-navy-600 focus:ring-navy-100'
                  } disabled:bg-slate-100`}
                />
                {validationErrors.department && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {validationErrors.department}
                  </p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="h-10 w-full rounded-lg bg-navy-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Reserving...' : 'Select Project'}
            </button>
          </form>
        )}
      </div>
    </article>
  );
}
