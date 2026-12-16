import { CheckCircle2, RotateCcw } from 'lucide-react';

/**
 * Subtle draft indicator and Clear Draft button displayed near admin form headings
 * only when unsaved draft content exists.
 */
export default function DraftStatusBar({ hasDraft, disabled = false, onRequestClear }) {
  if (!hasDraft) return null;

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
        Draft saved automatically
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={onRequestClear}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        Clear Draft
      </button>
    </div>
  );
}
